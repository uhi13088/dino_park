import { visitorCareerProgress } from '@dino-park/shared';
import { BadRequestException } from '@nestjs/common';
import { BuildingStatus, type UserGreatFigure } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ParkOperationsService } from '../park/park-operations.service';
import { building } from '../park/park-admission.fixtures';
import { completedCareerGpGrants } from './great-figure-career-gp';
import { syncFigureQualifications } from './great-figure-qualification';
import { GreatFigureService } from './great-figure.service';

jest.mock('./great-figure-career-gp', () => ({ completedCareerGpGrants: jest.fn() }));
jest.mock('./great-figure-qualification', () => ({
  ...jest.requireActual('./great-figure-qualification'),
  syncFigureQualifications: jest.fn(),
  FIGURE_REQUIREMENT_LABELS: { 'gf-032': '초식공룡 급식' },
}));

function setup() {
  const userId = 'user';
  const park = { id: 'park', totalVisitors: 0 };
  const currency = {
    greatFigurePoints: 0,
    researchGreatFigurePoints: 0,
    constructionGreatFigurePoints: 0,
    managementGreatFigurePoints: 0,
    explorationGreatFigurePoints: 0,
    husbandryGreatFigurePoints: 0,
    medicalGreatFigurePoints: 0,
    securityGreatFigurePoints: 0,
    legacyGreatFigurePoints: 0,
    diamond: 100,
    gold: 2_000,
  };
  const research: { technologyId: string; level: number; completesAt: Date }[] = [];
  const grants = new Map<string, number>();
  const figures = new Map<string, UserGreatFigure>();
  const tx = {
    park: { findUniqueOrThrow: jest.fn().mockResolvedValue(park) },
    parkTechnologyResearch: {
      findMany: jest.fn(async ({ where }: { where: { completesAt: { lte: Date } } }) =>
        research.filter(({ completesAt }) => completesAt <= where.completesAt.lte),
      ),
    },
    building: { findMany: jest.fn().mockResolvedValue([]) },
    greatFigureGpGrant: {
      findMany: jest.fn(async ({ where }: { where: { key?: { startsWith: string } } }) =>
        Array.from(grants, ([key, points]) => ({ key, points })).filter(
          ({ key }) => !where.key || key.startsWith(where.key.startsWith),
        ),
      ),
      createMany: jest.fn(async ({ data }: { data: Array<{ key: string; points: number }> }) => {
        for (const { key, points } of data) {
          if (grants.has(key)) throw new Error(`Duplicate grant: ${key}`);
          grants.set(key, points);
        }
      }),
      upsert: jest.fn(async ({ create }: { create: { key: string; points: number } }) => {
        grants.set(create.key, create.points);
      }),
    },
    currency: {
      findUniqueOrThrow: jest.fn(async () => ({ ...currency })),
      update: jest.fn(
        async ({ data }: { data: Record<string, { increment?: number; decrement?: number }> }) => {
          for (const name of Object.keys(currency) as (keyof typeof currency)[]) {
            currency[name] += (data[name]?.increment ?? 0) - (data[name]?.decrement ?? 0);
          }
          return { ...currency };
        },
      ),
    },
    transaction: { create: jest.fn(), createMany: jest.fn() },
    userGreatFigure: {
      count: jest.fn(async () => figures.size),
      findMany: jest.fn(async () => [...figures.values()]),
      findUnique: jest.fn(
        async ({ where }: { where: { userId_figureId: { figureId: string } } }) => {
          return figures.get(where.userId_figureId.figureId) ?? null;
        },
      ),
      create: jest.fn(async ({ data }: { data: { figureId: string } }) => {
        const figure = {
          id: `owned-${data.figureId}`,
          userId,
          figureId: data.figureId,
          level: 1,
          exp: 0,
          assignedBuildingId: null,
          createdAt: new Date(0),
          updatedAt: new Date(0),
        };
        figures.set(data.figureId, figure);
        return figure;
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { userId_figureId: { figureId: string } };
          data: { level: number; exp: number };
        }) => {
          const { figureId } = where.userId_figureId;
          const previous = figures.get(figureId);
          if (!previous) throw new Error('Missing owned figure');
          const updated = { ...previous, ...data };
          figures.set(figureId, updated);
          return updated;
        },
      ),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (operation: (transaction: typeof tx) => Promise<unknown>) =>
      operation(tx),
    ),
  };
  const operations = { settleInTransaction: jest.fn() };
  jest.mocked(syncFigureQualifications).mockResolvedValue(new Set());
  jest.mocked(completedCareerGpGrants).mockResolvedValue([]);
  return {
    userId,
    park,
    currency,
    research,
    grants,
    tx,
    operations,
    service: new GreatFigureService(
      prisma as unknown as PrismaService,
      operations as unknown as ParkOperationsService,
    ),
  };
}

