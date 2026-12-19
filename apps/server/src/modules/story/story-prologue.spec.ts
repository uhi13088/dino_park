import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { StoryService } from './story.service';

function setup() {
  const saved = {
    chapterId: 'prologue',
    sceneId: 'prologue-scene-1',
    completed: false,
    choices: [],
    effects: {},
  };
  const tx = {
    $queryRaw: jest.fn(),
    storyProgress: {
      findUnique: jest.fn().mockResolvedValue(saved),
      update: jest.fn(({ data }) => Object.assign(saved, data)),
    },
    characterAffinity: { findUnique: jest.fn(), create: jest.fn() },
    storyFlag: { upsert: jest.fn() },
  };
  const service = new StoryService({
    ...tx,
    $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
  } as unknown as PrismaService);
  return { service, saved, tx };
}

test('arrival cannot be skipped through advance, a forced next scene or legacy completion', async () => {
  const { service, saved, tx } = setup();
  saved.sceneId = 'prologue-scene-2';
  for (const action of [
    {},
    { sceneId: saved.sceneId, nextSceneId: 'prologue-scene-3' },
    { sceneId: saved.sceneId, choiceId: 'not-an-answer' },
  ]) {
    await expect(service.advanceScene('user', 'prologue', action)).rejects.toThrow(
      BadRequestException,
    );
  }
  await expect(service.completeChapter('user', 'prologue')).rejects.toThrow(BadRequestException);
  expect(tx.storyProgress.update).not.toHaveBeenCalled();
  expect(tx.characterAffinity.create).not.toHaveBeenCalled();
  expect(tx.storyFlag.upsert).not.toHaveBeenCalled();
});

test.each([
  ['prologue-choice-1a', 10],
  ['prologue-choice-1b', 0],
  ['prologue-choice-1c', 5],
] as const)(
  'resumes after %s without repeating the choice or its effects',
  async (choiceId, points) => {
    const { service, saved, tx } = setup();
    const resume = () => service.startChapter('user', 'prologue');
    const advance = (sceneId: string, answer?: string) =>
      service.advanceScene('user', 'prologue', { sceneId, choiceId: answer });
    const letter = (await resume()).currentScene;
    expect(letter?.dialogues[0].speaker).toBe('arthur');
    expect(letter?.dialogues.some(({ text }) => text.includes('알렉스'))).toBe(false);
    expect((await advance('prologue-scene-1')).currentScene?.title).toBe('도착');
    await advance('prologue-scene-2', choiceId);
    expect((await resume()).currentScene?.title).toBe('폐허');
    await advance('prologue-scene-2', choiceId);
    expect(saved.choices).toEqual([choiceId]);
    expect(tx.characterAffinity.create).toHaveBeenCalledTimes(1);
    expect(tx.characterAffinity.create).toHaveBeenCalledWith({
      data: { userId: 'user', characterId: 'jin', affinity: points, level: 1 },
    });
    expect(tx.storyFlag.upsert).toHaveBeenCalledTimes(choiceId === 'prologue-choice-1b' ? 1 : 0);
    const encounter = (await advance('prologue-scene-3')).currentScene;
    expect(encounter?.dialogues[0].text).toContain('브라키오사우루스');
    expect((await advance('prologue-scene-4')).isChapterComplete).toBe(true);
    expect(await resume()).toMatchObject({
      isChapterComplete: true,
      currentScene: null,
      rewards: [],
    });
    expect(tx.storyProgress.update).toHaveBeenCalledTimes(4);
  },
);
