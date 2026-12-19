import { EARLY_SYNTHESIS_SAFETY_FLAG, emptySafariLayout } from '@dino-park/shared';
import type { FirstSynthesisJob, Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AT, building, dinosaur, world } from '../park/park-admission.fixtures';
import type { ParkOperationsService } from '../park/park-operations.service';
import { MilestoneSynthesisService } from './milestone-synthesis.service';

const clock = new Date(AT + 3_600_000);
const waiting = (id: string) => ({ ...dinosaur(id, 'stegoceratops'), isInPark: false });

function setup() {
  const job: FirstSynthesisJob = {
    parkId: 'park',
    parentIds: ['trike', 'stego'],
    labId: 'lab',
    startedAt: new Date(AT - 1000),
    readyAt: new Date(AT),
    claimedAt: new Date(AT + 60_000),
    resultDinosaurId: 'missing',
    exhibitedAt: null,
  };
  const park = {
    ...world(),
    id: 'park',
    level: 5,
    firstSynthesis: job,
    dinosaurCollections: [],
    safariLayout: null as Prisma.JsonValue,
  };
  const flags = [{ flagId: EARLY_SYNTHESIS_SAFETY_FLAG }];
  const rides: { dinosaurId: string | null; pendingDinosaurId: string | null }[] = [];
  const repeatJobs: { parentIds: string[] }[] = [];
  const experiments: { parentIds: string[] }[] = [];
  const tx = {
    park: { findUniqueOrThrow: jest.fn(async () => park) },
    currency: { findUniqueOrThrow: jest.fn(async () => ({ gold: 90 })), update: jest.fn() },
    resourceInventory: { findMany: jest.fn(async () => []), updateMany: jest.fn() },
    storyFlag: {
      findMany: jest.fn(async () => flags),
      create: jest.fn(async ({ data }) => flags.push({ flagId: data.flagId })),
    },
    firstSynthesisJob: {
      update: jest.fn(async ({ data }) => Object.assign(job, data)),
    },
    dinosaur: {
      create: jest.fn(async ({ data }) => {
        const created = { ...dinosaur('created', 'stegoceratops'), ...data };
        park.dinosaurs.push(created);
        return created;
      }),
      update: jest.fn(async ({ where, data }) => {
        const prior = park.dinosaurs.find(({ id }) => id === where.id)!;
        return Object.assign(prior, data);
      }),
    },
    dinosaurCollection: { upsert: jest.fn() },
    parkRideVenue: { findMany: jest.fn(async () => rides) },
    repeatSynthesisJob: { findMany: jest.fn(async () => repeatJobs) },
    experimentalHybridJob: { findMany: jest.fn(async () => experiments) },
  };
  const prisma = { $transaction: jest.fn(async (run) => run(tx)) };
  const operations = { settleInTransaction: jest.fn(async () => ({ settledAt: clock })) };
  const service = new MilestoneSynthesisService(
    prisma as unknown as PrismaService,
    operations as unknown as ParkOperationsService,
  );
  return { service, tx, park, job, rides, repeatJobs, experiments, operations };
}

