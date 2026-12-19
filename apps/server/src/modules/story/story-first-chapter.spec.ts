import { BadRequestException } from '@nestjs/common';
import { FIRST_EXPEDITION } from '@dino-park/game-data';
import { PARK_ADMISSION } from '@dino-park/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { StoryService } from './story.service';

const userId = 'keeper';
const chapterId = 'chapter-1';
const platform = { typeId: PARK_ADMISSION.platformTypeId, level: 1, status: 'ACTIVE' };
const speciesId = FIRST_EXPEDITION.speciesId;

function setup(sceneId = 'ch1-scene-1') {
  const saved = { chapterId, sceneId, completed: false, choices: [], effects: {} };
  const park = {
    totalVisitors: 0,
    buildings: [] as (typeof platform)[],
    dinosaurs: [] as { speciesId: string; isInPark: boolean }[],
    dinosaurCollections: [] as { speciesId: string }[],
  };
  const tx = {
    $queryRaw: jest.fn(),
    storyProgress: {
      findUnique: jest.fn().mockResolvedValue(saved),
      update: jest.fn(({ data }) => Object.assign(saved, data)),
    },
    park: { findUnique: jest.fn().mockResolvedValue(park) },
    hatchingQueue: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const service = new StoryService({
    ...tx,
    $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
  } as unknown as PrismaService);
  return {
    saved,
    park,
    tx,
    service,
    bookmark: (readThrough: number, id = saved.sceneId) =>
      service.advanceScene(userId, chapterId, { sceneId: id, readThrough }),
    resume: () => service.startChapter(userId, chapterId),
    read: () => service.getChapterProgress(userId, chapterId),
    advance: (nextSceneId?: string) =>
      service.advanceScene(userId, chapterId, { sceneId: saved.sceneId, nextSceneId }),
    complete: () => service.completeChapter(userId, chapterId),
  };
}

test('a reading position survives reopening and late requests without advancing the scene', async () => {
  const { bookmark, service, saved, resume, park, advance, tx } = setup();
  saved.effects = { otherEffect: 'preserved' };
  expect(await resume()).not.toHaveProperty('readThrough');
  await expect(bookmark(1)).resolves.toMatchObject({ readThrough: 1 });
  await expect(bookmark(4)).resolves.toMatchObject({ readThrough: 4 });
  for (const index of [4, 1]) {
    await expect(bookmark(index)).resolves.toMatchObject({ readThrough: 4 });
  }
  expect(tx.storyProgress.update).toHaveBeenCalledTimes(2);
  expect(saved).toMatchObject({
    sceneId: 'ch1-scene-1',
    completed: false,
    effects: { otherEffect: 'preserved' },
    choices: [],
  });
  expect(
    (await service.getAvailableChapters(userId)).find(({ chapter }) => chapter.id === chapterId),
  ).toMatchObject({ currentSceneId: 'ch1-scene-1', readThrough: 4, completedScenes: 0 });
  await expect(resume()).resolves.toMatchObject({ readThrough: 4 });
  await expect(bookmark(5)).rejects.toThrow(BadRequestException);
  park.totalVisitors = 1;
  await expect(bookmark(5)).resolves.toMatchObject({ readThrough: 5 });
  await expect(advance()).rejects.toThrow(BadRequestException);

  park.buildings.push(platform);
  expect(await advance()).not.toHaveProperty('readThrough');
  await expect(bookmark(0)).resolves.toMatchObject({ readThrough: 0 });
  await expect(bookmark(5, 'ch1-scene-1')).resolves.toMatchObject({
    readThrough: 0,
    currentScene: { id: 'ch1-scene-2' },
  });
  await expect(resume()).resolves.toMatchObject({ readThrough: 0 });
});

test('the first hatch only permits bookmarks for earned dialogue segments', async () => {
  const { tx, bookmark, park, advance, complete, resume } = setup('ch1-scene-2');
  for (const index of [-1, 0.5, 1, 2, 3, 4, 5]) {
    await expect(bookmark(index)).rejects.toThrow(BadRequestException);
  }
  expect(tx.storyProgress.update).not.toHaveBeenCalled();
  tx.hatchingQueue.findFirst.mockResolvedValue({ readyToStart: true });
  await expect(bookmark(2)).resolves.toMatchObject({ readThrough: 2 });
  await expect(bookmark(4)).rejects.toThrow(BadRequestException);
  park.dinosaurs.push({ speciesId, isInPark: false });
  await expect(bookmark(4)).resolves.toMatchObject({ readThrough: 4 });
  await expect(bookmark(5)).rejects.toThrow(BadRequestException);
  await expect(advance()).rejects.toThrow(BadRequestException);
  park.dinosaurs[0].isInPark = true;
  expect(await advance()).not.toHaveProperty('readThrough');
  await expect(bookmark(6)).rejects.toThrow(BadRequestException);
  await complete();
  expect(await resume()).not.toHaveProperty('readThrough');
});

test('a bookmark must name its own scene and cannot make a choice or jump ahead', async () => {
  const { service, tx } = setup();
  const sceneId = 'ch1-scene-1';
  for (const action of [
    {},
    { sceneId, choiceId: 'made-up' },
    { sceneId, nextSceneId: 'ch1-scene-2' },
  ]) {
    await expect(
      service.advanceScene(userId, chapterId, { ...action, readThrough: 1 }),
    ).rejects.toThrow(BadRequestException);
  }
  expect(tx.storyProgress.update).not.toHaveBeenCalled();
});

test('requires a paid guest and a completed viewing platform before the scout scene', async () => {
  const { park, resume, advance, complete, tx } = setup();
  Object.assign(park, { firstVisitorsRewarded: true, recoveryIntroVisitors: 10 });
  park.buildings.push(platform);
  expect((await resume()).requirement).toMatchObject({ firstStep: 'admission' });
  await expect(advance('ch1-scene-2')).rejects.toThrow(BadRequestException);
  await expect(complete()).rejects.toThrow(BadRequestException);

  park.totalVisitors = 1;
  park.buildings[0] = { ...platform, status: 'CONSTRUCTING' };
  expect((await resume()).requirement).toMatchObject({
    firstStep: 'platform',
    kind: 'facility',
    facilityId: platform.typeId,
  });
  await expect(advance()).rejects.toThrow(BadRequestException);
  expect(tx.storyProgress.update).not.toHaveBeenCalled();
  expect(tx.park.findUnique).toHaveBeenCalledWith({
    where: { userId },
    select: expect.objectContaining({
      buildings: expect.objectContaining({ where: { typeId: platform.typeId } }),
    }),
  });
  park.buildings[0] = platform;
  await expect(advance('ch1-scene-3')).rejects.toThrow(BadRequestException);
  park.buildings[0] = { ...platform, status: 'UPGRADING', level: 2 };
  await expect(advance()).resolves.toMatchObject({
    currentScene: { id: 'ch1-scene-2' },
    requirement: { firstStep: 'scout', kind: 'exploration', missionId: FIRST_EXPEDITION.id },
  });
});

test('the first egg must be collected and placed, not just ready or in the codex', async () => {
  const { park, resume, read, advance, complete, tx } = setup('ch1-scene-2');
  await expect(advance()).rejects.toThrow(BadRequestException);
  expect(tx.hatchingQueue.findFirst).toHaveBeenCalledWith({
    where: { userId, speciesId, completed: false },
    select: expect.anything(),
  });
  for (const [readyToStart, delta, message] of [
    [true, 0, '시작'],
    [false, 60_000, '부화 중'],
    [false, -1, '수령'],
  ] as const) {
    tx.hatchingQueue.findFirst.mockResolvedValue({
      readyToStart,
      completesAt: new Date(Date.now() + delta),
    });
    expect((await resume()).requirement).toMatchObject({
      firstStep: 'hatch',
      message: expect.stringContaining(message),
    });
    await expect(advance('ch1-scene-3')).rejects.toThrow(BadRequestException);
    await expect(complete()).rejects.toThrow(BadRequestException);
  }

  park.dinosaurCollections.push({ speciesId });
  park.dinosaurs.push({ speciesId, isInPark: false });
  expect((await read()).requirement).toMatchObject({ firstStep: 'place' });
  await expect(advance()).rejects.toThrow(BadRequestException);
  await expect(complete()).rejects.toThrow(BadRequestException);
  expect(tx.storyProgress.update).not.toHaveBeenCalled();
  expect(tx.park.findUnique).toHaveBeenCalledWith({
    where: { userId },
    select: expect.objectContaining({
      dinosaurs: expect.objectContaining({ where: { speciesId, isRelief: false } }),
      dinosaurCollections: expect.objectContaining({ where: { speciesId } }),
    }),
  });
  park.dinosaurs[0].isInPark = true;
  await expect(advance()).resolves.toMatchObject({ currentScene: { id: 'ch1-scene-3' } });
  await expect(complete()).resolves.toMatchObject({ completed: true });
  await expect(complete()).resolves.toMatchObject({ completed: true });
  await expect(resume()).resolves.toMatchObject({ isChapterComplete: true, rewards: [] });
  expect(tx.storyProgress.update).toHaveBeenCalledTimes(2);
});

test('closing the last conversations saves them without completing the chapter', async () => {
  const { park, bookmark, resume, advance } = setup('ch1-scene-2');
  park.dinosaurs.push({ speciesId, isInPark: true });
  await bookmark(5);
  expect(await resume()).toMatchObject({ readThrough: 5, currentScene: { id: 'ch1-scene-2' } });
  expect(await advance()).not.toHaveProperty('readThrough');
  await bookmark(5);
  expect(await resume()).toMatchObject({ readThrough: 5, isChapterComplete: false });
  expect(await advance()).toMatchObject({ isChapterComplete: true });
});

test('an exhibited legacy iguanodon counts without another hatch or feeding', async () => {
  const { park, resume, advance } = setup('ch1-scene-2');
  park.dinosaurs.push({ speciesId, isInPark: false }, { speciesId, isInPark: true });
  expect((await resume()).requirement).toBeUndefined();
  await expect(advance()).resolves.toMatchObject({ currentScene: { id: 'ch1-scene-3' } });
});

test('released iguanodons give a non-blocking recovery hint on both scenes', async () => {
  const { park, read, resume, advance, complete, tx } = setup('ch1-scene-2');
  park.dinosaurCollections.push({ speciesId });
  expect((await read()).releasedIguanodon).toBe(true);
  const state = await resume();
  expect(state.releasedIguanodon).toBe(true);
  expect(state.requirement).toBeUndefined();
  await expect(advance()).resolves.toMatchObject({
    currentScene: { id: 'ch1-scene-3' },
    releasedIguanodon: true,
  });
  expect(tx.hatchingQueue.findFirst).not.toHaveBeenCalled();
  await expect(complete()).resolves.toMatchObject({ completed: true });
});
