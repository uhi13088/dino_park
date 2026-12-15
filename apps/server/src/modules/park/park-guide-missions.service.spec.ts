import { PARK_GUIDE_MISSIONS } from '@dino-park/game-data';
import { PARK_ADMISSION } from '@dino-park/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { MARINE_OBSERVATION_FLAG } from '../story/story-scene-gates';
import { ParkGuideMissionsService } from './park-guide-missions.service';
import type { ParkOperationsService } from './park-operations.service';

function setup(level: number) {
  const park = {
    id: 'park',
    level,
    firstVisitorsRewarded: false,
    firstSynthesis: null,
    growthClaims: [] as { goalId: string; xp: number }[],
    buildings: [],
    resourceInventory: [] as { material: string; amount: number }[],
  };
  const flags: { flagId: string }[] = [];
  const currency = { gold: 0 };
  const tx = {
    park: { findUniqueOrThrow: jest.fn(async () => park) },
    storyFlag: { findMany: jest.fn(async () => flags) },
    currency: {
      findUniqueOrThrow: jest.fn(async () => currency),
      update: jest.fn(async ({ data }) => {
        currency.gold += data.gold.increment;
        return currency;
      }),
    },
    transaction: { create: jest.fn() },
    parkGrowthClaim: {
      createMany: jest.fn(async ({ data }) => {
        if (park.growthClaims.some(({ goalId }) => goalId === data.goalId)) return { count: 0 };
        park.growthClaims.push(data);
        return { count: 1 };
      }),
    },
    resourceInventory: {
      upsert: jest.fn(async ({ create }) => {
        const stock = park.resourceInventory.find(({ material }) => material === create.material);
        if (stock) stock.amount += create.amount;
        else park.resourceInventory.push(create);
      }),
    },
  };
  const service = new ParkGuideMissionsService(
    { $transaction: jest.fn(async (run) => run(tx)) } as unknown as PrismaService,
    { settleInTransaction: jest.fn() } as unknown as ParkOperationsService,
  );
  const mission = async (id: string) =>
    (await service.getState('user')).missions.find((row) => row.id === id);
  return { park, flags, currency, tx, service, mission };
}

