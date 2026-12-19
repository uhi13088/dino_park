import { ValidationPipe } from '@nestjs/common';
import { BuildingStatus, type Building, type Dinosaur } from '@prisma/client';
import {
  FEED_FACTORY_TYPE_ID,
  MARINE_AQUARIUM_TYPE_ID,
  PARK_LEVEL_EIGHT_GROWTH,
  SECURITY_CENTER_TYPE_ID,
  getDinosaurById,
  getExperimentalHybridDesign,
} from '@dino-park/game-data';
import { PARK_RESORT, Rarity } from '@dino-park/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { AT, building, dinosaur, world } from '../park/park-admission.fixtures';
import { ParkOperationsService } from '../park/park-operations.service';
import * as recoveryLoanPlan from '../park/park-recovery-loan-plan';
import type { ResourcesService } from '../resources/resources.service';
import { BuildingController } from './building.controller';
import { BuildingService } from './building.service';

function setup() {
  const center = {
    ...building('center', SECURITY_CENTER_TYPE_ID, 15, 9),
    park: { id: 'park', userId: 'owner', level: 7, buildings: [] },
  };
  const exhibitWorld: { buildings: Building[]; dinosaurs: Dinosaur[] } = {
    buildings: [center],
    dinosaurs: [],
  };
  const constructionReceipts = new Map<string, number>();
  const tx = {
    park: {
      findUniqueOrThrow: jest.fn(async () => exhibitWorld),
      findUnique: jest.fn(async () => null),
    },
    building: {
      findUnique: jest.fn(async () => center),
      update: jest.fn(async ({ data }) => {
        center.level += data.level.increment;
        center.status = data.status;
        center.completesAt = data.completesAt;
        return center;
      }),
      delete: jest.fn(),
    },
    firstSynthesisJob: { findFirst: jest.fn(async () => null) },
    currency: {
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: jest.fn(async () => ({ gold: 4000 })),
      update: jest.fn().mockResolvedValue({
        greatFigurePoints: 0,
        researchGreatFigurePoints: 0,
        constructionGreatFigurePoints: 45,
      }),
    },
    greatFigureGpGrant: {
      findMany: jest.fn(async () =>
        Array.from(constructionReceipts, ([key, points]) => ({ key, points })),
      ),
      createMany: jest.fn(async ({ data }: { data: { key: string; points: number }[] }) => {
        for (const { key, points } of data) constructionReceipts.set(key, points);
      }),
    },
    storyFlag: { createMany: jest.fn(), findMany: jest.fn(async () => []) },
    storyProgress: { findMany: jest.fn(async () => []) },
    greatFigureQualification: { findMany: jest.fn(async () => []) },
    greatFigureActivity: { createMany: jest.fn(), findMany: jest.fn(async () => []) },
    hatchingQueue: { findMany: jest.fn(async () => []) },
    scoutAssignment: { findMany: jest.fn(async () => []) },
    exploration: { count: jest.fn(async () => 0) },
    transaction: {
      create: jest.fn(),
      findUnique: jest.fn(async () => null as { amount: number } | null),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn(async (run) => run(tx)) };
  const operations = { settleInTransaction: jest.fn(async () => ({ settledAt: new Date(AT) })) };
  const resources = { consumeMaterials: jest.fn() };
  const service = new BuildingService(
    prisma as unknown as PrismaService,
    operations as unknown as ParkOperationsService,
    resources as unknown as ResourcesService,
  );
  return { service, center, tx, resources, exhibitWorld, constructionReceipts };
}

it('charges the exact next Mira upgrade once and preserves the active job until completion', async () => {
  const { service, center, tx, resources } = setup();
  Object.assign(center, {
    typeId: 'visitor-viewing-platform',
    level: 1,
    status: 'CONSTRUCTING',
    completesAt: new Date(AT + 27000),
  });
  Object.assign(center.park, { leaderId: 'mira', level: 34, miraConstructionQueue: null });
  Object.assign(tx.park, { update: jest.fn(async ({ data }) => Object.assign(center.park, data)) });
  await expect(service.upgrade('center', 'owner', 2, true)).rejects.toThrow('완공된 시설');
  center.park.level = 35;
  await expect(service.upgrade('center', 'owner', 2, true)).resolves.toMatchObject({
    reservedUpgradeLevel: 2,
    startsAt: null,
    level: 1,
    upgradeTime: 108,
    goldSpent: 2760,
    completesAt: new Date(AT + 27000),
  });
  await expect(service.upgrade('center', 'owner', 2, true)).resolves.toMatchObject({
    goldSpent: 0,
  });
  await expect(service.demolish('center', 'owner')).rejects.toThrow('연속 강화');
  expect(tx.building.update).not.toHaveBeenCalled();
  expect(tx.currency.updateMany).toHaveBeenCalledTimes(1);
  expect(resources.consumeMaterials).toHaveBeenCalledTimes(1);
});

describe('security center expansion', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('quotes and debits the canonical expansion cost once and runs for 150 seconds', async () => {
    const { service, tx, resources } = setup();
    expect(await service.getById('center', 'owner')).toMatchObject({ nextLevelCost: 6000 });
    expect(await service.upgrade('center', 'owner', 2)).toMatchObject({
      level: 2,
      status: BuildingStatus.UPGRADING,
      completesAt: new Date(AT + 150_000),
      goldSpent: 6000,
      upgradeTime: 150,
    });
    expect(await service.upgrade('center', 'owner', 2)).toMatchObject({ level: 2, goldSpent: 0 });
    expect(tx.currency.updateMany).toHaveBeenCalledTimes(1);
    expect(resources.consumeMaterials).toHaveBeenCalledTimes(1);
    expect(resources.consumeMaterials).toHaveBeenCalledWith(tx, 'park', { wood: 20, stone: 40 });
  });

  it('preserves a completed center as goal evidence and refunds the actual expansion price', async () => {
    const { service, center, tx, constructionReceipts } = setup();
    center.level = 2;
    tx.transaction.findUnique.mockResolvedValueOnce({ amount: -6000 });
    expect(await service.demolish('center', 'owner')).toEqual({
      demolished: true,
      goldRefund: 13000,
    });
    expect(tx.greatFigureActivity.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'owner', key: 'built-facility', subjectId: 'center' }],
      skipDuplicates: true,
    });
    expect([...constructionReceipts]).toEqual([
      [`construction:${SECURITY_CENTER_TYPE_ID}:1`, 25],
      [`construction:${SECURITY_CENTER_TYPE_ID}:2`, 20],
    ]);
    expect(tx.currency.update).toHaveBeenCalledWith({
      where: { userId: 'owner' },
      data: { constructionGreatFigurePoints: { increment: 45 } },
      select: expect.any(Object),
    });
    expect(tx.greatFigureGpGrant.createMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.building.delete.mock.invocationCallOrder[0],
    );
    expect(tx.storyFlag.createMany).toHaveBeenCalledWith({
      data: {
        userId: 'owner',
        flagId: PARK_LEVEL_EIGHT_GROWTH.completedSecurityCenterFlagId,
        value: true,
      },
      skipDuplicates: true,
    });
  });

  it('uses the legacy investment if the newer expansion receipt is missing', async () => {
    const { service, center } = setup();
    center.level = 2;
    expect(await service.demolish('center', 'owner')).toMatchObject({ goldRefund: 25000 });
  });

  it('refunds what the park paid for a newly priced security center', async () => {
    const { service, tx } = setup();
    tx.transaction.findUnique.mockResolvedValueOnce({ amount: -8000 });
    expect(await service.demolish('center', 'owner')).toMatchObject({ goldRefund: 4000 });
    expect(tx.transaction.findUnique).toHaveBeenCalledWith({
      where: { id: 'building-cost:center:1', userId: 'owner' },
      select: { amount: true },
    });
  });

  it('preserves the last completed center while a risk species occupies a habitat without a visitor route', async () => {
    const { service, tx, exhibitWorld } = setup();
    exhibitWorld.buildings.push(building('desert', 'habitat-desert', 3, 3));
    exhibitWorld.dinosaurs.push({
      ...dinosaur('occupant', 'coelophysis'),
      positionX: 3,
      positionY: 3,
    });
    const replacement: Building = {
      ...building('replacement', SECURITY_CENTER_TYPE_ID, 6, 8),
      status: BuildingStatus.CONSTRUCTING,
      completesAt: new Date(AT + 180_000),
    };
    exhibitWorld.buildings.push(replacement);
    await expect(service.demolish('center', 'owner')).rejects.toThrow('위험 공룡을 먼저');
    expect(tx.building.delete).not.toHaveBeenCalled();
    expect(tx.currency.update).not.toHaveBeenCalled();

    replacement.status = BuildingStatus.ACTIVE;
    await expect(service.demolish('center', 'owner')).resolves.toMatchObject({ demolished: true });
    expect(tx.building.delete).toHaveBeenCalledWith({ where: { id: 'center' } });
  });
});

