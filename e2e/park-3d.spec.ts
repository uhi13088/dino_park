import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { BuildingResponse, DinosaurResponse, ParkParcelsResponse } from '@dino-park/shared';
import { isIsolatedParkConfigured, isolatedParkSetup, test as isolated } from './isolated-park';
import { closeFirstChapterMoment, enterFirstPark } from './park-entry-ui';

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
      await enterFirstPark(page);
      const map = page.getByTestId('park-map');
      await expect(map).toBeVisible({ timeout: 30_000 });
      await expect(map.getByText('파크를 준비하고 있어요…', { exact: true })).toBeHidden({
        timeout: 60_000,
      });
      await button(page, '공룡 배치하기').click();
      await button(page, '공룡 배치 확정').click();
      await button(page, '관리 패널 닫기').click();
      await closeFirstChapterMoment(page, 'admission');
      await button(page, '운영 패널 닫기').click();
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
  const layer = page.getByTestId('park-map').locator('canvas[data-park-models]');
  const zoomOut = button(page, '지도 축소');
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 365, height: 628 },
  ]) {
    await page.setViewportSize(viewport);
    await button(page, '지도 확대').click();
    await expect(zoomOut).toBeEnabled();
    // The map container used to report 3D while the actual WebGL canvas was hidden.
    for (let step = 0; step < 7 && (await zoomOut.isEnabled()); step++) {
      await zoomOut.click();
      await expect(layer).toBeVisible();
    }
    await expectClayPark(page);
  }
  await button(page, '섬 전체 보기').click();
  await expect(page.getByTestId('park-map')).toHaveAccessibleName('섬 전체 지도');
  await expect(layer).toBeHidden();
  await button(page, '내 파크로 돌아가기').click();
  await expectClayPark(page);
  expect(await readPlacement(page)).toEqual(before);
});

test('zoom interpolates without changing the 3D angle or drifting from the center', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const canvas = page.getByTestId('park-map').locator('canvas[data-park-models]');
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 365, height: 628 },
  ]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => canvas.evaluate((el) => el.clientWidth)).toBe(viewport.width);
    // Wait for WebGL and the canvas resize observer to adopt the same viewport.
    await canvas.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const frames = await canvas.evaluate(async (el) => {
      const read = () =>
        ['zoom', 'pitch', 'yaw', 'x', 'y'].map((key) =>
          Number(el.getAttribute('data-camera-' + key)),
        );
      const values = [read()];
      document.querySelector<HTMLButtonElement>('[aria-label="지도 축소"]')!.click();
      for (let i = 0; i < 150; i++) {
        await new Promise(requestAnimationFrame);
        const frame = read();
        if (frame[0] !== values[values.length - 1][0]) values.push(frame);
        if (Math.abs(frame[0] / values[0][0] - 0.8) < 1e-7) break;
      }
      return values;
    });
    expect(frames.length).toBeGreaterThan(4);
    const [start, pitch, yaw, x, y] = frames[0];
    expect(frames[frames.length - 1][0]).toBeCloseTo(start * 0.8, 6);
    for (const [index, frame] of frames.entries()) {
      if (index) expect(frame[0]).toBeLessThan(frames[index - 1][0]);
      expect(frame[1]).toBeCloseTo(pitch, 7);
      expect(frame[2]).toBeCloseTo(yaw, 7);
      expect(frame[3]).toBeCloseTo(x, 6);
      expect(frame[4]).toBeCloseTo(y, 6);
    }
    await expectClayPark(page);
  }
});

test('the first guests disembark, queue and enter before anyone appears at the exhibit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: /^운영(?! 패널)/ }).click();
  await button(page, '공룡 돌보기').click();
  await button(page, '먹이 주기 · 100골드').click();
  await expect(button(page, '배불러요')).toBeVisible();
  await button(page, '관리 패널 닫기').click();
  if (!(await button(page, '파크 개장').isVisible())) {
    await page.getByRole('button', { name: /^운영(?! 패널)/ }).click();
  }
  const canvas = page.getByTestId('park-map').locator('canvas[data-park-models]');
  const frame = async () => JSON.parse((await canvas.getAttribute('data-park-guests'))!);
  const empty = { inside: 0, exhibit: 0, regular: 0 };
  const gold = page.locator('.park-hud__resources [aria-label^="골드"]');
  await expect(gold).toHaveText('9,900');
  const opening = page.waitForResponse((r) => r.url().endsWith('/parks/me/open') && r.ok());
  await button(page, '파크 개장').click();
  const initial = (await (await opening).json()).data;
  expect(initial.harbor.traffic).toMatchObject({
    approaching: 36,
    waiting: 0,
    visits: [],
    voyages: [{ count: 36, processed: 0 }],
  });
  const firstSale = page.waitForResponse(
    async (r) => {
      if (!r.url().endsWith('/parks/me/operations') || !r.ok()) return false;
      return (await r.json()).data.totalVisitors > 0;
    },
    { timeout: 45000 },
  );
  await expect(button(page, '파크 휴장')).toBeVisible();
  await button(page, '운영 패널 닫기').click();
  await expect.poll(frame).toMatchObject({ ...empty, ships: 1, landed: 0, gate: 0 });
  await expect.poll(async () => (await frame()).landed, { timeout: 14_000 }).toBeGreaterThan(0);
  expect(await frame()).toMatchObject(empty);
  await expect.poll(async () => (await frame()).gate, { timeout: 14_000 }).toBeGreaterThan(0);
  expect(await frame()).toMatchObject(empty);
  await expect(gold).toHaveText('9,900');
  const sold = (await (await firstSale).json()).data;
  expect(sold).toMatchObject({
    totalVisitors: 1,
    totalAdmissionGold: 3,
    gold: 9903,
    occupancy: { current: 1 },
    harbor: {
      traffic: {
        visits: [{ departAt: initial.harbor.traffic.voyages[0].departAt, seat: 0, price: 3 }],
      },
    },
  });
  await expect(gold).toHaveText('9,903');
  await closeFirstChapterMoment(page, 'platform');
  await expect.poll(async () => (await frame()).inside, { timeout: 12_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await frame()).exhibit, { timeout: 10_000 }).toBeGreaterThan(0);
  expect((await frame()).regular).toBe(0);
});

