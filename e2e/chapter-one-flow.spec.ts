import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { isIsolatedParkConfigured, isolatedParkSetup, test } from './isolated-park';
import { enterFirstPark, expectFirstChapterMoment } from './park-entry-ui';

test.skip(!isIsolatedParkConfigured, isolatedParkSetup);
test.use({ actionTimeout: 35_000, viewport: { width: 844, height: 390 } });

test('the first chapter follows real play without opening the story menu', async ({
  page,
  database,
}, testInfo) => {
  test.setTimeout(300_000);
  const tossId = 'story-flow-' + randomUUID();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame() && frame.url().includes('/story')) errors.push(frame.url());
  });
  await page.route('**/api/auth/toss/login', (route) =>
    route.fallback({ postData: { ...route.request().postDataJSON(), tossId } }),
  );
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog', { name: '1장 새로운 시작' });
  const say = async (name: string) => dialog.getByRole('button', { name, exact: true }).click();
  const capture = async (moment: Parameters<typeof expectFirstChapterMoment>[1]) => {
    await expectFirstChapterMoment(page, moment);
    await expect
      .poll(() => dialog.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth), {
        timeout: 30_000,
      })
      .toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath(moment + '.png') });
  };
  try {
    await enterFirstPark(page, { closeWelcome: false });
    await capture('welcome');
    await expect(dialog).toContainText('마르코 로시');
    await say('다음');
    await say('파라 배치하기');
    await button('공룡 배치 확정').click();
    await expect(dialog).toBeHidden();
    await button('먹이 주기 · 100골드').click();
    await expect(button('배불러요')).toBeVisible({ timeout: 20_000 });
    await button('관리 패널 닫기').click();
    await capture('admission');
    await say('대사 넘기기');
    await say('개장 준비하기');
    const { id: userId, park } = await database.user.findUniqueOrThrow({
      where: { tossId },
      include: { park: true },
    });
    const parkId = park!.id;
    const progress = () =>
      database.storyProgress.findUniqueOrThrow({
        where: { userId_chapterId: { userId, chapterId: 'chapter-1' } },
      });
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    expect((await progress()).effects).toMatchObject({ 'readThrough:ch1-scene-1': 4 });
    await page.reload();
    const opening = page.waitForResponse('**/api/parks/me/open');
    await button('파크 개장').click();
    expect((await (await opening).json()).data).toMatchObject({ isOpen: true, totalVisitors: 0 });
    await expect(dialog).toBeHidden();
    await capture('platform');
    expect(
      (await database.park.findUniqueOrThrow({ where: { id: parkId } })).totalVisitors,
    ).toBeGreaterThan(0);
    await say('입장 현황 보기');
    await button('관람대 짓기').click({ timeout: 95_000 });
    await button('관람대 건설 · 1,500골드').click();
    await expect(button('관람대 건설 · 1,500골드')).toBeHidden();
    await expect(dialog).toBeHidden();
    // Advance only countdowns in the isolated park. Every action goes through the UI.
    const due = () => new Date(Date.now() - 1000);
    await database.building.updateMany({
      where: { parkId, typeId: 'visitor-viewing-platform' },
      data: { completesAt: due() },
    });
    await capture('scout');
    await expect(dialog.locator('img')).toHaveAttribute('src', /jin-and-para/);
    await say('초원 조사하기');
    await expect(page).toHaveURL(/exploration.*first-iguanodon-v1/);
    await button('탐험가 고용').click();
    await button('탐험가 파견').click();
    await expect(page.getByLabel(/귀환까지/).first()).toBeVisible();
    await database.scoutAssignment.updateMany({
      where: { scout: { parkId }, missionId: 'first-iguanodon-v1' },
      data: { completesAt: due() },
    });
    await page.reload();
    await button('보고서 수령').click();
    await capture('hatch');
    await expect(dialog.locator('img')).toHaveAttribute('src', /nest/);
    await expect(dialog).not.toContainText('작은 앞발');
    await say('다음');
    await say('첫 알 확인하기');
    await expect(button('부화 시작 · 60초')).toBeInViewport();
    await button('부화 시작 · 60초').click();
    await expect(page.getByRole('heading', { name: /부화 중/ })).toBeVisible();
    await database.hatchingQueue.updateMany({
      where: { userId, speciesId: 'iguanodon' },
      data: { completesAt: due() },
    });
    await expect(button('이구아노돈 만나기')).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await button('이구아노돈 만나기').click();
    await capture('place');
    await expect(dialog).toContainText('작은 앞발');
    await say('다음');
    await say('이구아노돈 배치하기');
    await button('공룡 배치 확정').click();
    await expect(dialog).toBeHidden();
    await button('관리 패널 닫기').click();
    await capture('neighbor');
    await say('다음 장면');
    await capture('family');
    await say('대사 넘기기');
    await expect(dialog).toContainText('트리케라톱스와 스테고사우루스');
    await say('1장 마치기');
    await expect(dialog).toBeHidden();
    expect((await progress()).completed).toBe(true);
    await page.reload();
    await expect(page.getByTestId('park-map')).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(errors).toEqual([]);
  } catch (error) {
    await page.screenshot({ path: testInfo.outputPath('failure.png') });
    throw error;
  } finally {
    // Stop park polling before detaching the isolated API and draining pending requests.
    await page.goto('about:blank');
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
    await database.user.deleteMany({ where: { tossId } });
  }
});
