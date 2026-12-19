import { FIRST_EXPEDITION, FREE_SURVEY_SPOTS, getDinosaurById } from '@dino-park/game-data';
import { FirstExpeditionService } from './first-expedition.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ParkOperationsService } from '../park/park-operations.service';

function fixture() {
  let id = 0;
  const now = new Date();
  const state = {
    user: { id: 'owner', tutorialStep: 0 },
    park: {
      id: 'park',
      userId: 'owner',
      level: 2,
      exp: 0,
      gridSizeX: 20,
      gridSizeY: 20,
      buildings: [{ id: 'platform', typeId: 'visitor-viewing-platform', status: 'ACTIVE' }],
      dinosaurs: [] as Array<Record<string, unknown>>,
      dinosaurCollections: [] as Array<{ speciesId: string }>,
    },
    currency: { gold: 10000, explorationEnergy: 30, energyLastRechargedAt: now },
    mission: null as Record<string, unknown> | null,
    eggs: [] as Array<Record<string, unknown>>,
    receipts: new Set<string>(),
  };
  const update = (object: Record<string, unknown>, data: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && 'decrement' in value)
        object[key] = Number(object[key]) - Number(value.decrement);
      else object[key] = value;
    }
    return object;
  };
  const tx = {
    park: {
      findUnique: jest.fn(async () => state.park),
      findUniqueOrThrow: jest.fn(async () => state.park),
      update: jest.fn(async ({ data }) => update(state.park, data)),
    },
    user: {
      findUniqueOrThrow: jest.fn(async () => state.user),
      updateMany: jest.fn(async ({ data }) => {
        state.user.tutorialStep = data.tutorialStep;
        return { count: 1 };
      }),
    },
    currency: {
      findUniqueOrThrow: jest.fn(async () => state.currency),
    },
    exploration: {
      findUnique: jest.fn(async ({ where }) =>
        where.id ? (state.mission?.id === where.id ? state.mission : null) : state.mission,
      ),
      update: jest.fn(async ({ data }) => update(state.mission!, data)),
    },
    hatchingQueue: {
      findUnique: jest.fn(
        async ({ where }) =>
          state.eggs.find((egg) =>
            where.id ? egg.id === where.id : egg.sourceExplorationId === where.sourceExplorationId,
          ) ?? null,
      ),
      findMany: jest.fn(async () => state.eggs.filter((egg) => !egg.completed)),
      create: jest.fn(async ({ data }) => {
        const egg = {
          id: `egg-${++id}`,
          completed: false,
          readyToStart: false,
          claimedDinosaurId: null,
          startedAt: now,
          sourceExplorationId: null,
          ...data,
        };
        state.eggs.push(egg);
        return egg;
      }),
      update: jest.fn(async ({ where, data }) =>
        update(state.eggs.find((egg) => egg.id === where.id)!, data),
      ),
    },
    dinosaur: {
      findFirst: jest.fn(
        async ({ where }) => state.park.dinosaurs.find(({ id }) => id === where.id) ?? null,
      ),
      create: jest.fn(async ({ data }) => {
        const dinosaur = {
          id: `dino-${++id}`,
          createdAt: now,
          level: 1,
          exp: 0,
          nickname: null,
          ...data,
        };
        state.park.dinosaurs.push(dinosaur);
        return dinosaur;
      }),
    },
    dinosaurCollection: {
      upsert: jest.fn(async ({ create }) => {
        if (!state.park.dinosaurCollections.some((entry) => entry.speciesId === create.speciesId))
          state.park.dinosaurCollections.push(create);
        return create;
      }),
    },
    storyFlag: {
      createMany: jest.fn(async ({ data }) => {
        if (state.receipts.has(data.flagId)) return { count: 0 };
        state.receipts.add(data.flagId);
        return { count: 1 };
      }),
    },
    driveRun: {
      findUnique: jest.fn(),
    },
  };
  // Row-lock equivalent for concurrency tests; a rejected callback leaves the chain usable.
  let last = Promise.resolve<unknown>(undefined);
  const prisma = {
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => {
      const task = last.then(() => callback(tx));
      last = task.catch(() => undefined);
      return task;
    }),
  };
  const operations = { settleInTransaction: jest.fn(async () => undefined) };
  return {
    state,
    tx,
    operations,
    service: new FirstExpeditionService(
      prisma as unknown as PrismaService,
      operations as unknown as ParkOperationsService,
    ),
  };
}

function completedMission(f: ReturnType<typeof fixture>) {
  const id = 'old-first-expedition';
  f.state.mission = {
    id,
    userId: 'owner',
    regionId: FIRST_EXPEDITION.regionId,
    missionId: FIRST_EXPEDITION.id,
    status: 'COMPLETED',
    missionStep: 3,
  };
  return id;
}

