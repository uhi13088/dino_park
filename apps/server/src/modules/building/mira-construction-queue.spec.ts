import type { Prisma } from '@prisma/client';
import {
  calculateMiraBuildingSeconds,
  calculateMiraBuildingGold,
  RESEARCH_STORAGE_ID,
} from '@dino-park/game-data';
import { AT, building } from '../park/park-admission.fixtures';
import {
  miraConstructionStartsAt,
  miraFollowup,
  releaseMiraConstruction,
  saveMiraConstruction,
  scheduleMiraConstruction,
} from './mira-construction-queue';

it('prices ordinary Mira facilities and leaves research facilities unchanged', () => {
  expect(calculateMiraBuildingGold('production-lumberyard', 'mira', 1_500)).toBe(1_380);
  expect(calculateMiraBuildingGold('production-lumberyard', 'alex', 1_500)).toBe(1_500);
  expect(calculateMiraBuildingGold(RESEARCH_STORAGE_ID, 'mira', 1_500)).toBe(1_500);
});

it('reserves one job at the earliest finish and brings it forward when a builder is freed early', async () => {
  const now = new Date(AT);
  const earlier = {
    ...building('first', 'production-lumberyard', 12, 8),
    status: 'CONSTRUCTING' as const,
    completesAt: new Date(AT + 30_000),
  };
  const later = { ...earlier, id: 'second', completesAt: new Date(AT + 90_000) };
  const park = {
    id: 'park',
    level: 15,
    leaderId: 'mira',
    buildings: [earlier, later],
    miraConstructionQueue: null as Prisma.JsonValue,
  };
  const tx = {
    building: {
      findUnique: jest.fn().mockResolvedValue({ completesAt: new Date(AT + 90_000) }),
      update: jest.fn(),
    },
    park: { update: jest.fn() },
  };
  const db = tx as unknown as Prisma.TransactionClient;
  await expect(
    scheduleMiraConstruction(db, { ...park, level: 14 }, 'production-quarry', now, true, true),
  ).rejects.toThrow('Lv.15');
  const start = await scheduleMiraConstruction(db, park, 'production-quarry', now, true, true);
  expect(start).toEqual(new Date(AT + 30_000));
  park.miraConstructionQueue = await saveMiraConstruction(db, park.id, 'reserved', now, start);
  await expect(
    scheduleMiraConstruction(db, park, 'production-feed-factory', now, true, true),
  ).rejects.toThrow('예정된 공사');
  await releaseMiraConstruction(db, park, later, new Date(AT + 5_000));
  expect(tx.building.update).toHaveBeenCalledWith({
    where: { id: 'reserved' },
    data: { completesAt: new Date(AT + 65_000) },
  });
  expect(tx.park.update).toHaveBeenCalledTimes(2);
});

it('only shortens eligible builds from Lv.20, respecting a minimum duration', () => {
  const mira = { leaderId: 'mira', level: 20 };
  expect(calculateMiraBuildingSeconds('production-lumberyard', { ...mira, level: 19 }, 60)).toBe(
    60,
  );
  expect(calculateMiraBuildingSeconds('production-lumberyard', mira, 60)).toBe(54);
  expect(calculateMiraBuildingSeconds('visitor-viewing-platform', mira, 60, 55)).toBe(55);
  expect(calculateMiraBuildingSeconds(RESEARCH_STORAGE_ID, mira, 60)).toBe(60);
});

it('keeps a prepaid follow-up attached to its own active construction when a different builder finishes', async () => {
  const now = new Date(AT);
  const tx = {
    building: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    park: { update: jest.fn() },
  };
  const db = tx as unknown as Prisma.TransactionClient;
  const job = {
    ...building('here', 'visitor-viewing-platform', 12, 8),
    status: 'CONSTRUCTING' as const,
    completesAt: new Date(AT + 27000),
  };
  const park = {
    id: 'park',
    miraConstructionQueue: await saveMiraConstruction(db, 'park', 'here', now, job.completesAt, {
      chainLevel: 2,
      durationSeconds: 540,
    }),
  };
  expect(miraFollowup(park.miraConstructionQueue)?.chainLevel).toBe(2);
  expect(miraConstructionStartsAt(park.miraConstructionQueue, 'here', AT)).toBeNull();
  await releaseMiraConstruction(db, park, { ...job, id: 'other' }, now);
  expect(tx.building.updateMany).not.toHaveBeenCalled();
  expect(tx.park.update).toHaveBeenCalledTimes(1);
  await releaseMiraConstruction(db, park, job, now);
  expect(tx.building.updateMany).toHaveBeenCalledWith({
    where: { parkId: 'park', id: 'here', status: 'ACTIVE', level: 1 },
    data: { status: 'UPGRADING', level: 2, completesAt: new Date(AT + 540000) },
  });
  expect(tx.park.update).toHaveBeenCalledTimes(2);
});
