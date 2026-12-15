import type { Prisma } from '@prisma/client';
import { calculateMiraBuildingGold, RESEARCH_STORAGE_ID } from '@dino-park/game-data';
import { AT, building } from '../park/park-admission.fixtures';
import {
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