it('routes the financed part of a demolition refund to the bank without granting wallet gold', async () => {
  const { service, center, tx } = setup();
  center.typeId = 'visitor-viewing-platform';
  center.status = BuildingStatus.CONSTRUCTING;
  center.completesAt = new Date(AT + 30_000);
  center.recoveryLoanGold = 1200;
  const credit = jest.spyOn(recoveryLoanPlan, 'applyRecoveryLoanCredit').mockResolvedValue();
  try {
    expect(await service.demolish('center', 'owner')).toEqual({
      demolished: true,
      goldRefund: 150,
    });
    expect(credit).toHaveBeenCalledWith(tx, 'park', 600);
    expect(tx.currency.update).toHaveBeenCalledWith({
      where: { userId: 'owner' },
      data: { gold: { increment: 150 } },
    });
  } finally {
    credit.mockRestore();
  }
});

describe('feed factory investment', () => {
  function mill(level: number) {
    const result = setup();
    Object.assign(result.center, { typeId: FEED_FACTORY_TYPE_ID, level });
    result.center.park.level = 50;
    return result;
  }

  it('charges the same price it shows, omits locked metal and refunds actual spend', async () => {
    const { service, center, tx, resources } = mill(1);
    expect(await service.getById('center', 'owner')).toMatchObject({
      nextLevelCost: 1500,
      maxLevel: 25,
    });
    expect(await service.upgrade('center', 'owner', 2)).toMatchObject({
      goldSpent: 1500,
      upgradeTime: 90,
    });
    expect(resources.consumeMaterials).toHaveBeenCalledWith(tx, 'park', { wood: 10, stone: 10 });
    const { id, amount } = tx.transaction.create.mock.calls[0][0].data;
    expect(id).toEqual(expect.any(String));
    expect(amount).toBe(-1500);
    Object.assign(tx, { productionJob: { findUnique: jest.fn(async () => null) } });
    Object.assign(tx.transaction, { findMany: jest.fn(async () => [{ id, amount }]) });
    center.status = BuildingStatus.ACTIVE;
    center.completesAt = null;
    expect(await service.demolish('center', 'owner')).toMatchObject({ goldRefund: 2750 });
  });

  it('retains the previously paid generic price for older saves', async () => {
    const { service, tx } = mill(2);
    Object.assign(tx, { productionJob: { findUnique: jest.fn(async () => null) } });
    Object.assign(tx.transaction, { findMany: jest.fn(async () => []) });
    expect(await service.demolish('center', 'owner')).toMatchObject({ goldRefund: 5000 });
  });

  it('starts consuming metal at level ten, only after the first hero', async () => {
    const { service, tx, resources } = mill(9);
    const claim = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ claimedAt: new Date(AT) });
    Object.assign(tx.firstSynthesisJob, { findUnique: claim });
    await expect(service.upgrade('center', 'owner', 10)).rejects.toThrow('스테고케라톱스');
    expect(resources.consumeMaterials).not.toHaveBeenCalled();
    expect(tx.currency.updateMany).not.toHaveBeenCalled();
    expect(await service.upgrade('center', 'owner', 10)).toMatchObject({
      goldSpent: 15000,
      upgradeTime: 2700,
    });
    expect(resources.consumeMaterials).toHaveBeenCalledWith(tx, 'park', {
      wood: 48,
      stone: 48,
      metal: 10,
    });
  });

  it('keeps the final seven-day upgrade even with instant completion, and ends at 25', async () => {
    const { service, tx, center } = mill(24);
    Object.assign(tx.firstSynthesisJob, {
      findUnique: jest.fn().mockResolvedValue({ claimedAt: new Date(AT) }),
    });
    expect(await service.upgrade('center', 'owner', 25)).toMatchObject({
      goldSpent: 552000,
      upgradeTime: 604800,
    });
    await expect(service.instantComplete('center', 'owner')).rejects.toThrow('공사 시간');
    center.status = BuildingStatus.ACTIVE;
    center.completesAt = null;
    expect(await service.getById('center', 'owner')).toMatchObject({
      nextLevelCost: null,
      isMaxLevel: true,
    });
    await expect(service.upgrade('center', 'owner', 26)).rejects.toThrow('최대 레벨');
    expect(tx.currency.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('building placement and orientation', () => {
  function placementSetup() {
    const park = { ...world(), id: 'park', level: 6, userId: 'owner' };
    const bed = building('bed', 'decoration-flower-bed', 6, 6);
    const hybrid = building('hybrid', 'habitat-hybrid-zone', 13, 5);
    park.buildings.push(bed, hybrid);
    park.dinosaurs.push({
      ...dinosaur('hero', 'stegoceratops'),
      positionX: hybrid.positionX,
      positionY: hybrid.positionY,
    });

    const tx = {
      park: { findUnique: jest.fn(async () => park) },
      building: {
        findUnique: jest.fn(async ({ where: { id } }) => ({
          ...park.buildings.find((entry) => entry.id === id)!,
          park: { userId: park.userId },
        })),
        create: jest.fn(async ({ data }) => {
          const placed = {
            ...building('new-bed', data.typeId, data.positionX, data.positionY),
            ...data,
          };
          park.buildings.push(placed);
          return placed;
        }),
        update: jest.fn(
          async ({ where: { id }, data }: { where: { id: string }; data: Partial<Building> }) =>
            Object.assign(park.buildings.find((entry) => entry.id === id)!, data),
        ),
      },
      currency: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: jest.fn(async () => ({ gold: 4000 })),
      },
      transaction: { create: jest.fn() },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (run) => run(tx)),
    } as unknown as PrismaService;
    const operations = new ParkOperationsService(prisma);
    jest.spyOn(operations, 'settleInTransaction').mockResolvedValue({
      visitors: 0,
      gross: 0,
      rideGold: 0,
      resortGold: 0,
      maintenance: 0,
      offlineHours: 0,
      settledAt: new Date(AT),
      recoveryOpening: null,
    });
    const service = new BuildingService(prisma, operations, {} as ResourcesService);
    return { service, bed, tx, operations };
  }

  it.each([
    [5, 1],
    [19, 1],
    [20, 2],
    [34, 2],
    [35, 3],
    [50, 3],
  ])(
    'enforces the park Lv.%i limit of %i mills including an unfinished build',
    async (level, limit) => {
      const { service, tx } = placementSetup();
      const park = await tx.park.findUnique();
      park.level = level;
      for (let i = 1; i < limit; i++)
        park.buildings.push(building('mill-' + i, FEED_FACTORY_TYPE_ID, 3 * i, 1));
      expect(await service.construct('owner', FEED_FACTORY_TYPE_ID, 2, 10)).toMatchObject({
        goldSpent: 4000,
        constructionTime: 60,
        status: 'CONSTRUCTING',
      });
      await expect(service.construct('owner', FEED_FACTORY_TYPE_ID, 2, 14)).rejects.toThrow(
        limit === 3 ? '최대 3곳' : '파크 Lv.' + (limit === 1 ? 20 : 35),
      );
      expect(tx.currency.updateMany).toHaveBeenCalledTimes(1);
    },
  );

  it('saves the chosen orientation on construction and returns it on later reads', async () => {
    const { service } = placementSetup();
    await expect(
      service.construct('owner', 'decoration-flower-bed', 5, 6, true),
    ).resolves.toMatchObject({
      id: 'new-bed',
      positionX: 5,
      positionY: 6,
      isMirrored: true,
    });
    await expect(service.getById('new-bed', 'owner')).resolves.toMatchObject({ isMirrored: true });
  });

  it('preserves orientation for old move requests and honors both explicit values', async () => {
    const { service, bed, tx } = placementSetup();
    await expect(service.move(bed.id, 'owner', 7, 6, true)).resolves.toMatchObject({
      positionX: 7,
      positionY: 6,
      isMirrored: true,
    });
    await expect(service.move(bed.id, 'owner', 5, 6)).resolves.toMatchObject({
      positionX: 5,
      positionY: 6,
      isMirrored: true,
    });
    expect(tx.building.update).toHaveBeenLastCalledWith({
      where: { id: bed.id },
      data: { positionX: 5, positionY: 6 },
    });
    await expect(service.move(bed.id, 'owner', 5, 6, false)).resolves.toMatchObject({
      positionX: 5,
      positionY: 6,
      isMirrored: false,
    });
    await expect(service.move(bed.id, 'owner', 8, 8, true)).rejects.toThrow('겹치지 않는');
    await expect(service.move(bed.id, 'owner', 20, 0, true)).rejects.toThrow('겹치지 않는');
    expect(bed).toMatchObject({ positionX: 5, positionY: 6, isMirrored: false });
  });

  it('allows flipping an occupied habitat while protecting it from relocation', async () => {
    const { service } = placementSetup();
    await expect(service.move('hybrid', 'owner', 13, 5, true)).resolves.toMatchObject({
      positionX: 13,
      positionY: 5,
      isMirrored: true,
    });
    await expect(service.move('hybrid', 'owner', 14, 5, false)).rejects.toThrow('배치 대기');
  });

  it('keeps entrance orientation on the park entrance endpoint and delegates legacy moves', async () => {
    const { service, operations } = placementSetup();
    const moveEntrance = jest.spyOn(operations, 'moveEntrance').mockImplementation();
    await expect(service.move('gate', 'owner', 11, 16, true)).rejects.toThrow('입구 방향');
    await expect(service.construct('owner', 'operation-entrance-gate', 5, 6, true)).rejects.toThrow(
      '입구 방향',
    );
    expect(moveEntrance).not.toHaveBeenCalled();
    await expect(service.move('gate', 'owner', 11, 16)).resolves.toMatchObject({ id: 'gate' });
    expect(moveEntrance).toHaveBeenCalledWith('owner', 11, 16);
  });

  it('validates optional JSON booleans without coercing strings to true', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const [, , metatype] = Reflect.getMetadata(
      'design:paramtypes',
      BuildingController.prototype,
      'moveBuilding',
    );
    const positions = { positionX: 6, positionY: 6 };
    const dto = { type: 'body' as const, metatype };
    await expect(pipe.transform(positions, dto)).resolves.toMatchObject(positions);
    await expect(pipe.transform({ ...positions, isMirrored: true }, dto)).resolves.toMatchObject({
      isMirrored: true,
    });
    await expect(pipe.transform({ ...positions, isMirrored: false }, dto)).resolves.toMatchObject({
      isMirrored: false,
    });
    await expect(pipe.transform({ ...positions, isMirrored: 'false' }, dto)).rejects.toThrow(
      'Bad Request',
    );
    await expect(pipe.transform({ ...positions, isMirrored: null }, dto)).rejects.toThrow(
      'Bad Request',
    );
  });
});

