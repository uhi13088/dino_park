import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Building } from '@prisma/client';
import {
  MARINE_AQUARIUM_TYPE_ID,
  getDinosaurById,
  getExperimentalHybridDesign,
} from '@dino-park/game-data';
import { Rarity, habitatExpansionGold } from '@dino-park/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ResourcesService } from '../resources/resources.service';
import { habitatPlacementWelfare } from '../dinosaur/dinosaur-welfare-placement.logic';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import { admissionSnapshot, contains, footprint } from './park-admission.logic';
import { ParkHabitatExpansionService } from './park-habitat-expansion.service';
import { type ParkOperationsService } from './park-operations.service';

const topRow = [
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 2, y: -1 },
];
const rightRow = [-1, 0, 1, 2].map((y) => ({ x: 3, y }));

function fixture() {
  const park = {
    ...world(),
    id: 'park',
    level: 10,
    habitatExpansion: null as unknown,
    fenceLayout: null as unknown,
    visitorDepartures: [],
  };
  let gold = 20_000;
  const tx = {
    park: {
      findUniqueOrThrow: jest.fn(async () => park),
      update: jest.fn(async ({ data }) => Object.assign(park, data)),
    },
    building: {
      update: jest.fn(async ({ where, data }) =>
        Object.assign(park.buildings.find(({ id }) => id === where.id)!, data),
      ),
    },
    currency: { findUniqueOrThrow: jest.fn(async () => ({ gold })) },
    parkGrowthClaim: { findMany: jest.fn(async () => []), createMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn(async (work) => work(tx)),
  };
  const operations = {
    settleInTransaction: jest.fn(async () => ({ settledAt: new Date(AT) })),
  };
  const resources = {
    spendGold: jest.fn(async (_tx: unknown, _userId: string, amount: number) => {
      gold -= amount;
    }),
  };
  const service = new ParkHabitatExpansionService(
    prisma as unknown as PrismaService,
    operations as unknown as ParkOperationsService,
    resources as unknown as ResourcesService,
  );
  return { park, service, resources, operations, tx };
}

describe('modular habitat expansion', () => {
  it('charges only the nine added water tiles and gives a giant hybrid adequate space', async () => {
    const { park, service, resources } = fixture();
    const design = getExperimentalHybridDesign(
      getDinosaurById('quetzalcoatlus')!,
      getDinosaurById('mosasaurus')!,
      'balanced',
      Rarity.EPIC,
      false,
    )!;
    const species = { ...design.species, id: 'hybrid-aquatic' };
    park.level = 30;
    const aquarium = { ...building('tank', MARINE_AQUARIUM_TYPE_ID, 8, 8), level: 15 };
    park.buildings[0] = aquarium;
    park.dinosaurs[0] = {
      ...dinosaur('aquatic', species.id),
      hybridSpecies: JSON.parse(
        JSON.stringify({
          species,
          parentSpeciesIds: design.parentSpeciesIds,
          focus: design.focus,
          artwork: null,
          affinity: { flight: 30, water: 70 },
        }),
      ),
    };
    const initial = await service.get('user', 'tank');
    expect(initial).toMatchObject({
      availableArea: 16,
      minimumArea: 16,
      adequateArea: 25,
      welfare: {
        status: 'warning',
        issues: [{ code: 'adequate-space', environment: 'water', amount: 9 }],
      },
    });
    const extraTiles = [
      ...[-1, 0, 1, 2, 3].map((x) => ({ x, y: -1 })),
      ...[0, 1, 2, 3].map((y) => ({ x: -1, y })),
    ];
    const result = await service.save('user', 'tank', {
      revision: 0,
      extraTiles,
      quotedGold: 9800,
    });
    expect(result).toMatchObject({
      availableArea: 25,
      minimumArea: 16,
      adequateArea: 25,
      paidTiles: 9,
      gold: 10200,
      welfare: { status: 'allowed', occupants: [{ dinosaurId: 'aquatic', targetStress: 0 }] },
    });
    expect(resources.spendGold).toHaveBeenCalledTimes(1);
    expect(admissionSnapshot(park, AT).roadBlockedTiles).toContainEqual({ x: 7, y: 7 });
    expect(footprint(aquarium)).toHaveLength(25);
  });

  it('prices the three bands and combines permanent credit with a second same-type habitat', async () => {
    const { service, park, resources } = fixture();
    park.buildings.push(
      building('another', 'habitat-grassland', 15, 4),
      building('forest', 'habitat-forest', 2, 4),
    );
    expect(habitatExpansionGold(0, 7)).toBe(6600);
    expect(habitatExpansionGold(7, 8)).toBe(1600);
    const starting = await service.get('user', 'grass');
    expect(starting).toMatchObject({ revision: 0, extraTiles: [], availableArea: 9, paidTiles: 0 });
    const first = { revision: 0, extraTiles: topRow, quotedGold: 1800 };
    const expanded = await service.save('user', 'grass', first);
    expect(expanded).toMatchObject({ revision: 1, paidTiles: 3, usedTiles: 3, gold: 18200 });
    expect(expanded.admissionAfter.capacity).toBe(starting.admissionBefore.capacity);
    await service.save('user', 'grass', first);
    expect(resources.spendGold).toHaveBeenCalledTimes(1);
    await expect(
      service.save('user', 'grass', { revision: 0, extraTiles: [], quotedGold: 0 }),
    ).rejects.toThrow(ConflictException);

    const shrunk = await service.save('user', 'grass', {
      revision: 1,
      extraTiles: topRow.slice(0, 1),
      quotedGold: 0,
    });
    expect(shrunk).toMatchObject({ revision: 2, paidTiles: 3, usedTiles: 1, gold: 18200 });
    expect((await service.get('user', 'forest')).paidTiles).toBe(0);
    const reused = await service.save('user', 'another', {
      revision: 2,
      extraTiles: topRow.slice(0, 2),
      quotedGold: 0,
    });
    expect(reused).toMatchObject({ revision: 3, paidTiles: 3, usedTiles: 3, gold: 18200 });
    expect(resources.spendGold).toHaveBeenCalledTimes(1);
  });

  it('reserves the added tiles for movement and route blocking and shows real welfare improvements', async () => {
    const { service, park } = fixture();
    park.dinosaurs[0] = dinosaur('edmont', 'edmontosaurus');
    const initial = await service.save('user', 'grass', {
      revision: 0,
      extraTiles: topRow,
      quotedGold: 1800,
    });
    const second = { ...dinosaur('second', 'edmontosaurus'), positionX: 8, positionY: 7 };
    park.dinosaurs.push(second);
    const habitat = park.buildings.find(({ id }) => id === 'grass')!;
    expect(contains(habitat, { x: 8, y: 7 })).toBe(true);
    expect(admissionSnapshot(park, AT).roadBlockedTiles).toContainEqual({ x: 8, y: 7 });
    expect(habitatPlacementWelfare(habitat, park.dinosaurs, second, AT)).toMatchObject({
      status: 'warning',
      occupants: [{ targetStress: 15, missingCompanions: 0 }],
    });
    const fourByFour = await service.get('user', 'grass', {
      revision: initial.revision,
      extraTiles: [...topRow, ...rightRow],
    });
    expect(fourByFour).toMatchObject({
      priceGold: 4800,
      availableArea: 16,
      minimumArea: 10,
      adequateArea: 16,
      issues: [],
      welfare: { status: 'allowed', occupants: [{ targetStress: 0 }] },
    });
    expect(fourByFour.admissionAfter.capacity).toBe(fourByFour.admissionBefore.capacity);
    const moved: Building = { ...habitat, positionX: 5, positionY: 5 };
    expect(footprint(moved)).toContainEqual({ x: 5, y: 4 });
    expect(contains(moved, { x: 8, y: 7 })).toBe(false);
    await expect(
      service.save('user', 'grass', { revision: 1, extraTiles: [], quotedGold: 0 }),
    ).rejects.toThrow('줄일 칸에 공룡이 있어요.');

    park.dinosaurs[1].positionY = 8;
    await expect(
      service.save('user', 'grass', { revision: 1, extraTiles: [], quotedGold: 0 }),
    ).rejects.toThrow('최소 공간');
  });

  it('rejects foreign, locked, disconnected, hollow and occupied layouts with no debit', async () => {
    const { service, park, resources } = fixture();
    await expect(service.get('user', 'foreign')).rejects.toThrow('내 서식지');
    park.level = 9;
    expect(
      (await service.get('user', 'grass', { revision: 0, extraTiles: topRow })).issues[0],
    ).toContain('Lv.10');
    park.level = 10;
    park.roadLayout = [{ x: 8, y: 7 }];
    const blocked = await service.get('user', 'grass', { revision: 0, extraTiles: topRow });
    expect(blocked.issues[0]).toContain('관람길');
    await expect(
      service.save('user', 'grass', { revision: 0, extraTiles: topRow, quotedGold: 1800 }),
    ).rejects.toThrow(BadRequestException);
    const disconnected = await service.get('user', 'grass', {
      revision: 0,
      extraTiles: [{ x: -1, y: -1 }],
    });
    expect(disconnected.issues[0]).toContain('변에 닿는 칸');
    const hole = [
      { x: 3, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 1 },
      { x: 4, y: 2 },
      { x: 3, y: 2 },
    ];
    expect(
      (await service.get('user', 'grass', { revision: 0, extraTiles: hole })).issues[0],
    ).toContain('둘러싸인 빈 칸');
    expect(resources.spendGold).not.toHaveBeenCalled();
  });
});
