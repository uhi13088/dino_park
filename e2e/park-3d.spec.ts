import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { BuildingResponse, DinosaurResponse, ParkParcelsResponse } from '@dino-park/shared';
import { isIsolatedParkConfigured, isolatedParkSetup, test as isolated } from './isolated-park';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const isModel = (url: URL) => url.pathname.endsWith('.glb');

const test = isolated.extend<{ loadedAssets: string[] }>({
  loadedAssets: [
    async ({ context }, use) => {
      const loaded: string[] = [];
      // Vite also serves JS import stubs at GLB paths in development.
      context.on('response', (response) => {
        if (response.ok() && response.request().resourceType() === 'fetch') {
          loaded.push(new URL(response.url()).pathname);
        }
      });
      await use(loaded);
    },
    { auto: true },
  ],
  page: async ({ page, database }, use) => {
    // The home screen uses Date.now() for guest IDs. Keep parallel browser runs independent.
    const tossId = `park-3d-${randomUUID()}`;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/auth/toss/login', (route) =>
      route.fallback({ postData: { ...route.request().postDataJSON(), tossId } }),
    );
    try {
      await page.goto('/');
      await button(page, '게임 시작').click();
      await page.getByRole('button', { name: /^나중에 선택/ }).click();
      await page.getByRole('button', { name: /^운영/ }).click();
      await button(page, '공룡 배치하기').click();
      await button(page, '공룡 배치 확정').click();
      await button(page, '관리 패널 닫기').click();
      await expectClayPark(page);
      await use(page);
      expect(errors).toEqual([]);
    } finally {
      // Let pending routed API calls finish before cascading account deletion.
      await page.unrouteAll({ behavior: 'wait' });
      await page.close();
      await database.user.deleteMany({ where: { tossId } });
    }
  },
});

test.skip(!isIsolatedParkConfigured, isolatedParkSetup);
test.setTimeout(120_000);
test.use({ actionTimeout: 30_000 });

async function readPlacement(page: Page) {
  const park = await page.evaluate(async () => {
    const response = await fetch('/api/parks/me', {
      headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` },
    });
    if (!response.ok) throw new Error(`Park query failed: ${response.status}`);
    return (await response.json()).data as {
      id: string;
      islandParcelIds: string[];
      dinosaurs: DinosaurResponse[];
      buildings: BuildingResponse[];
    };
  });
  return {
    id: park.id,
    islandParcelIds: park.islandParcelIds,
    dinosaurs: park.dinosaurs.map(({ id, speciesId, positionX, positionY, isInPark }) => ({
      id,
      speciesId,
      positionX,
      positionY,
      isInPark,
    })),
    buildings: park.buildings
      .map(({ id, typeId, positionX, positionY }) => ({ id, typeId, positionX, positionY }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

async function expectClayPark(page: Page, plots = 1) {
  const map = page.getByTestId('park-map');
  await expect(map).toHaveAttribute('data-render-mode', '3d', { timeout: 30_000 });
  const layer = map.locator('canvas[data-park-models="3"]');
  await expect(layer).toBeVisible({ timeout: 30_000 });
  await expect(layer).toHaveAttribute('data-park-plots', String(plots));
  await expect(page.getByRole('button', { name: /^[23]D 보기$/ })).toHaveCount(0);
  await expect(button(page, '3D 다시 시도')).toHaveCount(0);
  await expect(page).toHaveURL(/\/park$/);
}

test('Wildwood loads on the live map and survives zoom and the island view', async ({
  page,
  loadedAssets,
}) => {
  const before = await readPlacement(page);
  expect(before.dinosaurs).toMatchObject([
    { speciesId: 'parasaurolophus', isInPark: true, positionX: 9, positionY: 9 },
  ]);
  expect(before.buildings).toHaveLength(2);
  for (const name of ['001-Gate', '003-Grassland', 'Para-Detail', 'Seaside-Boardwalk']) {
    expect(loadedAssets).toContainEqual(expect.stringContaining('/' + name));
  }
  expect(loadedAssets).toContainEqual(
    expect.stringMatching(/\/(?:@wildwood\/terrain|wildwood-[^/]+)\.bin$/),
  );
  await button(page, '지도 확대').click();
  await button(page, '지도 축소').click();
  await button(page, '섬 전체 보기').click();
  await expect(page.getByTestId('park-map')).toHaveAccessibleName('섬 전체 지도');
  await expect(page.locator('canvas[data-park-models]')).toBeHidden();
  await button(page, '내 파크로 돌아가기').click();
  await expectClayPark(page);
  expect(await readPlacement(page)).toEqual(before);
});

test('a failed model load leaves the park interactive and allows retry', async ({ page }) => {
  const map = page.getByTestId('park-map');
  const before = await readPlacement(page);
  let blocked = false;
  await page.route(isModel, (route) => {
    if (route.request().resourceType() === 'script') return route.continue();
    blocked = true;
    return route.abort('failed');
  });
  await page.reload();
  await expect.poll(() => blocked, { timeout: 30_000 }).toBe(true);
  await expect(map).toHaveAttribute('data-render-mode', '2d');
  await expect(map.locator('canvas[data-park-models]')).toHaveCount(0);
  // The Lv.1 opening guide returns on reload and hides the map controls.
  const guide = button(page, '운영 패널 닫기');
  const retry = button(page, '3D 다시 시도');
  await expect(guide.or(retry).first()).toBeVisible();
  if (await guide.isVisible()) await guide.click();
  await expect(button(page, '3D 다시 시도')).toBeEnabled();
  await button(page, '섬 전체 보기').click();
  await expect(map).toHaveAccessibleName('섬 전체 지도');
  await button(page, '내 파크로 돌아가기').click();
  await page.unroute(isModel);
  await button(page, '3D 다시 시도').click();
  await expectClayPark(page);
  expect(await readPlacement(page)).toEqual(before);
});

test('buying an adjacent plot updates Wildwood and survives reloading the same park', async ({
  page,
  database,
}) => {
  const before = await readPlacement(page);
  expect(before.islandParcelIds).toEqual([]);
  // Only seed the unlock and budget. The offer, purchase and map refresh use the live game.
  const { userId } = await database.park.update({
    where: { id: before.id },
    data: { level: 15, firstVisitorsRewarded: true },
  });
  await database.currency.update({ where: { userId }, data: { gold: 25_000 } });

  await button(page, '섬 전체 보기').click();
  await button(page, '부지 확장').click();
  const adjacent = page.getByRole('list', { name: '인접 부지' });
  await adjacent.getByRole('button').filter({ hasText: '골드' }).first().click();
  const purchase = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/parks/me/parcels/island'),
  );
  await page.getByRole('button', { name: /골드 · 구매$/ }).click();
  const response = await purchase;
  expect(response.ok()).toBe(true);
  const { islandParcelIds } = (await response.json()).data as ParkParcelsResponse;
  expect(islandParcelIds).toHaveLength(1);
  await expect(page.getByText('파크 경계를 넓혔어요.')).toBeVisible();
  await button(page, '부지 확장 닫기').click();
  await button(page, '내 파크로 돌아가기').click();
  await expectClayPark(page, 2);
  await page.reload();
  await expectClayPark(page, 2);
  expect(await readPlacement(page)).toEqual({ ...before, islandParcelIds });
});
