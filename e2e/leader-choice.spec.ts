import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { PARK_LEADERS } from '../packages/shared/src/constants/park-leaders.constants';
import { isIsolatedParkConfigured, isolatedParkSetup, test } from './isolated-park';

test.skip(!isIsolatedParkConfigured, isolatedParkSetup);

test('compare all eight leader profiles without moving the selection button', async ({
  page,
  database,
}) => {
  const tossId = 'leader-choice-' + randomUUID();
  await page.route('**/api/auth/toss/login', (route) =>
    route.fallback({ postData: { ...route.request().postDataJSON(), tossId } }),
  );
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  try {
    await page.goto('/');
    await button('게임 시작').click();
    const roster = page.getByRole('group', { name: '리더 후보' });
    await expect(roster.getByRole('button')).toHaveCount(8, { timeout: 15_000 });
    await expect(page.getByText(/첫 투자|초상화를 눌러/)).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const card = page.locator('.leader-intro__profile');
    for (const [width, height] of [
      [568, 320],
      [844, 390],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      const bounds = new Set<string>();
      for (const leader of Object.values(PARK_LEADERS)) {
        await button(leader.name + ' · ' + leader.role).click();
        await expect(card.getByText(leader.background, { exact: false })).toBeVisible();
        await expect(card.getByText(leader.description, { exact: false })).toBeVisible();
        const choose = button(leader.name + ' 선택');
        await expect(choose).toBeInViewport({ ratio: 1 });
        bounds.add(JSON.stringify([await card.boundingBox(), await choose.boundingBox()]));
      }
      expect(bounds.size).toBe(1);
    }
    await button('소라 · 파크 운영 총괄').click();
    await button('소라 선택').click();
    await button('다시 고르기').click();
    await button('소라 선택').click();
    const selection = page.waitForResponse('**/api/parks/me/leader');
    await button('이 리더로 시작').click();
    expect((await (await selection).json()).data.leaderId).toBe('sora');
    await expect(page.getByRole('region', { name: '프롤로그 유산' })).toBeVisible();
  } finally {
    await page.goto('about:blank');
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
    await database.user.deleteMany({ where: { tossId } });
  }
});
