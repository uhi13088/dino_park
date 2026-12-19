import { describe, expect, it } from 'vitest';
import { FIRST_CHAPTER_SEGMENTS, getChapterById } from '@dino-park/game-data';
import type { FirstExpeditionStage } from '@dino-park/shared';
import type { StoryChapterEntry } from '@/api/queries';
import { firstChapterMoment } from './FirstChapterFlow';

const chapter = getChapterById('chapter-1')!;
const scene = (index: number, readThrough?: number): StoryChapterEntry => ({
  chapter,
  currentSceneId: chapter.scenes[index].id,
  isUnlocked: true,
  isStarted: true,
  isCompleted: false,
  readThrough,
});
const opening = { totalVisitors: 0, isOpen: false, viewingPlatform: null };
const egg = (stage: FirstExpeditionStage) => ({
  stage,
  dinosaur:
    stage === 'placement' || stage === 'complete'
      ? {
          id: 'baby',
          speciesId: 'iguanodon',
          nickname: null,
          level: 1,
          exp: 0,
          happiness: 100,
          hunger: 0,
          intimacy: 0,
          positionX: 9,
          positionY: 10,
          isInPark: stage === 'complete',
        }
      : null,
});
const park = { operations: opening, paraPlaced: false, expedition: egg('locked') };

describe('1장 자동 대화', () => {
  it('covers each of the official lines in order exactly once', () => {
    for (const { id, dialogues } of chapter.scenes) {
      const lines = Object.values(FIRST_CHAPTER_SEGMENTS)
        .filter(({ sceneId }) => sceneId === id)
        .flatMap(({ start, end }) => dialogues.slice(start, end + 1));
      expect(lines).toEqual(dialogues);
    }
  });

  it('starts only after unlock and leaves completed chapters alone', () => {
    expect(firstChapterMoment({ ...scene(0), isUnlocked: false }, park)).toBeUndefined();
    expect(firstChapterMoment({ ...scene(0), isStarted: false }, park)).toBe('start');
    expect(firstChapterMoment({ ...scene(0), isCompleted: true }, park)).toBeUndefined();
  });

  it('does not repeat a handoff on refresh, removal or a second opening', () => {
    const placed = { ...park, paraPlaced: true };
    expect(firstChapterMoment(scene(0), park)).toBe('welcome');
    expect(firstChapterMoment(scene(0, 1), park)).toBeUndefined();
    expect(firstChapterMoment(scene(0, 1), placed)).toBe('admission');
    expect(firstChapterMoment(scene(0, 4), placed)).toBeUndefined();
    expect(firstChapterMoment(scene(0, 4), park)).toBeUndefined();
    expect(
      firstChapterMoment(scene(0), { ...placed, operations: { ...opening, isOpen: true } }),
    ).toBeUndefined();
  });

  it('requires paid entry and an actual completed platform before the expedition', () => {
    const operations = { ...opening, isOpen: true, totalVisitors: 1 };
    const withPlatform = (status: string) => ({
      ...park,
      operations: {
        ...operations,
        viewingPlatform: { id: 'platform', level: 1, status, completesAt: null },
      },
    });
    expect(firstChapterMoment(scene(0, 4), { ...park, operations })).toBe('platform');
    expect(firstChapterMoment(scene(0, 5), { ...park, operations })).toBeUndefined();
    expect(firstChapterMoment(scene(0), withPlatform('CONSTRUCTING'))).toBeUndefined();
    expect(firstChapterMoment(scene(0), withPlatform('ACTIVE'))).toBe('advance');
    expect(firstChapterMoment(scene(1), { ...park, expedition: egg('available') })).toBe('scout');
    expect(
      firstChapterMoment(scene(1, 0), { ...park, expedition: egg('available') }),
    ).toBeUndefined();
  });

  it('waits for claim and placement and never shows a released animal as exhibited', () => {
    for (const stage of ['reward', 'hatching', 'hatch_ready'] as const) {
      expect(firstChapterMoment(scene(1), { ...park, expedition: egg(stage) })).toBeUndefined();
    }
    expect(firstChapterMoment(scene(1, 0), { expedition: egg('egg') })).toBe('hatch');
    expect(firstChapterMoment(scene(1, 2), { expedition: egg('egg') })).toBeUndefined();
    expect(firstChapterMoment(scene(1, 2), { expedition: egg('placement') })).toBe('place');
    expect(
      firstChapterMoment(scene(1, 4), { ...park, expedition: egg('placement') }),
    ).toBeUndefined();
    const done = { ...park, expedition: egg('complete') };
    expect(firstChapterMoment(scene(1, 4), done)).toBe('neighbor');
    expect(firstChapterMoment(scene(2), done)).toBe('family');
    expect(firstChapterMoment(scene(1, 5), done)).toBeUndefined();
    expect(firstChapterMoment(scene(2, 5), done)).toBeUndefined();
    done.expedition.dinosaur = null;
    expect(firstChapterMoment(scene(1, 4), done)).toBeUndefined();
    expect(firstChapterMoment(scene(2), done)).toBeUndefined();
  });
});
