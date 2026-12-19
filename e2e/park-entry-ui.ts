import { expect, type Page } from '@playwright/test';

type FirstChapterMoment =
  | 'welcome'
  | 'admission'
  | 'platform'
  | 'scout'
  | 'hatch'
  | 'place'
  | 'neighbor'
  | 'family';

export async function expectFirstChapterMoment(page: Page, moment: FirstChapterMoment) {
  const dialog = page.getByRole('dialog', { name: '1장 새로운 시작', exact: true });
  await expect(dialog).toHaveAttribute('data-moment', moment, { timeout: 45_000 });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function closeFirstChapterMoment(page: Page, moment: FirstChapterMoment) {
  const dialog = await expectFirstChapterMoment(page, moment);
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Start as Alex and finish the required introduction using the real game controls. */
export async function enterFirstPark(page: Page, { closeWelcome = true } = {}) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/');
  await click('게임 시작');

  const roster = page.getByRole('group', { name: '리더 후보' });
  await expect(roster.getByRole('button')).toHaveCount(8, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^나중에 선택/ })).toHaveCount(0);
  await expect
    .poll(() =>
      roster
        .locator('img')
        .evaluateAll(
          (images: HTMLImageElement[]) =>
            new Set(images.filter((image) => image.naturalWidth > 0).map((image) => image.src))
              .size,
        ),
    )
    .toBe(8);
  await roster.getByRole('button', { name: /^알렉스 ·/ }).click();
  await click('알렉스 선택');
  await click('이 리더로 시작');

  await click('대사 넘기기');
  await click('다음 장면');
  const story = page.getByRole('region', { name: '프롤로그 유산' });
  await expect(story).toContainText('닥터 진');
  await click('대사 넘기기');
  await expect(
    story.getByRole('group', { name: '닥터 진에게 대답하기' }).getByRole('button'),
  ).toHaveCount(3);
  await click('15년 전... 무슨 일이 있었죠?');
  await click('대사 넘기기');
  await click('다음 장면');
  await click('대사 넘기기');
  await click('파라 만나기');
  if (closeWelcome) await closeFirstChapterMoment(page, 'welcome');
}
