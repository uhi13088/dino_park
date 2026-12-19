import { expect, type APIRequestContext } from '@playwright/test';

// Mateo leaves the usual admission, care, construction and research rates unchanged.
export async function selectTestLeader(
  request: APIRequestContext,
  headers: Record<string, string>,
) {
  const selection = await request.patch('/api/parks/me/leader', {
    headers,
    data: { leaderId: 'mateo' },
  });
  await expect(selection).toBeOK();
}

/** Finish the opening for fixtures that go directly to an authenticated screen. */
export async function completePrologue(
  request: APIRequestContext,
  headers: Record<string, string>,
) {
  const chapter = '/api/stories/chapters/prologue';
  const start = await request.post(chapter + '/start', { headers });
  await expect(start).toBeOK();
  let { data: story } = await start.json();
  for (let scene = 0; scene < 4 && !story.isChapterComplete; scene += 1) {
    const advance = await request.post(chapter + '/advance', {
      headers,
      data: { sceneId: story.currentScene.id, choiceId: story.currentScene.choices?.[0]?.id },
    });
    await expect(advance).toBeOK();
    ({ data: story } = await advance.json());
  }
  expect(story.isChapterComplete).toBe(true);
}