describe('first expedition and nursery', () => {
  it('quotes and applies Ines hatching from the first egg and keeps the locked timer', async () => {
    const f = fixture();
    Object.assign(f.state.park, { leaderId: 'ines' });
    const stored = await f.service.claim('owner', completedMission(f));
    expect(stored.egg?.remainingSeconds).toBe(54);
    const active = await f.service.startHatching('owner', stored.egg!.id);
    expect(active.egg?.remainingSeconds).toBe(54);
    const egg = f.state.eggs[0];
    expect((egg.completesAt as Date).getTime() - (egg.startedAt as Date).getTime()).toBe(54000);
  });

  it('incubates the 200 distinct survey eggs on their own timers and registers each species', async () => {
    const f = fixture();
    const eggs = new Map(
      FREE_SURVEY_SPOTS.flatMap((spot) =>
        spot.candidates.map((c) => [c.speciesId, c.mission.reward] as const),
      ),
    );
    expect(eggs.size).toBe(200);
    for (const [speciesId, reward] of eggs) {
      const species = getDinosaurById(speciesId)!;
      expect(reward).toMatchObject({
        type: 'egg',
        speciesId,
        hatchSeconds: species.hatchTime / 1000,
      });
      const egg = await f.tx.hatchingQueue.create({
        data: {
          userId: 'owner',
          speciesId,
          eggType: species.rarity,
          sourceDriveId: 'survey-' + speciesId,
          readyToStart: true,
          completesAt: new Date(),
        },
      });
      f.tx.driveRun.findUnique.mockResolvedValueOnce({ reward });
      await f.service.startHatching('owner', egg.id);
      expect(egg.completesAt.getTime() - egg.startedAt.getTime()).toBe(species.hatchTime);
      egg.completesAt = new Date(0);
      const state = await f.service.claimHatching('owner', egg.id);
      expect(state).toMatchObject({ hatchedDinosaur: { speciesId } });
    }
    expect(f.state.park.dinosaurs).toHaveLength(200);
    expect(f.state.park.dinosaurCollections.map((entry) => entry.speciesId)).toEqual([
      ...eggs.keys(),
    ]);
  });

  it.each([
    ['alex', 3600000],
    ['ines', 3240000],
  ] as const)(
    'shares the hatching slot with the %s parent timer and once-only XP',
    async (leaderId, duration) => {
      const f = fixture();
      Object.assign(f.state.park, { leaderId });
      const now = new Date();
      f.state.park.level = 3;
      f.state.eggs.push({
        id: 'trike-egg',
        userId: 'owner',
        eggType: 'uncommon',
        speciesId: 'triceratops',
        sourceDriveId: 'drive-123',
        completesAt: now,
        readyToStart: true,
        completed: false,
      });
      f.tx.driveRun.findUnique.mockResolvedValue({
        reward: { type: 'egg', speciesId: 'triceratops', hatchSeconds: 3600 },
      });
      await f.service.startHatching('owner', 'trike-egg');
      const egg = f.state.eggs[0];
      expect((egg.completesAt as Date).getTime() - (egg.startedAt as Date).getTime()).toBe(
        duration,
      );
      await expect(f.service.claimHatching('owner', 'trike-egg')).rejects.toThrow('아직 알');
      egg.completesAt = new Date(0);
      const reports = await Promise.all([
        f.service.claimHatching('owner', 'trike-egg'),
        f.service.claimHatching('owner', 'trike-egg'),
      ]);
      const hatchedDinosaur = { id: f.state.park.dinosaurs[0].id, speciesId: 'triceratops' };
      expect(reports).toMatchObject([{ hatchedDinosaur }, { hatchedDinosaur }]);
      expect(f.state.park.dinosaurs).toHaveLength(1);
      expect(f.state.park.dinosaurCollections).toEqual([
        expect.objectContaining({ speciesId: 'triceratops' }),
      ]);
      expect(f.state.park.exp).toBe(800);
    },
  );

  it('hides unfinished manual sessions and rejects attempts to collect their rewards', async () => {
    const f = fixture();
    const id = completedMission(f);
    f.state.mission!.status = 'IN_PROGRESS';
    f.state.mission!.missionStep = 1;
    expect(await f.service.getState('owner')).toMatchObject({ stage: 'available', mission: null });
    await expect(f.service.claim('owner', id)).rejects.toThrow('완료 기록');
    expect(f.state.mission!.missionStep).toBe(1);
    expect(f.state.eggs).toHaveLength(0);
  });

  it('stores the designated egg, starts manually and never claims before 60 seconds', async () => {
    const f = fixture();
    const id = completedMission(f);
    await Promise.all([f.service.claim('owner', id), f.service.claim('owner', id)]);
    const state = await f.service.getState('owner');
    expect(state.stage).toBe('egg');
    expect(state.egg).toMatchObject({
      speciesId: 'iguanodon',
      status: 'stored',
      completesAt: null,
    });
    expect(f.state.eggs).toHaveLength(1);
    const egg = f.state.eggs[0];
    await expect(f.service.claimHatching('owner', egg.id as string)).rejects.toThrow('부화를 시작');
    const start = await f.service.startHatching('owner', egg.id as string);
    expect(start.stage).toBe('hatching');
    expect(start.egg?.remainingSeconds).toBe(60);
    await expect(f.service.claimHatching('owner', egg.id as string)).rejects.toThrow('아직 알');
    expect(f.state.park.dinosaurs).toHaveLength(0);
  });

  it('grants one healthy owned dinosaur and one codex record/XP, preserving manual placement', async () => {
    const f = fixture();
    const id = completedMission(f);
    await f.service.claim('owner', id);
    const egg = f.state.eggs[0];
    await f.service.startHatching('owner', egg.id as string);
    egg.completesAt = new Date(0);
    await Promise.all([
      f.service.claimHatching('owner', egg.id as string),
      f.service.claimHatching('owner', egg.id as string),
    ]);
    const state = await f.service.getState('owner');
    expect(state.stage).toBe('placement');
    expect(state.dinosaur).toMatchObject({
      speciesId: 'iguanodon',
      happiness: 100,
      hunger: 0,
      isInPark: false,
    });
    expect(f.state.park.dinosaurs).toHaveLength(1);
    expect(f.state.park.dinosaurCollections).toHaveLength(1);
    expect(f.state.park.level).toBe(3);
    expect(f.state.receipts.size).toBe(1);
    f.state.park.dinosaurs[0].isInPark = true;
    expect((await f.service.getState('owner')).stage).toBe('complete');
    expect(f.state.user.tutorialStep).toBe(10);
  });

  it('recognizes old collection or owned progress without charging or granting a bonus', async () => {
    const f = fixture();
    f.state.park.dinosaurCollections.push({ speciesId: 'iguanodon' });
    expect((await f.service.getState('owner')).stage).toBe('complete');
    expect(f.state.currency.gold).toBe(10000);
    expect(f.state.park.exp).toBe(0);
    expect(f.state.mission).toBeNull();
  });

  it('keeps a stored egg when legacy incubation fills the basic slot; hatchery means total three', async () => {
    const f = fixture();
    const id = completedMission(f);
    await f.service.claim('owner', id);
    f.state.eggs.push({
      id: 'legacy',
      userId: 'owner',
      speciesId: 'parasaurolophus',
      eggType: 'common',
      completed: false,
      readyToStart: false,
      completesAt: new Date(0),
      claimedDinosaurId: null,
    });
    await expect(f.service.startHatching('owner', f.state.eggs[0].id as string)).rejects.toThrow(
      '슬롯이 가득',
    );
    expect(f.state.eggs[0].readyToStart).toBe(true);
    f.state.park.buildings.push({ id: 'hatchery', typeId: 'research-hatchery', status: 'ACTIVE' });
    const state = await f.service.startHatching('owner', f.state.eggs[0].id as string);
    expect(state.hatchingSlots).toEqual({ used: 2, total: 3 });
  });

  it('recovers legacy random eggs with stable natural species, and rejects foreign mutation', async () => {
    const f = fixture();
    f.state.eggs.push({
      id: 'legacy',
      userId: 'owner',
      speciesId: null,
      eggType: 'common',
      completed: false,
      readyToStart: false,
      sourceExplorationId: null,
      completesAt: new Date(0),
      claimedDinosaurId: null,
    });
    await f.service.claimHatching('owner', 'legacy');
    expect(f.state.park.dinosaurs[0].speciesId).toBe('maiasaura');
    const id = f.state.eggs[0].claimedDinosaurId;
    await f.service.claimHatching('owner', 'legacy');
    expect(f.state.park.dinosaurs).toHaveLength(1);
    expect(f.state.eggs[0].claimedDinosaurId).toBe(id);
    expect(f.state.receipts.size).toBe(0);
    await expect(f.service.claimHatching('intruder', 'legacy')).rejects.toThrow('보유한 알');
  });
  it('keeps earned reports private and independent of the tutorial number', async () => {
    const f = fixture();
    f.state.user.tutorialStep = 999;
    expect((await f.service.getState('owner')).stage).toBe('available');
    const id = completedMission(f);
    expect(await f.service.getState('owner')).toMatchObject({ stage: 'reward', mission: { id } });
    await expect(f.service.claim('intruder', id)).rejects.toThrow('첫 탐험');
    expect(f.state.eggs).toHaveLength(0);
  });
});