describe('crescent bay resort construction', () => {
  function fixture() {
    const park = {
      ...world(),
      id: 'park',
      userId: 'owner',
      level: 15,
      harborService: { targetLevel: 3, completesAt: AT + 1 },
      leaderId: null,
      miraConstructionQueue: null,
    };
    const tx = {
      park: { findUnique: jest.fn(async () => park) },
      building: {
        create: jest.fn(async ({ data }) => {
          const placed = {
            ...building('resort', data.typeId, data.positionX, data.positionY),
            ...data,
          };
          park.buildings.push(placed);
          return placed;
        }),
      },
      currency: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: jest.fn(async () => ({ gold: 4000 })),
      },
      transaction: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (run) => run(tx)),
    } as unknown as PrismaService;
    const operations = new ParkOperationsService(prisma);
    jest.spyOn(operations, 'settleInTransaction').mockResolvedValue({
      visitors: 0,
      gross: 0,
      rideGold: 0,
      resortGold: 0,
      maintenance: 0,
      offlineHours: 0,
      settledAt: new Date(AT),
      recoveryOpening: null,
    });
    const resources = { consumeMaterials: jest.fn() };
    const service = new BuildingService(
      prisma,
      operations,
      resources as unknown as ResourcesService,
    );
    return { service, park, tx, resources };
  }

  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('waits for the harbor to finish before allowing the resort to start', async () => {
    const { service, tx, resources } = fixture();
    await expect(service.construct('owner', PARK_RESORT.buildingTypeId, 2, 2)).rejects.toThrow(
      '선착장 Lv.3 강화를 완료하면',
    );
    expect(tx.building.create).not.toHaveBeenCalled();
    expect(tx.currency.updateMany).not.toHaveBeenCalled();
    expect(resources.consumeMaterials).not.toHaveBeenCalled();
  });

  it('uses the owned 4×4 footprint, charges the quote once, and counts a resort under construction', async () => {
    const { service, park, tx, resources } = fixture();
    park.harborService.completesAt = AT;
    await expect(service.construct('owner', PARK_RESORT.buildingTypeId, 18, 18)).rejects.toThrow(
      '파크 안에서',
    );
    await expect(
      service.construct('owner', PARK_RESORT.buildingTypeId, 2, 2),
    ).resolves.toMatchObject({
      status: BuildingStatus.CONSTRUCTING,
      constructionTime: 600,
      completesAt: new Date(AT + 600_000),
      goldSpent: 6000,
      isMaxLevel: true,
    });
    expect(tx.currency.updateMany).toHaveBeenCalledWith({
      where: { userId: 'owner', gold: { gte: 6000 } },
      data: { gold: { decrement: 6000 } },
    });
    expect(resources.consumeMaterials).toHaveBeenCalledWith(tx, 'park', { wood: 80, stone: 60 });
    await expect(service.construct('owner', PARK_RESORT.buildingTypeId, 2, 10)).rejects.toThrow(
      '한 곳만',
    );
    expect(tx.building.create).toHaveBeenCalledTimes(1);
    expect(tx.currency.updateMany).toHaveBeenCalledTimes(1);
    expect(resources.consumeMaterials).toHaveBeenCalledTimes(1);
  });

  it('keeps a resort in place until its outstanding visits are over', async () => {
    const { service, center, tx } = setup();
    center.typeId = PARK_RESORT.buildingTypeId;
    Object.assign(center.park, { resortService: { checkouts: [AT + 60_000] } });
    await expect(service.demolish(center.id, 'owner')).rejects.toThrow('투숙객이 체크아웃한 뒤');
    expect(tx.building.delete).not.toHaveBeenCalled();
  });
});