describe('park guide supplies', () => {
  it('budgets one-time grants from opening to the final park milestone', () => {
    expect(new Set(PARK_GUIDE_MISSIONS.map((m) => m.level))).toEqual(
      new Set([...Array.from({ length: 20 }, (_, i) => i + 1), 21, 24, 28, 32, 36, 40, 45, 50]),
    );
    expect(new Set(PARK_GUIDE_MISSIONS.map((m) => m.id)).size).toBe(PARK_GUIDE_MISSIONS.length);
    const totals = { gold: 0, wood: 0, stone: 0, metal: 0, feed: 0 };
    for (const { reward } of PARK_GUIDE_MISSIONS) totals[reward.kind] += reward.amount;
    expect(totals).toEqual({ gold: 4780, wood: 30, stone: 17, metal: 0, feed: 6 });
  });

  it('requires two distinct Lv.49 goals and a Lv.50 park for the final supply', async () => {
    const { park, mission, service, currency } = setup(49);
    park.growthClaims.push({ goalId: 'park-growth-49-field', xp: 1 });
    expect((await mission('milestone-50'))?.status).toBe('locked');
    park.level = 50;
    expect((await mission('milestone-50'))?.status).toBe('incomplete');
    park.growthClaims.push({ goalId: 'park-growth-49-research', xp: 1 });
    expect((await mission('milestone-50'))?.status).toBe('claimable');
    const before = currency.gold;
    await service.claim('user', 'milestone-50');
    await service.claim('user', 'milestone-50');
    expect(currency.gold).toBe(before + 800);
    expect(park.growthClaims.at(-1)?.xp).toBe(0);
  });

  it('credits two feed at level 13 with a full metal stock, once and without XP', async () => {
    const { park, service, mission, tx } = setup(13);
    park.growthClaims.push({ goalId: 'park-growth-13-research', xp: 10119 });
    park.resourceInventory.push({ material: 'metal', amount: 100 });
    expect(await mission('growth-13')).toMatchObject({
      reward: { kind: 'feed', amount: 2 },
      status: 'claimable',
      storageBlocked: false,
    });
    await service.claim('user', 'growth-13');
    await service.claim('user', 'growth-13');
    expect(park.resourceInventory).toMatchObject([
      { material: 'metal', amount: 100 },
      { material: 'feed', amount: 2 },
    ]);
    expect(park.growthClaims.at(-1)?.xp).toBe(0);
    expect(tx.resourceInventory.upsert).toHaveBeenCalledTimes(1);
  });

  it('does not pay on level alone or before the first actual marine observation', async () => {
    const { service, flags, tx, mission } = setup(20);
    await expect(service.claim('user', 'marine-observation')).rejects.toThrow('미션을 먼저');
    await expect(service.claim('user', 'invented')).rejects.toThrow('찾을 수 없어요');
    expect(tx.parkGrowthClaim.createMany).not.toHaveBeenCalled();
    flags.push({ flagId: MARINE_OBSERVATION_FLAG });
    expect(await mission('marine-observation')).toMatchObject({
      status: 'claimable',
      storageBlocked: false,
    });
  });

  it('holds a gold grant at a full vault and pays it once after spending', async () => {
    const { park, currency, service, tx, mission } = setup(2);
    park.firstVisitorsRewarded = true;
    currency.gold = PARK_ADMISSION.baseGoldCapacity - 149;
    expect(await mission('first-guests')).toMatchObject({
      status: 'claimable',
      storageBlocked: true,
    });
    await expect(service.claim('user', 'first-guests')).rejects.toThrow('금고');
    expect(park.growthClaims).toHaveLength(0);
    currency.gold -= 1;
    await service.claim('user', 'first-guests');
    await service.claim('user', 'first-guests');
    expect(park.growthClaims).toMatchObject([{ xp: 0 }]);
    expect(currency.gold).toBe(PARK_ADMISSION.baseGoldCapacity);
    expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    expect(await mission('first-guests')).toMatchObject({
      status: 'claimed',
      storageBlocked: false,
    });
  });

  it('accepts either route and completes legacy saves without paying for common research alone', async () => {
    const { park, mission } = setup(6);
    park.growthClaims.push({ goalId: 'park-6-research', xp: 1257 });
    expect(await mission('growth-6')).toMatchObject({ status: 'incomplete' });
    for (const route of ['operations', 'exploration']) {
      park.growthClaims.push({ goalId: `park-6-route-${route}`, xp: 3774 });
      expect(await mission('growth-6')).toMatchObject({
        status: 'claimable',
        reward: { kind: 'gold', amount: 60 },
      });
      park.growthClaims.pop();
    }
    park.level = 7;
    expect(await mission('growth-6')).toMatchObject({ status: 'claimable' });
  });

  it('pays one material bundle for two completed fields and preserves a blocked grant at later levels', async () => {
    const { park, service, mission, tx } = setup(12);
    park.growthClaims.push(
      { goalId: 'park-growth-10-field', xp: 6309 },
      { goalId: 'park-growth-10-operation', xp: 6310 },
    );
    park.resourceInventory.push({ material: 'stone', amount: 97 });
    await expect(service.claim('user', 'growth-10')).rejects.toThrow('창고');
    expect(park.growthClaims).toHaveLength(2);
    park.resourceInventory[0].amount = 96;
    await service.claim('user', 'growth-10');
    await service.claim('user', 'growth-10');
    expect(park.resourceInventory).toEqual([{ material: 'stone', amount: 100 }]);
    expect(park.growthClaims).toHaveLength(3);
    expect(park.growthClaims.at(-1)?.xp).toBe(0);
    expect(tx.resourceInventory.upsert).toHaveBeenCalledTimes(1);
    expect(await mission('growth-11')).toMatchObject({ status: 'incomplete' });
  });
});