describe('first Stegoceratops restoration', () => {
  it('keeps the first synthesis price, time and guaranteed success for Ines', async () => {
    const { service, park } = setup();
    Object.assign(park, { leaderId: 'ines' });
    expect((await service.getState('user')).recipe).toMatchObject({
      goldCost: 4000,
      durationMs: 1800000,
      firstSynthesisRule: { successRate: 1 },
    });
  });

  it('protects the original claim and registers it once without consuming the restore', async () => {
    const { service, tx, job } = setup();
    job.claimedAt = null;
    job.resultDinosaurId = null;
    const claimed = await service.claim('user');
    expect(claimed).toMatchObject({
      firstExhibition: 'protected',
      job: { status: 'claimed', resultDinosaurId: 'created' },
    });
    await service.claim('user');
    await service.restore('user');
    expect(tx.dinosaur.create).toHaveBeenCalledTimes(1);
    expect(tx.dinosaurCollection.upsert).toHaveBeenCalledTimes(1);
    expect(tx.storyFlag.create).not.toHaveBeenCalled();
  });

  it('creates one protected waiting result without re-awarding any collection or currency', async () => {
    const { service, tx, job, operations, park } = setup();
    const originalClaim = job.claimedAt;
    expect((await service.getState('user')).firstExhibition).toBe('needs-restore');
    const restored = await service.restore('user');
    expect(restored.firstExhibition).toBe('protected');
    expect(restored.job).toMatchObject({ status: 'claimed', resultDinosaurId: 'created' });
    expect(job.claimedAt).toEqual(originalClaim);
    expect(job.exhibitedAt).toBeNull();
    expect(operations.settleInTransaction).toHaveBeenCalledWith(tx, 'user', true);
    expect(await service.restore('user')).toEqual(restored);
    expect(await service.claim('user')).toMatchObject({ firstExhibition: 'protected' });
    expect(tx.dinosaur.create).toHaveBeenCalledTimes(1);
    expect(tx.dinosaur.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        speciesId: 'stegoceratops',
        isInPark: false,
        lastFedAt: clock,
      }),
    });
    expect(tx.storyFlag.create).toHaveBeenCalledTimes(1);
    expect(tx.currency.update).not.toHaveBeenCalled();
    expect(tx.resourceInventory.updateMany).not.toHaveBeenCalled();
    expect(tx.dinosaurCollection.upsert).not.toHaveBeenCalled();

    park.dinosaurs = park.dinosaurs.filter(({ id }) => id !== 'created');
    expect((await service.getState('user')).firstExhibition).toBe('restore-unavailable');
    await expect(service.restore('user')).rejects.toThrow('이미 사용');
    expect(tx.dinosaur.create).toHaveBeenCalledTimes(1);
  });

  it('rebinds an eligible displayed animal in waiting while preserving accrued care', async () => {
    const { service, tx, park, rides, repeatJobs, experiments } = setup();
    const layout = emptySafariLayout();
    layout.zones.herbivore.dinosaurIds = ['safari'];
    park.safariLayout = { layout } as unknown as Prisma.JsonObject;
    park.dinosaurs.push(
      waiting('safari'),
      waiting('ride'),
      waiting('repeat'),
      waiting('experiment'),
      dinosaur('displayed', 'stegoceratops'),
    );
    park.buildings.push(building('hybrid', 'habitat-hybrid-zone', 8, 8));
    park.technologyResearch = [
      { technologyId: 'care-adaptation', level: 1, completesAt: new Date(AT) },
    ];
    rides.push({ dinosaurId: null, pendingDinosaurId: 'ride' });
    repeatJobs.push({ parentIds: ['repeat'] });
    experiments.push({ parentIds: ['experiment'] });

    const restored = await service.restore('user');
    expect(restored.job?.resultDinosaurId).toBe('displayed');
    expect(restored.firstExhibition).toBe('protected');
    expect(tx.dinosaur.create).not.toHaveBeenCalled();
    expect(tx.dinosaur.update).toHaveBeenCalledWith({
      where: { id: 'displayed' },
      data: {
        isInPark: false,
        happiness: 94,
        hunger: 4,
        careProgress: { at: clock.getTime(), savedMs: 3_600_000 },
      },
    });
    expect(tx.dinosaurCollection.upsert).not.toHaveBeenCalled();
  });

  it('defers recovery when all existing candidates are reserved without consuming the one-time receipt', async () => {
    const { service, tx, park, rides } = setup();
    park.dinosaurs.push(waiting('ride'));
    rides.push({ dinosaurId: 'ride', pendingDinosaurId: null });
    await expect(service.restore('user')).rejects.toThrow('활동을 마치고');
    expect(tx.dinosaur.create).not.toHaveBeenCalled();
    expect(tx.storyFlag.create).not.toHaveBeenCalled();
    rides.length = 0;
    expect((await service.restore('user')).job?.resultDinosaurId).toBe('ride');
  });

  it('requires the original claim and retains an existing exhibited milestone after the dinosaur leaves', async () => {
    const { service, tx, job } = setup();
    job.claimedAt = null;
    expect((await service.getState('user')).firstExhibition).toBeUndefined();
    await expect(service.restore('user')).rejects.toThrow('먼저 수령');
    job.claimedAt = new Date(AT);
    job.exhibitedAt = new Date(AT + 60_000);
    expect((await service.restore('user')).firstExhibition).toBe('exhibited');
    expect(tx.dinosaur.create).not.toHaveBeenCalled();
    expect(tx.storyFlag.create).not.toHaveBeenCalled();
  });
});
