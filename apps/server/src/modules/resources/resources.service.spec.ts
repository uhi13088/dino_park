import { projectProduction } from './production-quote';
import { projectPassiveProduction } from './passive-production';
import { ResourcesService, nadiaBatchSeconds } from './resources.service';
import { MaterialQuality, ResearchMaterial, type ResourcesResponse } from '@dino-park/shared';
import {
  FEED_FACTORY_FIRST_HARVEST_FLAG,
  FEED_FACTORY_MAX_LEVEL,
  getEarlyProductionRecipe,
  getFeedFactoryStats,
  FEED_FACTORY_TYPE_ID,
  FUEL_DEPOT_TYPE_ID,
  METAL_WORKSHOP_TYPE_ID,
  RESEARCH_STORAGE_ID,
  getResearchFacilityUpgrade,
  passiveProductionMaterial,
} from '@dino-park/game-data';
import { BuildingService } from '../building/building.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ParkOperationsService } from '../park/park-operations.service';
import { drawKeeperFeed, keeperFactories } from '../park/keeper-feed';
import { setup as operationsFixture } from '../park/park-operations.fixtures';
import { AT, building, world } from '../park/park-admission.fixtures';

interface Where {
  id?: string;
  parkId?: string;
  userId?: string;
  activeSlot?: string;
  claimedAt?: null;
  material?: string;
  quality?: number;
  amount?: { gte: number };
  gold?: { gte: number };
  diamond?: { gte: number };
  parkId_material_quality?: { parkId: string; material: string; quality: number };
}
interface Stock {
  produced?: number;
  id: string;
  parkId: string;
  material: string;
  quality: number;
  amount: number;
}
interface Job {
  id: string;
  parkId: string;
  buildingId: string;
  activeSlot: string | null;
  material: string;
  lots: number;
  quantity: number;
  costGold: number;
  startedAt: Date;
  readyAt: Date;
  claimedAt: Date | null;
}

interface PassiveProduction {
  buildingId: string;
  checkpointAt: Date;
  progress: number;
  remaining?: number;
}
const patch = (target: object, data: Record<string, unknown>) => {
  const row = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && 'increment' in value)
      row[key] = Number(row[key]) + Number(value.increment);
    else if (value && typeof value === 'object' && 'decrement' in value)
      row[key] = Number(row[key]) - Number(value.decrement);
    else row[key] = value;
  }
  return target;
};