describe('exhibit placement preview', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('requires Lv.20 and completed marine research in both placement and construction', async () => {
    const park = { ...world(), id: 'park', level: 19, technologyResearch: [] };
    const tx = {
      park: {
        findUniqueOrThrow: jest.fn(async () => park),
        findUnique: jest.fn(async () => park),
      },
      parkTechnologyResearch: { findFirst: jest.fn().mockResolvedValue(null) },
      currency: { updateMany: jest.fn() },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (run) => run(tx)),
    } as unknown as PrismaService;
    const operations = new ParkOperationsService(prisma);
    jest.spyOn(operations, 'settleInTransaction').mockResolvedValue({
      visitors: 0,
      gross: 0,
      rideGold: 0,
      resortGold: 0,
      maintenance: 0,
      offlineHours: 0,
      settledAt: new Date(AT),
      recoveryOpening: null,
    });
    const service = new BuildingService(prisma, operations, {} as ResourcesService);
    const preview = () =>
      service.getExhibitPlacementPreview('owner', MARINE_AQUARIUM_TYPE_ID, { x: 2, y: 2 });
    const construct = () => service.construct('owner', MARINE_AQUARIUM_TYPE_ID, 2, 2);
    await expect(preview()).resolves.toMatchObject({
      explanation: '파크 Lv.20부터 지을 수 있어요.',
    });
    await expect(construct()).rejects.toThrow('파크 Lv.20부터 지을 수 있어요.');
    park.level = 20;
    await expect(preview()).resolves.toMatchObject({
      explanation: '해양 생물 사육 Lv.1 연구를 먼저 완료하세요.',
    });
    await expect(construct()).rejects.toThrow('해양 생물 사육 Lv.1 연구를 먼저 완료하세요.');
    expect(tx.parkTechnologyResearch.findFirst).toHaveBeenCalledWith({
      where: {
        parkId: 'park',
        technologyId: 'care-marine',
        level: { gte: 1 },
        completesAt: { lte: new Date(AT) },
      },
      select: { level: true },
    });
    expect(tx.currency.updateMany).not.toHaveBeenCalled();
  });

  it('compares the same new habitat and dinosaur at two locations without applying either', async () => {
    const park = {
      ...world(),
      id: 'park',
      level: 6,
    };
    park.buildings.find(({ id }) => id === 'gate')!.level = 3;
    park.buildings.push(building('hybrid', 'habitat-hybrid-zone', 13, 5));
    park.dinosaurs.push(
      { ...dinosaur('hero', 'stegoceratops'), positionX: 13, positionY: 5 },
      { ...dinosaur('trike', 'triceratops'), isInPark: false },
    );
    const prisma = {
      park: { findUniqueOrThrow: jest.fn(async () => park) },
    } as unknown as PrismaService;
    const service = new BuildingService(
      prisma,
      new ParkOperationsService(prisma),
      {} as ResourcesService,
    );
    const connected = await service.getExhibitPlacementPreview(
      'owner',
      'habitat-grassland',
      { x: 5, y: 4 },
      'trike',
    );
    expect(connected.current).toMatchObject({
      exhibitCount: 2,
      occupancyCapacity: 44,
      visitorsPerMinute: 22,
    });
    expect(connected.proposed).toMatchObject({
      exhibitCount: 3,
      occupancyCapacity: 64,
      visitorsPerMinute: 32,
    });
    const blocked = await service.getExhibitPlacementPreview(
      'owner',
      'habitat-grassland',
      { x: 11, y: 13 },
      'trike',
    );
    expect(blocked.current).toEqual(connected.current);
    expect(blocked.proposed).toMatchObject({
      exhibitCount: 0,
      occupancyCapacity: 0,
      visitorsPerMinute: 0,
    });
    expect(blocked.explanation).toContain('관람길이 닿지 않아요');

    const empty = await service.getExhibitPlacementPreview('owner', 'habitat-grassland', {
      x: 5,
      y: 4,
    });
    expect(empty.proposed).toEqual(connected.current);
    expect(park.buildings).toHaveLength(3);
    expect(park.dinosaurs.find(({ id }) => id === 'trike')?.isInPark).toBe(false);
  });

  it('forecasts a compatible experimental carnivore in a planned exhibit and checks its safety', async () => {
    const park = { ...world(), id: 'park', level: 15 };
    park.buildings.push(building('platform', 'visitor-viewing-platform', 12, 10));
    const design = getExperimentalHybridDesign(
      getDinosaurById('iguanodon')!,
      getDinosaurById('dilophosaurus')!,
      'balanced',
      Rarity.EPIC,
      false,
    )!;
    const species = { ...design.species, id: 'experimental-carnivore' };
    park.dinosaurs.push({
      ...dinosaur('candidate', species.id),
      hybridSpecies: {
        species,
        parentSpeciesIds: design.parentSpeciesIds,
        focus: design.focus,
        artwork: null,
      } as unknown as Dinosaur['hybridSpecies'],
      isInPark: false,
    });
    const prisma = {
      park: { findUniqueOrThrow: jest.fn(async () => park) },
    } as unknown as PrismaService;
    const service = new BuildingService(
      prisma,
      new ParkOperationsService(prisma),
      {} as ResourcesService,
    );
    const tile = { x: 14, y: 9 };
    await expect(
      service.getExhibitPlacementPreview('owner', 'habitat-carnivore', tile, 'candidate'),
    ).resolves.toMatchObject({ proposed: null, explanation: expect.stringContaining('보안센터') });

    park.buildings.push(building('center', SECURITY_CENTER_TYPE_ID, 14, 13));
    await expect(
      service.getExhibitPlacementPreview('owner', 'habitat-carnivore', tile, 'candidate'),
    ).resolves.toMatchObject({
      current: { exhibitCount: 1, occupancyCapacity: 24 },
      proposed: { exhibitCount: 2, occupancyCapacity: 44 },
      welfare: { status: 'allowed' },
    });
  });
});