describe('GP wallet and recruitment', () => {
  it('settles cumulative visitor GP by its delta and carries common GP without earning more', async () => {
    const { service, tx, userId, park, operations, currency, grants } = setup();
    currency.greatFigurePoints = 80;
    grants.set('prologue', 100);
    grants.set('visitors', 20);
    jest.mocked(completedCareerGpGrants).mockImplementation(async (_tx, _userId, snapshot) => [
      {
        key: 'management:visitors',
        points: visitorCareerProgress(snapshot.totalVisitors).points,
        track: 'management',
        repeatable: true,
      },
      { key: 'legacy:prologue', points: 100, track: 'legacy' },
    ]);
    operations.settleInTransaction.mockImplementationOnce(async () => {
      park.totalVisitors = 2_999;
    });

    await expect(service.getPoints(userId)).resolves.toMatchObject({
      points: 80,
      balances: { general: 80, management: 290, legacy: 100 },
      legacyAllocationAvailable: true,
      paidVisitors: 2_999,
      nextVisitorRewardIn: 1,
    });
    park.totalVisitors = 3_000;
    await expect(service.getPoints(userId)).resolves.toMatchObject({
      points: 80,
      nextVisitorRewardIn: 250,
      balances: { general: 80, management: 300, legacy: 100 },
    });
    await expect(service.getPoints(userId)).resolves.toMatchObject({
      balances: { general: 80, management: 300, legacy: 100 },
    });
    expect(tx.transaction.create).toHaveBeenCalledTimes(3);
    expect(grants.get('visitors')).toBe(20);
    expect(currency).toMatchObject({ diamond: 100, gold: 2_000 });
  });

  it('distinguishes eligibility from affordability and leaves an earned balance available after rejection', async () => {
    const { service, tx, userId, currency } = setup();
    currency.greatFigurePoints = 500;
    jest
      .mocked(completedCareerGpGrants)
      .mockResolvedValue([{ key: 'husbandry:fixture', points: 20, track: 'husbandry' }]);
    jest.mocked(syncFigureQualifications).mockResolvedValueOnce(new Set(['gf-032']));
    const catalogue = await service.getAvailableFigures(userId);
    expect(catalogue).toHaveLength(50);
    expect(catalogue.find(({ id }) => id === 'gf-032')).toMatchObject({
      isOwned: false,
      isUnlocked: true,
      canRecruit: false,
      pointTrack: 'husbandry',
      unlockRequirement: '초식공룡 급식',
    });

    jest.mocked(syncFigureQualifications).mockResolvedValueOnce(new Set(['gf-032']));
    await expect(service.recruit(userId, 'gf-032')).rejects.toThrow(/100 사육 GP/);
    await expect(service.recruit(userId, 'gf-032')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.userGreatFigure.create).not.toHaveBeenCalled();
    expect(currency).toMatchObject({
      greatFigurePoints: 500,
      husbandryGreatFigurePoints: 20,
      diamond: 100,
    });
  });

  it('spends GP once, preserves the already-recruited instance on retry and trains with gold only', async () => {
    const { service, tx, userId, currency } = setup();
    jest
      .mocked(completedCareerGpGrants)
      .mockResolvedValue([{ key: 'husbandry:fixture', points: 100, track: 'husbandry' }]);
    jest.mocked(syncFigureQualifications).mockResolvedValueOnce(new Set(['gf-032']));

    const recruited = await service.recruit(userId, 'gf-032');
    expect(recruited).toMatchObject({ points: 0, greatFigure: { figureId: 'gf-032', level: 1 } });
    await expect(service.recruit(userId, 'gf-032')).resolves.toEqual(recruited);
    expect(tx.userGreatFigure.create).toHaveBeenCalledTimes(1);
    expect(currency).toMatchObject({ greatFigurePoints: 0, diamond: 100, gold: 2_000 });
    await expect(service.levelUpWithGold(userId, 'gf-032')).resolves.toMatchObject({
      level: 2,
      exp: 100,
      goldSpent: 1_000,
    });
    expect(currency).toMatchObject({ greatFigurePoints: 0, diamond: 100, gold: 1_000 });
  });

  it('credits completed ranks, first construction per type and completed levels separately', async () => {
    const { service, tx, userId, grants, research } = setup();
    const old = new Date(0);
    const future = new Date('9999-01-01');
    const placed = (id: string, typeId: string) => ({
      ...building(id, typeId, 8, 8),
      createdAt: old,
    });
    research.push(
      { technologyId: 'ops-entry', level: 1, completesAt: old },
      { technologyId: 'care-adaptation', level: 1, completesAt: future },
      { technologyId: 'retired-tech', level: 1, completesAt: old },
    );
    tx.building.findMany.mockResolvedValue([
      placed('first', 'habitat-grassland'),
      placed('gate', 'operation-entrance-gate'),
      placed('ornament', 'decoration-flower-bed'),
      placed('lab', 'research-dna-lab'),
      placed('other-lab', 'research-dna-lab'),
      {
        ...placed('center', 'operation-security-center'),
        status: BuildingStatus.CONSTRUCTING,
        completesAt: future,
      },
      {
        ...placed('supply', 'production-feed-factory'),
        level: 2,
        status: BuildingStatus.UPGRADING,
        completesAt: future,
      },
    ]);
    await expect(service.getPoints(userId)).resolves.toMatchObject({
      points: 0,
      balances: { general: 0, research: 25, construction: 50 },
    });
    await expect(service.getPoints(userId)).resolves.toMatchObject({
      balances: { general: 0, research: 25, construction: 50 },
    });
    expect([...grants.keys()].sort()).toEqual([
      'construction:production-feed-factory:1',
      'construction:research-dna-lab:1',
      'research:ops-entry:1',
    ]);
  });

  it('charges only the correct track and keeps an old owned scientist eligible on retry', async () => {
    const { service, tx, userId, currency, research } = setup();
    currency.greatFigurePoints = 500;
    currency.researchGreatFigurePoints = 275;
    currency.constructionGreatFigurePoints = 300;
    jest.mocked(syncFigureQualifications).mockResolvedValue(new Set(['gf-001', 'gf-011']));

    const offers = await service.getAvailableFigures(userId);
    expect(offers.find(({ id }) => id === 'gf-001')).toMatchObject({
      pointTrack: 'research',
      canRecruit: false,
    });
    expect(offers.find(({ id }) => id === 'gf-011')).toMatchObject({
      pointTrack: 'construction',
      canRecruit: true,
    });
    await expect(service.recruit(userId, 'gf-001')).rejects.toThrow(/300 연구 GP/);
    await expect(service.recruit(userId, 'gf-011')).resolves.toMatchObject({
      pointTrack: 'construction',
      points: 500,
      balances: { general: 500, research: 275, construction: 0 },
    });
    research.push({ technologyId: 'ops-entry', level: 1, completesAt: new Date(0) });
    const newEntry = await service.recruit(userId, 'gf-001');
    expect(newEntry).toMatchObject({
      pointTrack: 'research',
      points: 500,
      balances: { general: 500, research: 0, construction: 0 },
    });
    jest.mocked(syncFigureQualifications).mockResolvedValue(new Set());
    await expect(service.recruit(userId, 'gf-001')).resolves.toEqual(newEntry);
    expect(tx.userGreatFigure.create).toHaveBeenCalledTimes(2);
    expect(currency.diamond).toBe(100);
  });

  it('allocates carried common GP exactly once and accepts an identical reordered retry', async () => {
    const { service, userId, currency, tx, grants } = setup();
    currency.greatFigurePoints = 120;
    currency.husbandryGreatFigurePoints = 100;
    const allocation = { management: 40, husbandry: 80 };
    const wallet = await service.allocatePoints(userId, allocation);
    expect(wallet).toMatchObject({
      points: 0,
      balances: { general: 0, management: 40, husbandry: 180 },
      legacyAllocationAvailable: false,
    });
    await expect(
      service.allocatePoints(userId, { husbandry: 80, exploration: 0, management: 40 }),
    ).resolves.toEqual(wallet);
    await expect(service.allocatePoints(userId, { husbandry: 120 })).rejects.toThrow(
      '이미 배분했어요',
    );
    expect(tx.currency.update).toHaveBeenCalledTimes(1);
    expect(tx.transaction.createMany).toHaveBeenCalledTimes(1);
    expect([...grants]).toEqual([
      ['allocation:general:management', 40],
      ['allocation:general:husbandry', 80],
    ]);
  });

  it('rejects incomplete, non-integer and unknown allocation amounts without touching any balance', async () => {
    const { service, userId, currency, tx } = setup();
    currency.greatFigurePoints = 120;
    for (const invalid of [
      {},
      { management: 100 },
      { management: 120.5 },
      { research: 120 },
      { management: -1 },
      { general: 120 },
    ]) {
      await expect(service.allocatePoints(userId, invalid)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(currency.greatFigurePoints).toBe(120);
    expect(tx.currency.update).not.toHaveBeenCalled();
    expect(tx.greatFigureGpGrant.createMany).not.toHaveBeenCalled();
  });
});

it('keeps spent and unspent old management GP separate from new visitor increments', async () => {
  const { service, userId, park, currency, grants } = setup();
  grants.set('management:visitors', 33680);
  currency.managementGreatFigurePoints = 13;
  jest.mocked(completedCareerGpGrants).mockImplementation(async (_tx, _userId, snapshot) => [
    {
      key: 'management:visitors',
      points: visitorCareerProgress(snapshot.totalVisitors).points,
      track: 'management',
      repeatable: true,
    },
  ]);
  for (const [count, points] of [
    [336800, 13],
    [336999, 13],
    [337000, 14],
    [337000, 14],
    [337500, 16],
  ]) {
    park.totalVisitors = count;
    await expect(service.getPoints(userId)).resolves.toMatchObject({
      balances: { management: points },
    });
  }
  expect(grants.get('management:visitors')).toBe(33680);
});