function fixture() {
  let state = {
    park: {
      ...world(),
      id: 'park',
      userId: 'user',
      user: {
        greatFigures: [] as {
          figureId: string;
          level: number;
          assignedBuildingId: string | null;
        }[],
      },
      level: 3,
      exp: 0,
      leaderId: null as string | null,
      technologyResearch: [] as { technologyId: string; level: number; completesAt: Date }[],
    },
    currency: {
      gold: 10000,
      diamond: 10,
      explorationEnergy: 30,
      energyLastRechargedAt: new Date(AT),
    },
    inventory: [] as Stock[],
    jobs: [] as Job[],
    passiveProduction: [] as PassiveProduction[],
    transactions: [] as Record<string, unknown>[],
    heroClaimedAt: null as Date | null,
    nextId: 1,
  };
  state.park.buildings.push(building('lumber', 'production-lumberyard', 12, 8));
  const tx = {
    userGreatFigure: { findMany: async () => state.park.user.greatFigures },
    parkGrowthClaim: { findMany: async () => [] },
    parkTechnologyResearch: { findMany: async () => state.park.technologyResearch },
    park: {
      findUnique: jest.fn(async () => state.park),
      findUniqueOrThrow: jest.fn(async () => ({
        ...state.park,
        technologyResearch: state.park.technologyResearch
          .filter((row) => row.completesAt.getTime() <= Date.now())
          .sort((left, right) => right.level - left.level),
        resourceInventory: state.inventory,
        productionJobs: state.jobs.filter((job) => !job.claimedAt),
      })),
    },
    currency: {
      findUniqueOrThrow: jest.fn(async () => state.currency),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) =>
        patch(state.currency, data),
      ),
      updateMany: jest.fn(
        async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
          if (
            state.currency.gold < (where.gold?.gte ?? 0) ||
            state.currency.diamond < (where.diamond?.gte ?? 0)
          )
            return { count: 0 };
          patch(state.currency, data);
          return { count: 1 };
        },
      ),
    },
    resourceInventory: {
      findUnique: jest.fn(
        async ({ where }: { where: Where }) =>
          state.inventory.find(
            (item) =>
              item.parkId === where.parkId_material_quality?.parkId &&
              item.material === where.parkId_material_quality?.material &&
              item.quality === where.parkId_material_quality?.quality,
          ) ?? null,
      ),
      upsert: jest.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: Where;
          create: Omit<Stock, 'id'>;
          update: Record<string, unknown>;
        }) => {
          const current = state.inventory.find(
            (item) =>
              item.parkId === where.parkId_material_quality?.parkId &&
              item.material === where.parkId_material_quality?.material &&
              item.quality === where.parkId_material_quality?.quality,
          );
          if (current) {
            patch(current, update);
            return current;
          }
          const stock = { id: `stock-${state.nextId++}`, ...create };
          state.inventory.push(stock);
          return stock;
        },
      ),
      updateMany: jest.fn(
        async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
          const current = state.inventory.find(
            (item) =>
              item.parkId === where.parkId &&
              item.material === where.material &&
              item.quality === where.quality &&
              item.amount >= (where.amount?.gte ?? 0),
          );
          if (!current) return { count: 0 };
          patch(current, data);
          return { count: 1 };
        },
      ),
    },
    productionJob: {
      findUnique: jest.fn(
        async ({ where }: { where: Where }) =>
          state.jobs.find((job) => job.activeSlot === where.activeSlot) ?? null,
      ),
      findFirst: jest.fn(
        async ({ where }: { where: Where }) =>
          state.jobs.find((job) => job.id === where.id && job.parkId === where.parkId) ?? null,
      ),
      create: jest.fn(async ({ data }: { data: Omit<Job, 'id' | 'startedAt' | 'claimedAt'> }) => {
        if (state.jobs.some((job) => job.activeSlot === data.activeSlot))
          throw new Error('Unique active production slot');
        const job = {
          id: `job-${state.nextId++}`,
          startedAt: new Date(),
          claimedAt: null,
          ...data,
        };
        state.jobs.push(job);
        return job;
      }),
      updateMany: jest.fn(
        async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
          const job = state.jobs.find(
            (item) =>
              item.id === where.id && !item.claimedAt && item.activeSlot === where.activeSlot,
          );
          if (!job) return { count: 0 };
          patch(job, data);
          return { count: 1 };
        },
      ),
    },
    passiveProduction: {
      findUnique: jest.fn(
        async ({ where }: { where: { buildingId: string } }) =>
          state.passiveProduction.find((item) => item.buildingId === where.buildingId) ?? null,
      ),
      upsert: jest.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { buildingId: string };
          create: PassiveProduction;
          update: Partial<Omit<PassiveProduction, 'buildingId'>>;
        }) => {
          const entry = state.passiveProduction.find(
            (item) => item.buildingId === where.buildingId,
          );
          if (entry) return Object.assign(entry, update);
          state.passiveProduction.push(create);
          return create;
        },
      ),
    },
    building: {
      findMany: jest.fn(async () => state.park.buildings),
      create: jest.fn(async ({ data }) => {
        const facility = {
          ...building(`building-${state.nextId++}`, data.typeId, data.positionX, data.positionY),
          ...data,
          createdAt: new Date(),
        };
        state.park.buildings.push(facility);
        return facility;
      }),
      findFirst: jest.fn(
        async ({ where }: { where: Where }) =>
          state.park.buildings.find(
            (item) => item.id === where.id && item.parkId === where.parkId,
          ) ?? null,
      ),
      findUnique: jest.fn(async ({ where }: { where: Where }) => {
        const b = state.park.buildings.find((item) => item.id === where.id);
        return b ? { ...b, park: state.park } : null;
      }),
      update: jest.fn(async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
        const b = state.park.buildings.find((item) => item.id === where.id)!;
        patch(b, data);
        return b;
      }),
    },
    firstSynthesisJob: {
      findUnique: jest.fn(async () => ({ claimedAt: state.heroClaimedAt })),
    },
    storyFlag: { createMany: jest.fn() },
    transaction: {
      findUnique: jest.fn(
        async ({ where }: { where: Where }) =>
          state.transactions.find((transaction) => transaction.id === where.id) ?? null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.transactions.push(data);
        return data;
      }),
    },
  };
  let queue: Promise<unknown> = Promise.resolve();
  const prisma = {
    $transaction: jest.fn((callback: (context: typeof tx) => Promise<unknown>) => {
      const run = queue.then(async () => {
        const before = structuredClone(state);
        try {
          return await callback(tx);
        } catch (error) {
          state = before;
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    }),
  };
  const prismaService = prisma as unknown as PrismaService;
  const operations = new ParkOperationsService(prismaService);
  jest.spyOn(operations, 'settleInTransaction').mockImplementation(async () => {
    for (const facility of state.park.buildings) {
      if (facility.completesAt && facility.completesAt.getTime() <= Date.now()) {
        if (
          passiveProductionMaterial(facility.typeId) &&
          !state.passiveProduction.some(({ buildingId }) => buildingId === facility.id)
        ) {
          state.passiveProduction.push({
            buildingId: facility.id,
            checkpointAt: facility.completesAt,
            progress: 0,
          });
        }
        facility.status = 'ACTIVE';
        facility.completesAt = null;
      }
    }
    return {
      visitors: 0,
      gross: 0,
      rideGold: 0,
      resortGold: 0,
      maintenance: 0,
      offlineHours: 0,
      settledAt: new Date(),
      recoveryOpening: null,
    };
  });
  const service = new ResourcesService(prismaService, operations);
  const buildings = new BuildingService(prismaService, operations, service);
  const stock = (material: string, amount: number, quality = 0) =>
    state.inventory.push({
      id: `stock-${state.nextId++}`,
      parkId: 'park',
      material,
      quality,
      amount,
    });
  return { service, buildings, tx, state: () => state, stock };
}

const MINUTE = 60_000;
const STEELWORKS_ID = 'steelworks';

describe('feed factory auto-production', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: AT });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const mills = (state: ResourcesResponse) =>
    state.facilities.filter(({ typeId }) => typeId === FEED_FACTORY_TYPE_ID);

  it('increases throughput and storage at every factory level independently of processing research', () => {
    const recipe = getEarlyProductionRecipe(FEED_FACTORY_TYPE_ID)!;
    const plant = building('mill', FEED_FACTORY_TYPE_ID, 14, 3);
    const research = ['ops-batch', 'ops-processing'].map((technologyId) => ({
      technologyId,
      level: 3,
      completesAt: new Date(AT),
    }));
    const output = (elapsed: number) =>
      projectProduction(
        recipe,
        { checkpointAt: new Date(AT), progress: 0 },
        new Date(AT + elapsed),
        research,
        { leaderId: 'nadia', level: 50 },
        plant,
      );
    let previous = Infinity;
    for (let level = 1; level <= FEED_FACTORY_MAX_LEVEL; level++) {
      plant.level = level;
      const interval = getFeedFactoryStats(level).batchSeconds * 1000;
      expect(interval).toBeLessThan(previous);
      previous = interval;
      expect(output(interval - 1).storedLots).toBe(0);
      expect(output(interval).storedLots).toBe(1);
      expect(output(7 * 24 * 60 * MINUTE)).toMatchObject({
        capacityLots: level + 3,
        storedLots: level + 3,
        progress: 0,
        nextReadyAt: null,
      });
    }
  });

  it('quotes the same factory cost and duration as construction with Mira, research and engineering support', async () => {
    const f = fixture();
    const { park } = f.state();
    park.level = 10;
    park.leaderId = 'mira';
    for (const technologyId of ['ops-building-budget', 'ops-construction']) {
      park.technologyResearch.push({ technologyId, level: 2, completesAt: new Date(AT) });
    }
    const [before] = mills(await f.service.getResources('user'));
    park.user.greatFigures.push({ figureId: 'gf-011', level: 10, assignedBuildingId: null });
    const [quote] = mills(await f.service.getResources('user'));
    expect(quote.constructionSeconds).toBeLessThan(before.constructionSeconds);
    expect(quote.cost).toBeLessThan(4000);
    const plant = await f.buildings.construct('user', FEED_FACTORY_TYPE_ID, 14, 3);
    expect(plant.completesAt!.getTime() - AT).toBe(quote.constructionSeconds * 1000);
    expect(f.state().currency.gold).toBe(10000 - quote.cost);
  });

  it('lists completed mills in build order and offers one extra plot at levels 20 and 35', async () => {
    const f = fixture();
    const { park } = f.state();
    const list = async (level: number) => {
      park.level = level;
      return mills(await f.service.getResources('user')).map((m) => [
        m.building?.id,
        m.unlockLevel,
      ]);
    };
    expect(await list(5)).toEqual([[undefined, 5]]);
    const first = building('z', FEED_FACTORY_TYPE_ID, 7, 4);
    first.createdAt = new Date(AT - 1000);
    park.buildings.push(first);
    expect(await list(19)).toEqual([['z', 5]]);
    expect(await list(20)).toEqual([
      ['z', 5],
      [undefined, 20],
    ]);
    park.buildings.unshift(building('a', FEED_FACTORY_TYPE_ID, 11, 4));
    expect(await list(34)).toEqual([
      ['z', 5],
      ['a', 20],
    ]);
    expect(await list(35)).toEqual([
      ['z', 5],
      ['a', 20],
      [undefined, 35],
    ]);
    park.buildings.push(building('b', FEED_FACTORY_TYPE_ID, 15, 4));
    expect(await list(50)).toEqual([
      ['z', 5],
      ['a', 20],
      ['b', 35],
    ]);
  });

  // Exercise the production settlement loop itself, sharing exactly the same mill
  // and receipt rows used by the building and manual harvest services.
  async function settleMill(f: ReturnType<typeof fixture>, at: number) {
    const s = operationsFixture();
    s.park.isOpen = false;
    s.park.level = f.state().park.level;
    s.park.buildings = f.state().park.buildings;
    Object.assign(s.tx, {
      passiveProduction: f.tx.passiveProduction,
      productionJob: f.tx.productionJob,
    });
    await s.settle((at - AT) / 1000);
    expect(s.park.buildings.find((b) => b.id === 'mill')?.status).toBe('ACTIVE');
  }

  async function startUpgrade(at: number) {
    const f = fixture();
    const { park } = f.state();
    park.level = 10;
    park.buildings.push(building('mill', FEED_FACTORY_TYPE_ID, 14, 3));
    f.stock('wood', 10);
    f.stock('stone', 10);
    await f.service.getResources('user');
    jest.setSystemTime(at);
    expect(await f.buildings.upgrade('mill', 'user', 2)).toMatchObject({
      upgradeTime: 90,
      goldSpent: 1500,
      completesAt: new Date(at + 90_000),
    });
    return f;
  }

  it('settles the original mill rate up to the instant completion and never charges for a duplicate', async () => {
    const f = await startUpgrade(AT + 89.5 * MINUTE);
    const instant = AT + 90 * MINUTE;
    jest.setSystemTime(instant);
    await f.buildings.instantComplete('mill', 'user');
    await f.buildings.instantComplete('mill', 'user');
    expect(f.state().currency.diamond).toBe(0);
    expect(f.state().passiveProduction[0]).toMatchObject({
      checkpointAt: new Date(instant),
      remaining: 1,
      progress: 0.5,
    });
    const next = instant + 27.5 * MINUTE;
    expect(mills(await f.service.getResources('user'))[0].passive?.nextReadyAt).toBe(
      new Date(next).toISOString(),
    );
    jest.setSystemTime(next);
    expect(mills(await f.service.getResources('user'))[0].passive?.stored).toBe(2);
  });

  it('keeps completed stock and converts partial progress at the upgrade boundary without retroactive output', async () => {
    const f = await startUpgrade(AT + 88.5 * MINUTE);
    const { park } = f.state();
    const next = AT + 117.5 * MINUTE;
    const [before] = mills(await f.service.getResources('user'));
    expect(before).toMatchObject({
      building: { level: 1, status: 'UPGRADING' },
      recipe: { batchSeconds: 3600, maxLots: 4 },
      passive: { stored: 1, capacity: 4, nextReadyAt: new Date(next).toISOString() },
    });
    expect((await keeperFactories(f.tx as never, park)).ready(Date.now())).toBe(1);
    jest.setSystemTime(next - 1);
    await settleMill(f, next - 1);
    expect(mills(await f.service.getResources('user'))[0]).toMatchObject({
      building: { level: 2, status: 'ACTIVE' },
      recipe: { batchSeconds: 3300, maxLots: 5 },
      passive: { stored: 1, capacity: 5 },
    });
    expect(f.state().passiveProduction[0]).toMatchObject({ remaining: 1, progress: 0.5 });
    jest.setSystemTime(next);
    const stale = await f.service.claimProduction('user', before.job!.id);
    expect(stale.harvestedQuantity).toBe(0);
    const fresh = await f.service.claimProduction('user', mills(stale)[0].job!.id);
    expect(fresh.harvestedQuantity).toBe(2);
  });

  it('does not rewind an offline keeper round after completion or bank pre-upgrade overflow', async () => {
    const f = fixture();
    const { park } = f.state();
    park.level = 20;
    const plant = building('mill', FEED_FACTORY_TYPE_ID, 14, 3);
    plant.status = 'UPGRADING';
    plant.level = 2;
    plant.completesAt = new Date(AT + 600 * MINUTE);
    park.buildings.push(plant);
    await f.service.getResources('user');
    const next = AT + 655 * MINUTE;
    const preview = await keeperFactories(f.tx as never, park);
    expect(preview.ready(next - 1)).toBe(4);
    expect(preview.ready(next)).toBe(5);
    jest.setSystemTime(next);
    expect(await drawKeeperFeed(f.tx as never, park, next, 3)).toMatchObject({ feedSpent: 3 });
    await settleMill(f, next);
    expect(mills(await f.service.getResources('user'))[0].passive?.stored).toBe(2);
    expect(f.state().passiveProduction[0].checkpointAt.getTime()).toBe(next);
  });

  it('shares the keeper projection across independent mills and respects remaining warehouse space', async () => {
    const f = fixture();
    const { park } = f.state();
    park.level = 35;
    const second = building('second', FEED_FACTORY_TYPE_ID, 14, 3);
    second.level = 2;
    park.buildings.push(second, building('first', FEED_FACTORY_TYPE_ID, 7, 4));
    await f.service.getResources('user');
    const at = AT + 330 * MINUTE;
    jest.setSystemTime(at);
    const preview = await keeperFactories(f.tx as never, park);
    expect(preview.ready(at)).toBe(9);
    const planned = preview.take(at, 6);
    expect(planned.map((p) => p.quantity)).toEqual([4, 2]);
    expect(preview.ready(at)).toBe(3);
    const draw = await drawKeeperFeed(f.tx as never, park, at, 6);
    expect(draw.harvested).toEqual(planned);
    expect(f.state().inventory[0]).toMatchObject({ amount: 0, produced: 6 });
    f.state().inventory[0].amount = 98;
    jest.setSystemTime(at + 240 * MINUTE);
    const [a, b] = mills(await f.service.getResources('user'));
    const ids = [a.job!.id, b.job!.id, a.job!.id];
    expect(await f.service.harvestSelected(f.tx as never, 'user', ids, true)).toEqual([
      { material: 'feed', quantity: 2 },
    ]);
    const state = await f.service.getResources('user');
    expect(state.feed?.amount).toBe(100);
    expect(mills(state).map((m) => m.passive?.stored)).toEqual([2, 5, 0]);
  });

  it('reserves only the missing meals and rejects a stale manual harvest without losing fractional output', async () => {
    const f = fixture();
    const { park } = f.state();
    park.level = 10;
    park.buildings.push(building('mill', FEED_FACTORY_TYPE_ID, 14, 3));
    f.state().passiveProduction.push({
      buildingId: 'mill',
      checkpointAt: new Date(AT),
      progress: 0,
    });
    const at = AT + 165 * MINUTE;
    jest.setSystemTime(at);
    const mill = (state: ResourcesResponse) =>
      state.facilities.find(({ typeId }) => typeId === FEED_FACTORY_TYPE_ID)!;
    const old = mill(await f.service.getResources('user')).job!;
    expect(old.quantity).toBe(2);
    f.stock('feed', 1);
    f.state().inventory[0].produced = 1;
    const draw = await drawKeeperFeed(f.tx as never, park, at, 2);
    expect(draw).toMatchObject({ feedSpent: 2, factoryFeedSpent: 1 });
    expect(f.state().inventory[0]).toMatchObject({ amount: 0, produced: 2 });
    expect(f.state().passiveProduction[0]).toMatchObject({ remaining: 1, progress: 0.75 });
    expect(f.tx.storyFlag.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user', flagId: FEED_FACTORY_FIRST_HARVEST_FLAG, value: true }],
      skipDuplicates: true,
    });
    const stale = await f.service.claimProduction('user', old.id);
    expect(stale.harvestedQuantity).toBe(0);
    expect(mill(stale).passive).toMatchObject({
      stored: 1,
      nextReadyAt: new Date(at + 15 * MINUTE).toISOString(),
    });
    const fresh = await f.service.claimProduction('user', mill(stale).job!.id);
    expect(fresh).toMatchObject({ harvestedQuantity: 1, feed: { amount: 1 } });
    jest.setSystemTime(at + 15 * MINUTE);
    expect(mill(await f.service.getResources('user')).passive?.stored).toBe(1);
    await drawKeeperFeed(f.tx as never, park, Date.now(), 1);
    expect(f.state().inventory[0].amount).toBe(0);
    expect(mill(await f.service.getResources('user')).passive?.stored).toBe(1);
  });

  it('does not borrow from the next round, rewind the factory or bank time past its storage limit', async () => {
    const f = fixture();
    const { park } = f.state();
    park.level = 10;
    park.buildings.push(building('mill', FEED_FACTORY_TYPE_ID, 14, 3));
    f.state().passiveProduction.push({
      buildingId: 'mill',
      checkpointAt: new Date(AT),
      progress: 0,
    });
    const at = AT + 350 * MINUTE;
    const draw = (time: number, quantity: number) =>
      drawKeeperFeed(f.tx as never, park, time, quantity);
    expect(await draw(at, 3)).toMatchObject({ factoryFeedSpent: 3 });
    expect(await draw(at - 1, 1)).toMatchObject({ factoryFeedSpent: 0 });
    expect(await draw(at, 3)).toMatchObject({ factoryFeedSpent: 1 });
    expect(await draw(at + 60 * MINUTE - 1, 1)).toMatchObject({ factoryFeedSpent: 0 });
    expect(await draw(at + 60 * MINUTE, 1)).toMatchObject({ factoryFeedSpent: 1 });
    expect(f.state().inventory[0]).toMatchObject({ amount: 0, produced: 5 });
  });

  it('builds at the trial price, caps free output at four and only counts a successful harvest', async () => {
    const f = fixture();
    f.state().park.level = 5;
    const factory = await f.buildings.construct('user', FEED_FACTORY_TYPE_ID, 14, 3);
    expect(f.state().currency.gold).toBe(6000);
    const readyAt = factory.completesAt!.getTime() + 60 * MINUTE;
    const getFactory = (state: ResourcesResponse) =>
      state.facilities.find(({ typeId }) => typeId === FEED_FACTORY_TYPE_ID)!;

    jest.setSystemTime(readyAt - 1);
    expect(getFactory(await f.service.getResources('user'))).toMatchObject({
      passive: { stored: 0, capacity: 4, nextReadyAt: new Date(readyAt).toISOString() },
      job: null,
    });
    await expect(f.service.startProduction('user', factory.id, 1)).rejects.toThrow('자동으로');

    jest.setSystemTime(readyAt + 180 * MINUTE);
    const state = await f.service.getResources('user');
    expect(getFactory(state).passive).toMatchObject({ stored: 4, nextReadyAt: null });
    expect(state.feed?.amount).toBe(0);
    expect(f.tx.storyFlag.createMany).not.toHaveBeenCalled();
    const { id } = getFactory(state).job!;
    const result = await f.service.claimProduction('user', id);
    expect(result).toMatchObject({ harvestedQuantity: 4, feed: { amount: 4 } });
    expect(f.state().currency.gold).toBe(6000);
    expect(f.state().inventory[0]).toMatchObject({ material: 'feed', quality: 0, amount: 4 });
    expect(f.tx.storyFlag.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user', flagId: FEED_FACTORY_FIRST_HARVEST_FLAG, value: true }],
      skipDuplicates: true,
    });
    expect(await f.service.claimProduction('user', id)).toMatchObject({ harvestedQuantity: 0 });
    expect(f.tx.storyFlag.createMany).toHaveBeenCalledTimes(1);
  });
});