test('left drag pans the park and Shift + left drag rotates the 3D view', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 576 });
  const before = await readPlacement(page);
  const map = page.getByTestId('park-map');
  const layer = map.locator('canvas[data-park-models]');
  const meadow = map.getByRole('link', { name: '파크 뒤 초원' });
  // Placement leaves the camera close to the enclosure. Bring the meadow into view.
  for (let i = 0; i < 3 && !(await meadow.isVisible()); i++) {
    await button(page, '지도 축소').click();
  }
  await expect(meadow).toBeVisible();
  await expect(layer).toHaveAttribute('data-camera-yaw', '0');
  const bounds = await map.boundingBox();
  if (!bounds) throw new Error('Park map is not visible');
  const distance = bounds.width * 0.09;
  const drag = async (dx: number, dy: number) => {
    const x = bounds.x + bounds.width * 0.55;
    const y = bounds.y + bounds.height * 0.47;
    await page.mouse.move(x, y);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up({ button: 'left' });
    // Read the final camera pose, not an intermediate pointermove rendered mid-drag.
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
  };
  const pitch = async () => parseFloat((await layer.getAttribute('data-camera-pitch')) ?? '');
  await expect.poll(pitch).toBeGreaterThan(0);
  const initialPitch = await pitch();
  const meadowX = () => meadow.evaluate((link) => link.getBoundingClientRect().left);
  const startX = await meadowX();
  await drag(distance, 0);
  await expect.poll(meadowX).toBeGreaterThan(startX + distance * 0.5);
  await expect(layer).toHaveAttribute('data-camera-yaw', '0');

  await page.keyboard.down('Shift');
  try {
    await drag(distance, 0);
    await expect
      .poll(async () => Math.abs(Number(await layer.getAttribute('data-camera-yaw'))))
      .toBeGreaterThan(0.03);
    await expect.poll(pitch).toBeCloseTo(initialPitch, 3);
    const yaw = await layer.getAttribute('data-camera-yaw');

    // Tilt both ways, leaving a non-default angle to check after zoom and island navigation.
    const vertical = bounds.height * 0.06;
    await drag(0, -vertical);
    await expect.poll(async () => Math.abs((await pitch()) - initialPitch)).toBeGreaterThan(0.02);
    const direction = Math.sign((await pitch()) - initialPitch);
    await drag(0, vertical * 2);
    await expect.poll(async () => ((await pitch()) - initialPitch) * direction).toBeLessThan(-0.02);
    await expect(layer).toHaveAttribute('data-camera-yaw', yaw!);
  } finally {
    await page.keyboard.up('Shift');
  }
  const rotated = await layer.getAttribute('data-camera-yaw');
  await button(page, '지도 회전').click();
  await expect(layer).not.toHaveAttribute('data-camera-yaw', rotated!);
  const savedYaw = await layer.getAttribute('data-camera-yaw');
  const savedPitch = await pitch();
  expect(Math.abs(savedPitch - initialPitch)).toBeGreaterThan(0.02);
  const expectAngles = async () => {
    await expect(layer).toBeVisible();
    await expect(layer).toHaveAttribute('data-camera-yaw', savedYaw!);
    await expect.poll(pitch).toBeCloseTo(savedPitch, 3);
  };
  await button(page, '지도 확대').click();
  await expectAngles();
  await button(page, '지도 축소').click();
  await expectAngles();
  await button(page, '섬 전체 보기').click();
  await expect(map).toHaveAccessibleName('섬 전체 지도');
  await button(page, '내 파크로 돌아가기').click();
  await expectClayPark(page);
  await expectAngles();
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