function getSteelworks(state: ResourcesResponse) {
  return state.facilities.find(({ typeId }) => typeId === METAL_WORKSHOP_TYPE_ID)!;
}

function steelworksFixture() {
  const f = fixture();
  f.state().park.level = 5;
  f.state().heroClaimedAt = new Date(AT);
  f.state().currency.gold = 0;
  f.state().park.buildings.push(building(STEELWORKS_ID, METAL_WORKSHOP_TYPE_ID, 14, 3));
  f.state().passiveProduction.push({
    buildingId: STEELWORKS_ID,
    checkpointAt: new Date(AT),
    progress: 0,
  });
  return f;
}

describe('ordinary resources and production transactions', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(AT);
  });
  afterEach(() => jest.useRealTimers());

  it('purchases exact units into the single ordinary stock without quality or extra energy costs', async () => {
    const f = fixture();
    const result = await f.service.purchase('user', 'wood', 20);
    expect(result.gold).toBe(9600);
    expect(result.inventory.find((item) => item.material === 'wood')?.amount).toBe(20);
    expect(f.state().inventory).toHaveLength(1);
    expect(f.state().inventory[0].quality).toBe(0);
    expect(f.state().transactions).toHaveLength(1);
  });

  it('converts three same-quality materials into one and consumes each quality request once', async () => {
    const f = fixture();
    f.state().heroClaimedAt = new Date(AT);
    f.stock(ResearchMaterial.DNA, 9, MaterialQuality.LOW);
    f.stock(ResearchMaterial.CATALYST, 5, MaterialQuality.LOW);
    const middle = {
      material: ResearchMaterial.DNA,
      fromQuality: MaterialQuality.LOW as const,
      quantity: 3,
      requestId: 'research-middle',
    };
    await Promise.all([
      f.service.upgradeQuality('user', middle),
      f.service.upgradeQuality('user', middle),
    ]);
    const result = await f.service.upgradeQuality('user', {
      ...middle,
      fromQuality: MaterialQuality.MIDDLE,
      quantity: 1,
      requestId: 'research-high',
    });
    expect(result.gold).toBe(9700);
    expect(result.researchMaterials?.filter((item) => item.amount > 0)).toEqual([
      { material: ResearchMaterial.CATALYST, quality: MaterialQuality.LOW, amount: 5 },
      { material: ResearchMaterial.DNA, quality: MaterialQuality.HIGH, amount: 1 },
    ]);
    expect(f.state().transactions).toHaveLength(2);
  });

  it('keeps quality stock intact when a player cannot afford the conversion', async () => {
    const f = fixture();
    f.state().heroClaimedAt = new Date(AT);
    f.state().currency.gold = 49;
    f.stock(ResearchMaterial.DNA, 3, MaterialQuality.LOW);
    await expect(
      f.service.upgradeQuality('user', {
        material: ResearchMaterial.DNA,
        fromQuality: MaterialQuality.LOW,
        quantity: 1,
        requestId: 'unaffordable-quality',
      }),
    ).rejects.toThrow('골드가 부족');
    expect(f.state().inventory).toMatchObject([{ quality: MaterialQuality.LOW, amount: 3 }]);
    expect(f.state().transactions).toEqual([]);
  });
  it('starts one selected three-lot job once and serializes two starts at one facility', async () => {
    const f = fixture();
    const started = await Promise.allSettled([
      f.service.startProduction('user', 'lumber', 3),
      f.service.startProduction('user', 'lumber', 1),
    ]);
    expect(started.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    expect(f.state().currency.gold).toBe(9400);
    expect(f.state().jobs).toHaveLength(1);
    expect(f.state().jobs[0]).toMatchObject({
      quantity: 60,
      costGold: 600,
      lots: 3,
      activeSlot: 'lumber',
    });
    expect(f.state().jobs[0].readyAt.getTime()).toBe(AT + 900000);
  });
  it('rejects early claims, then claims once despite concurrent requests and retries an old receipt safely', async () => {
    const f = fixture();
    await f.service.startProduction('user', 'lumber', 1);
    const id = f.state().jobs[0].id;
    await expect(f.service.claimProduction('user', id)).rejects.toThrow('아직 생산 중');
    jest.setSystemTime(AT + 300000);
    await Promise.all([
      f.service.claimProduction('user', id),
      f.service.claimProduction('user', id),
    ]);
    expect(f.state().inventory[0].amount).toBe(20);
    expect(f.state().currency.gold).toBe(9800);
    await f.service.startProduction('user', 'lumber', 1);
    await f.service.claimProduction('user', id);
    expect(f.state().inventory[0].amount).toBe(20);
    expect(f.state().jobs.filter((job) => !job.claimedAt)).toHaveLength(1);
  });
  it('harvests available room and preserves the rest of an order', async () => {
    const f = fixture();
    await f.service.startProduction('user', 'lumber', 3);
    const id = f.state().jobs[0].id;
    f.stock('wood', 50);
    jest.setSystemTime(AT + 900000);
    await expect(f.service.claimProduction('user', id)).resolves.toMatchObject({
      harvestedQuantity: 50,
    });
    await expect(f.service.claimProduction('user', id)).rejects.toThrow('재고 공간');
    expect(f.state().jobs[0].claimedAt).toBeNull();
    expect(f.state().jobs[0].quantity).toBe(10);
    expect(f.state().currency.gold).toBe(9400);
    f.state().inventory[0].amount = 30;
    const received = await f.service.claimProduction('user', id);
    expect(received.inventory[0].amount).toBe(40);
    expect(f.state().currency.gold).toBe(9400);
  });
  it('builds the depot at Lv.2, queues fuel on a full tank and preserves the full batch until room is available', async () => {
    const f = fixture();
    f.state().park.level = 2;
    const depot = await f.buildings.construct('user', FUEL_DEPOT_TYPE_ID, 14, 3);
    expect(depot.completesAt?.getTime()).toBe(AT + 60_000);
    expect(f.state().currency.gold).toBe(9000);
    await expect(f.service.startProduction('user', depot.id, 1)).rejects.toThrow('완공된');

    jest.setSystemTime(AT + 60_000);
    await f.service.startProduction('user', depot.id, 2);
    const { id } = f.state().jobs[0];
    expect(f.state().jobs[0]).toMatchObject({ material: 'fuel', quantity: 10, costGold: 600 });
    expect(f.state().jobs[0].readyAt.getTime()).toBe(AT + 1_260_000);
    await expect(f.service.claimProduction('user', id)).rejects.toThrow('아직 생산 중');

    jest.setSystemTime(AT + 1_260_000);
    const ready = await f.service.getResources('user');
    expect(ready.fuel).toEqual({ amount: 30, capacity: 30, nextRechargeAt: null });
    expect(ready.facilities.find(({ typeId }) => typeId === FUEL_DEPOT_TYPE_ID)?.job).toMatchObject(
      { ready: true, claimBlocked: true, quantity: 10 },
    );
    await expect(f.service.claimProduction('user', id)).rejects.toThrow('보급소에 보관');
    expect(f.state().jobs[0].claimedAt).toBeNull();

    f.state().currency.explorationEnergy = 20;
    f.state().currency.energyLastRechargedAt = new Date();
    const [first, retry] = await Promise.all([
      f.service.claimProduction('user', id),
      f.service.claimProduction('user', id),
    ]);
    expect(first.fuel.amount).toBe(30);
    expect(retry.fuel.amount).toBe(30);
    expect(f.state().currency.gold).toBe(8400);
    expect(
      f.state().transactions.filter(({ currencyType }) => currencyType === 'fuel'),
    ).toHaveLength(1);
    expect(f.state().inventory).toEqual([]);
    expect(first.inventory.map(({ material }) => material)).not.toContain('fuel');
  });

  it('buys only fuel that fits after natural recovery with exactly one debit on request replay', async () => {
    const f = fixture();
    f.state().currency.explorationEnergy = 25;
    jest.setSystemTime(AT + 900_000);
    expect((await f.service.getResources('user')).fuel).toEqual({
      amount: 26,
      capacity: 30,
      nextRechargeAt: new Date(AT + 1_200_000).toISOString(),
    });
    await expect(f.service.purchase('user', 'fuel', 5, 'too-much')).rejects.toThrow('남은 공간');
    const [first, retry] = await Promise.all([
      f.service.purchase('user', 'fuel', 4, 'fuel-receipt'),
      f.service.purchase('user', 'fuel', 4, 'fuel-receipt'),
    ]);
    expect(first.fuel.amount).toBe(30);
    expect(retry.fuel.amount).toBe(30);
    expect(f.state().currency.gold).toBe(9600);
    expect(f.state().transactions).toEqual([expect.objectContaining({ amount: -400 })]);
    expect(f.state().inventory).toEqual([]);
  });

  it('preserves existing fuel above the cap and prevents a new gold top-up', async () => {
    const f = fixture();
    f.state().currency.explorationEnergy = 39;
    expect((await f.service.getResources('user')).fuel).toEqual({
      amount: 39,
      capacity: 30,
      nextRechargeAt: null,
    });
    await expect(f.service.purchase('user', 'fuel', 1)).rejects.toThrow('남은 공간');
    expect(f.state().currency).toMatchObject({ gold: 10000, explorationEnergy: 39 });
  });

  it('rejects foreign facilities/jobs, unsupported resources, fractional inputs and overflowing purchases without spending', async () => {
    const f = fixture();
    await expect(f.service.startProduction('user', 'someone-elses-factory', 1)).rejects.toThrow(
      '내 생산 시설',
    );
    await expect(f.service.claimProduction('user', 'foreign-job')).rejects.toThrow('내 생산 작업');
    await expect(f.service.purchase('user', 'metal', 1)).rejects.toThrow();
    await expect(f.service.purchase('user', 'wood', 1.5)).rejects.toThrow();
    await expect(f.service.startProduction('user', 'lumber', 4)).rejects.toThrow();
    f.stock('stone', 95);
    await expect(f.service.purchase('user', 'stone', 10)).rejects.toThrow('보관 한도');
    expect(f.state().currency.gold).toBe(10000);
    expect(f.state().transactions).toHaveLength(0);
  });
  it('consumes the exact platform materials and gold once, with a real upgrade timer', async () => {
    const f = fixture();
    f.state().park.buildings.push(building('platform', 'visitor-viewing-platform', 12, 10));
    f.stock('wood', 20);
    f.stock('stone', 10);
    const results = await Promise.allSettled([
      f.buildings.upgrade('platform', 'user'),
      f.buildings.upgrade('platform', 'user'),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(f.state().currency.gold).toBe(7000);
    expect(f.state().inventory.map((item) => item.amount)).toEqual([0, 0]);
    expect(f.state().park.buildings.find((item) => item.id === 'platform')).toMatchObject({
      level: 2,
      status: 'UPGRADING',
    });
    expect(
      f
        .state()
        .park.buildings.find((item) => item.id === 'platform')
        ?.completesAt?.getTime(),
    ).toBe(AT + 120000);
  });
  it('rolls back an earlier material debit if the other material or gold is insufficient', async () => {
    const f = fixture();
    f.state().park.buildings.push(building('platform', 'visitor-viewing-platform', 12, 10));
    f.stock('wood', 20);
    f.stock('stone', 9);
    await expect(f.buildings.upgrade('platform', 'user')).rejects.toThrow('석재');
    expect(f.state().inventory.map((item) => item.amount)).toEqual([20, 9]);
    expect(f.state().currency.gold).toBe(10000);
    f.state().inventory[1].amount = 10;
    f.state().currency.gold = 2999;
    await expect(f.buildings.upgrade('platform', 'user')).rejects.toThrow('골드');
    expect(f.state().inventory.map((item) => item.amount)).toEqual([20, 10]);
    expect(f.state().currency.gold).toBe(2999);
  });
  it('opens ordinary metal after the first hero claim and records a retried purchase once', async () => {
    const f = fixture();
    const requestId = 'ac4d7964-60c0-4f3c-a822-c60fbab63b38';
    expect(
      (await f.service.getResources('user')).inventory.map(({ material }) => material),
    ).toEqual(['wood', 'stone']);
    await expect(f.service.purchase('user', 'metal', 10, requestId)).rejects.toThrow('수령하면');
    f.state().heroClaimedAt = new Date(AT);
    const [purchased, repeated] = await Promise.all([
      f.service.purchase('user', 'metal', 10, requestId),
      f.service.purchase('user', 'metal', 10, requestId),
    ]);
    expect(purchased).toEqual(repeated);
    expect(purchased.inventory.find(({ material }) => material === 'metal')).toEqual({
      material: 'metal',
      name: '금속',
      amount: 10,
      buyPrice: 80,
    });
    expect(f.state().inventory).toMatchObject([{ material: 'metal', amount: 10, quality: 0 }]);
    await expect(f.service.purchase('user', 'metal', 11, requestId)).rejects.toThrow('다시 확인');
    expect(f.state().transactions).toHaveLength(1);
    expect(f.state().currency.gold).toBe(9200);
  });

  describe('passive steelworks', () => {
    it('begins producing at construction completion and only offers completed cycles, without fees', async () => {
      const f = fixture();
      f.state().park.level = 5;
      f.stock('wood', 20);
      f.stock('stone', 20);
      expect(getSteelworks(await f.service.getResources('user'))).toMatchObject({
        cost: 4000,
        constructionMaterials: { wood: 20, stone: 20 },
        unavailableReason: expect.stringContaining('스테고케라톱스'),
      });
      await expect(f.buildings.construct('user', METAL_WORKSHOP_TYPE_ID, 14, 3)).rejects.toThrow(
        '스테고케라톱스',
      );
      f.state().heroClaimedAt = new Date(AT);
      const steelworks = await f.buildings.construct('user', METAL_WORKSHOP_TYPE_ID, 14, 3);
      const completedAt = AT + 3 * MINUTE;
      expect(steelworks.completesAt?.getTime()).toBe(completedAt);
      expect(f.state().inventory.map(({ amount }) => amount)).toEqual([0, 0]);
      expect(f.state().currency.gold).toBe(6000);
      f.state().currency.gold = 0;
      const before = f.state().transactions.length;

      jest.setSystemTime(completedAt + 10 * MINUTE - 1);
      expect(getSteelworks(await f.service.getResources('user'))).toMatchObject({
        passive: {
          stored: 0,
          capacity: 30,
          nextReadyAt: new Date(completedAt + 10 * MINUTE).toISOString(),
        },
        job: null,
      });

      jest.setSystemTime(completedAt + 10 * MINUTE);
      const ready = await f.service.getResources('user');
      expect(getSteelworks(ready)).toMatchObject({
        passive: {
          stored: 10,
          capacity: 30,
          nextReadyAt: new Date(completedAt + 20 * MINUTE).toISOString(),
        },
        job: {
          id: expect.stringContaining(steelworks.id),
          quantity: 10,
          ready: true,
          claimBlocked: false,
        },
      });
      expect(ready.inventory.find(({ material }) => material === 'metal')?.amount).toBe(0);
      expect(f.state().currency.gold).toBe(0);
      expect(f.state().transactions).toHaveLength(before);
    });

    it('holds only 30 metal for days and resumes from a full-bin harvest without storing elapsed overflow', async () => {
      const f = steelworksFixture();
      jest.setSystemTime(AT + 20 * MINUTE);
      expect(getSteelworks(await f.service.getResources('user'))).toMatchObject({
        passive: {
          stored: 20,
          capacity: 30,
          nextReadyAt: new Date(AT + 30 * MINUTE).toISOString(),
        },
      });
      jest.setSystemTime(AT + 30 * MINUTE);
      expect(getSteelworks(await f.service.getResources('user')).passive).toEqual({
        stored: 30,
        capacity: 30,
        nextReadyAt: null,
      });

      const harvestedAt = AT + 3 * 24 * 60 * MINUTE;
      jest.setSystemTime(harvestedAt);
      const full = getSteelworks(await f.service.getResources('user')).job!;
      expect(full.quantity).toBe(30);
      const claims = await Promise.all([
        f.service.claimProduction('user', full.id),
        f.service.claimProduction('user', full.id),
      ]);
      expect(claims.map(({ harvestedQuantity }) => harvestedQuantity)).toEqual([30, 0]);
      for (const state of claims) {
        expect(state.inventory.find(({ material }) => material === 'metal')?.amount).toBe(30);
        expect(getSteelworks(state)).toMatchObject({
          passive: { stored: 0, nextReadyAt: new Date(harvestedAt + 10 * MINUTE).toISOString() },
          job: null,
        });
      }
      expect(f.state().transactions).toMatchObject([
        { type: 'EARN', currencyType: 'metal', amount: 30, balanceAfter: 30 },
      ]);

      jest.setSystemTime(harvestedAt + 10 * MINUTE - 1);
      expect(getSteelworks(await f.service.getResources('user')).job).toBeNull();
      jest.setSystemTime(harvestedAt + 10 * MINUTE);
      const replay = await f.service.claimProduction('user', full.id);
      expect(replay.harvestedQuantity).toBe(0);
      expect(getSteelworks(replay).job?.id).not.toBe(full.id);
      expect(getSteelworks(replay).job?.quantity).toBe(10);
      expect(f.state().currency.gold).toBe(0);
    });

    it('keeps elapsed progress toward the next cycle when harvesting below the facility limit', async () => {
      const f = steelworksFixture();
      jest.setSystemTime(AT + 17 * MINUTE);
      const { id } = getSteelworks(await f.service.getResources('user')).job!;
      const harvested = await f.service.claimProduction('user', id);
      expect(harvested.inventory.find(({ material }) => material === 'metal')?.amount).toBe(10);
      expect(getSteelworks(harvested)).toMatchObject({
        passive: { stored: 0, nextReadyAt: new Date(AT + 20 * MINUTE).toISOString() },
        job: null,
      });

      jest.setSystemTime(AT + 20 * MINUTE - 1);
      expect(getSteelworks(await f.service.getResources('user')).job).toBeNull();
      jest.setSystemTime(AT + 20 * MINUTE);
      expect(getSteelworks(await f.service.getResources('user')).job?.quantity).toBe(10);
    });

    it('applies completed production research from its exact time without replaying time spent at capacity', async () => {
      const f = steelworksFixture();
      f.state().park.technologyResearch.push(
        { technologyId: 'ops-processing', level: 1, completesAt: new Date(AT + 5 * MINUTE) },
        { technologyId: 'ops-batch', level: 1, completesAt: new Date(AT + 40 * MINUTE) },
      );
      const firstBatchAt = AT + 9 * MINUTE + 48_000;
      jest.setSystemTime(firstBatchAt - 1);
      expect(getSteelworks(await f.service.getResources('user')).passive).toMatchObject({
        stored: 0,
        nextReadyAt: new Date(firstBatchAt).toISOString(),
      });
      jest.setSystemTime(firstBatchAt);
      expect(getSteelworks(await f.service.getResources('user')).job?.quantity).toBe(10);

      const fourthBatchAt = AT + 49 * MINUTE + 36_000;
      jest.setSystemTime(fourthBatchAt - 1);
      expect(getSteelworks(await f.service.getResources('user')).passive).toMatchObject({
        stored: 30,
        capacity: 40,
        nextReadyAt: new Date(fourthBatchAt).toISOString(),
      });
      jest.setSystemTime(fourthBatchAt);
      expect(getSteelworks(await f.service.getResources('user')).passive).toMatchObject({
        stored: 40,
        capacity: 40,
        nextReadyAt: null,
      });
    });

    it('keeps only the uncollected steel at the steelworks and rejects a stale marker', async () => {
      const f = steelworksFixture();
      f.stock('metal', 75);
      jest.setSystemTime(AT + 30 * MINUTE);
      const full = getSteelworks(await f.service.getResources('user')).job!;
      expect(full).toMatchObject({
        quantity: 30,
        claimBlocked: false,
      });
      const partial = await f.service.claimProduction('user', full.id);
      expect(partial.harvestedQuantity).toBe(25);
      expect(getSteelworks(partial).passive?.stored).toBe(5);
      expect(f.state().inventory[0].amount).toBe(100);
      await expect(f.service.claimProduction('user', full.id)).resolves.toMatchObject({
        harvestedQuantity: 0,
      });
      f.state().inventory[0].amount = 95;
      const harvested = await f.service.claimProduction('user', getSteelworks(partial).job!.id);
      expect(harvested.inventory.find(({ material }) => material === 'metal')?.amount).toBe(100);
      expect(getSteelworks(harvested).passive?.stored).toBe(0);
    });

    it('allows a legacy manually submitted metal order to be collected only once', async () => {
      const f = steelworksFixture();
      const jobId = 'legacy-steelworks-order';
      const readyAt = AT + 20 * MINUTE;
      f.state().jobs.push({
        id: jobId,
        parkId: 'park',
        buildingId: STEELWORKS_ID,
        activeSlot: STEELWORKS_ID,
        material: 'metal',
        lots: 2,
        quantity: 20,
        costGold: 800,
        startedAt: new Date(AT),
        readyAt: new Date(readyAt),
        claimedAt: null,
      });

      jest.setSystemTime(readyAt - 1);
      expect(getSteelworks(await f.service.getResources('user')).job).toMatchObject({
        id: jobId,
        quantity: 20,
        ready: false,
      });
      await expect(f.service.claimProduction('user', jobId)).rejects.toThrow('아직 생산 중');
      jest.setSystemTime(readyAt);
      await f.service.claimProduction('user', jobId);
      await f.service.claimProduction('user', jobId);
      expect(f.state().inventory[0]).toMatchObject({ material: 'metal', amount: 20, quality: 0 });
      expect(f.state().transactions).toMatchObject([
        { type: 'EARN', currencyType: 'metal', amount: 20, balanceAfter: 20 },
      ]);
      jest.setSystemTime(readyAt + 10 * MINUTE);
      expect(getSteelworks(await f.service.getResources('user')).job).toMatchObject({
        id: expect.stringContaining(STEELWORKS_ID),
        quantity: 10,
        ready: true,
      });
    });
  });

  it('keeps small purchases at the basic price and prices split or retried stock purchases consistently', async () => {
    const bulk = fixture();
    const split = fixture();
    for (const f of [bulk, split]) {
      f.state().park.level = 6;
      f.stock('wood', 15);
    }
    await bulk.service.purchase('user', 'wood', 25, 'one-order');
    await split.service.purchase('user', 'wood', 5, 'first-order', 100);
    expect(split.state().currency.gold).toBe(9_900);
    await expect(split.service.purchase('user', 'wood', 20, 'second-order', 700)).rejects.toThrow(
      '구매 가격이 바뀌었어요',
    );
    await split.service.purchase('user', 'wood', 20, 'second-order', 800);
    await split.service.purchase('user', 'wood', 20, 'second-order', 800);
    expect(split.state().currency.gold).toBe(9_100);
    expect(split.state().currency.gold).toBe(bulk.state().currency.gold);
    expect(split.state().inventory).toMatchObject([{ material: 'wood', amount: 40 }]);
    expect(split.state().transactions).toHaveLength(2);
  });

  it('upgrades Lv.2 to 5 in order, preserves the last completed level pending, and never retries into a new level', async () => {
    const f = fixture();
    f.state().park.level = 5;
    f.state().currency.gold = 30000;
    const deck = building('platform', 'visitor-viewing-platform', 12, 10);
    deck.level = 2;
    f.state().park.buildings.push(deck);
    f.stock('wood', 120);
    f.stock('stone', 120);
    f.stock('metal', 40);
    expect((await f.service.getResources('user')).platformUpgrade?.reason).toContain('수령하면');
    await expect(f.buildings.upgrade('platform', 'user', 3)).rejects.toThrow('수령하면');
    f.state().heroClaimedAt = new Date(AT);
    await expect(f.buildings.upgrade('platform', 'user', 4)).rejects.toThrow('다음 레벨');
    for (const [level, gold, wood, stone, metal, seconds, targetCapacity] of [
      [3, 4000, 30, 20, 10, 120, 60],
      [4, 5700, 30, 20, 10, 300, 80],
      [5, 7800, 46, 23, 12, 600, 100],
    ]) {
      expect((await f.service.getResources('user')).platformUpgrade).toMatchObject({
        level: level - 1,
        targetLevel: level,
        available: true,
        cost: { gold, wood, stone, metal },
        seconds,
        targetCapacity,
      });
      const beginsAt = Date.now();
      const [started, repeated] = await Promise.all([
        f.buildings.upgrade('platform', 'user', level),
        f.buildings.upgrade('platform', 'user', level),
      ]);
      expect(started).toMatchObject({ level, status: 'UPGRADING', goldSpent: gold });
      expect(repeated).toMatchObject({ level, status: 'UPGRADING', goldSpent: 0 });
      expect((await f.service.getResources('user')).platformUpgrade).toMatchObject({
        level: level - 1,
        targetLevel: level,
        available: false,
        completesAt: new Date(beginsAt + seconds * 1000).toISOString(),
      });
      await expect(f.buildings.instantComplete('platform', 'user')).rejects.toThrow('공사 시간');
      jest.setSystemTime(beginsAt + seconds * 1000);
      expect(await f.buildings.upgrade('platform', 'user', level)).toMatchObject({
        level,
        status: 'ACTIVE',
        goldSpent: 0,
      });
    }
    expect((await f.service.getResources('user')).platformUpgrade).toMatchObject({
      level: 5,
      targetLevel: null,
      available: false,
      completesAt: null,
    });
    expect(f.state().currency.gold).toBe(12500);
    expect(f.state().inventory.map(({ amount }) => amount)).toEqual([14, 57, 8]);
    expect(f.state().transactions).toHaveLength(3);
  });

  it('allows the second builder after the first claim and charges nothing for a missing metal cost', async () => {
    const f = fixture();
    f.state().park.level = 5;
    f.state().heroClaimedAt = new Date(AT);
    const deck = building('platform', 'visitor-viewing-platform', 12, 10);
    deck.level = 2;
    f.state().park.buildings.push(deck);
    const lumber = f.state().park.buildings.find(({ id }) => id === 'lumber')!;
    lumber.status = 'CONSTRUCTING';
    lumber.completesAt = new Date(AT + 600000);
    f.stock('wood', 30);
    f.stock('stone', 20);
    f.stock('metal', 9);
    await expect(f.buildings.upgrade('platform', 'user', 3)).rejects.toThrow('금속');
    expect(f.state().transactions).toHaveLength(0);
    expect(f.state().inventory.map(({ amount }) => amount)).toEqual([30, 20, 9]);
    f.state().inventory[2].amount = 10;
    expect((await f.service.getResources('user')).platformUpgrade?.available).toBe(true);
    await expect(f.buildings.upgrade('platform', 'user', 3)).resolves.toMatchObject({
      level: 3,
      goldSpent: 4000,
    });
  });

  it('uses completed warehouse capacity for larger purchases and raises it at the upgrade boundary', async () => {
    const { service, state } = fixture();
    const before = getResearchFacilityUpgrade(RESEARCH_STORAGE_ID, 1)!.effect;
    const after = getResearchFacilityUpgrade(RESEARCH_STORAGE_ID, 2)!.effect;
    const finish = AT + 60_000;
    state().currency.gold = 100_000;
    state().park.buildings.push({
      ...building('warehouse', RESEARCH_STORAGE_ID, 2, 2),
      level: 2,
      status: 'UPGRADING',
      completesAt: new Date(finish),
    });

    await expect(service.purchase('user', 'wood', before)).resolves.toMatchObject({
      capacityPerMaterial: before,
    });
    await expect(service.purchase('user', 'wood', 1)).rejects.toThrow('보관 한도');
    jest.setSystemTime(finish);
    await expect(service.purchase('user', 'wood', after - before)).resolves.toMatchObject({
      capacityPerMaterial: after,
      inventory: expect.arrayContaining([
        { material: 'wood', name: '목재', amount: after, buyPrice: 20 },
      ]),
    });
  });
});

it('discounts Nadia’s first wood order independently of completed lot research', async () => {
  jest.useFakeTimers().setSystemTime(AT);
  try {
    const f = fixture();
    const lots = async () =>
      (await f.service.getResources('user')).facilities.find((row) => row.building?.id === 'lumber')
        ?.recipe.maxLots;
    expect(await lots()).toBe(3);
    await expect(f.service.startProduction('user', 'lumber', 4)).rejects.toThrow('3회분');
    f.state().park.leaderId = 'nadia';
    f.state().park.technologyResearch.push({
      technologyId: 'ops-batch',
      level: 1,
      completesAt: new Date(AT + 1000),
    });
    expect(await lots()).toBe(4);
    jest.setSystemTime(AT + 1000);
    expect(await lots()).toBe(5);
    await f.service.startProduction('user', 'lumber', 5);
    expect(f.state().jobs[0]).toMatchObject({
      lots: 5,
      quantity: 100,
      costGold: 900,
      readyAt: new Date(AT + 1501_000),
    });
  } finally {
    jest.useRealTimers();
  }
});

it('rounds the whole production order after completed processing research and retains its original deadline', async () => {
  jest.useFakeTimers().setSystemTime(AT);
  try {
    const f = fixture();
    f.state().park.buildings.push(building('quarry', 'production-quarry', 14, 8));
    f.state().park.technologyResearch.push(
      { technologyId: 'ops-processing', level: 1, completesAt: new Date(AT - 1) },
      { technologyId: 'ops-processing', level: 2, completesAt: new Date(AT + 1000) },
    );
    const quote = await f.service.getResources('user');
    expect(
      quote.facilities.find(({ typeId }) => typeId === 'production-quarry')?.recipe,
    ).toMatchObject({
      batchSeconds: 360,
      timeReductionPercent: 4,
    });
    jest.setSystemTime(AT + 1000);
    await f.service.startProduction('user', 'quarry', 2);
    expect(f.state().jobs[0]).toMatchObject({
      quantity: 40,
      costGold: 600,
      readyAt: new Date(AT + 664_000),
    });
  } finally {
    jest.useRealTimers();
  }
});

it('starts the wood speed bonus at 20 and applies passive steel speed only to time after 35', async () => {
  const park = {
    leaderId: 'nadia',
    level: 35,
    growthClaims: [{ claimedAt: new Date(AT + 300000) }],
  };
  const metal = { material: 'metal' as const, batchSeconds: 600 };
  expect(nadiaBatchSeconds(metal, { ...park, level: 34 })).toBe(600);
  expect(nadiaBatchSeconds(metal, park)).toBe(540);
  expect(nadiaBatchSeconds({ ...metal, material: 'fuel' }, park)).toBe(600);
  const result = projectPassiveProduction(
    { checkpointAt: new Date(AT), progress: 0 },
    new Date(AT + 570000),
    [],
    (_batch, _processing, at) => ({
      capacityLots: 4,
      intervalMs: 1000 * nadiaBatchSeconds(metal, park, at),
    }),
    AT + 300000,
  );
  expect(result.storedLots).toBe(1);
  expect(result.progress).toBeCloseTo(0);
  expect(result.nextReadyAt).toEqual(new Date(AT + 1110000));
  jest.useFakeTimers().setSystemTime(AT);
  try {
    const f = fixture();
    Object.assign(f.state().park, { leaderId: 'nadia', level: 20 });
    const quote = (await f.service.getResources('user')).facilities.find(
      (row) => row.building?.id === 'lumber',
    )!.recipe;
    expect(quote).toMatchObject({ batchCost: 180, batchSeconds: 270 });
    await f.service.startProduction('user', 'lumber', 2);
    expect(f.state().jobs[0]).toMatchObject({ costGold: 360, readyAt: new Date(AT + 540000) });
  } finally {
    jest.useRealTimers();
  }
});
