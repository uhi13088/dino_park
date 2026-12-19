import { SECURITY_CENTER_TYPE_ID } from '@dino-park/game-data';
import { getIslandParcelCatalog, getParkBranchRoads, PARK_ADMISSION } from '@dino-park/shared';
import type { Building } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { BuildingService } from '../building/building.service';
import { DinosaurService } from '../dinosaur/dinosaur.service';
import type { ResourcesService } from '../resources/resources.service';
import { ParkOperationsService } from './park-operations.service';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import {
  admissionAtTile,
  admissionSnapshot,
  authoredRoadReservedTiles,
  entranceSides,
  sameParkArea,
} from './park-admission.logic';
import { branchExhibits } from './park-branch-exhibits';
import { newBranch } from './park-branch-state';

const adjacent = 'crescent-v2:20:14';
const remote = 'crescent-v2:28:14';
const road = getParkBranchRoads(
  [{ x: 0, y: 0, width: 20, height: 20 }],
  getIslandParcelCatalog(),
).get(remote)!;
const approach = [
  { x: 29, y: 14 },
  { x: 30, y: 14 },
];
const resident = { ...dinosaur('second'), positionX: 32, positionY: 15 };

function fixture() {
  const park = world();
  park.level = 25;
  const main = admissionSnapshot(park, AT);
  const branch = newBranch(remote, road);
  park.harborService = { branch };
  park.islandParcelIds = [remote];
  park.roadLayout = [...main.pathTiles, ...approach];
  park.buildings.push(building('remote', 'habitat-grassland', 31, 14));
  park.dinosaurs.push({ ...resident });
  return { park, main, branch };
}

describe('branch exhibits', () => {
  it('previews the new park independently of its opening or transport, with no duplicate base demand', () => {
    const { park, main, branch } = fixture();
    const preview = branchExhibits(park, branch, AT);
    expect(preview).toMatchObject({
      exhibitIds: ['remote'],
      speciesByExhibit: { remote: ['parasaurolophus'] },
      walkSeconds: { remote: 10 }, // Two 5-second path segments, excluding the booth tile.
      capacity: PARK_ADMISSION.baseCapacity,
    });
    expect(preview.demandPerMinute).toBeGreaterThan(0);
    expect(preview.demandPerMinute).toBeLessThan(main.demand);
    expect(admissionAtTile(park, AT, branch.gate).admittingVisitors).toBe(false);
    branch.open = true;
    branch.vehicle = 'bus';
    branch.guests.push({ enterAt: AT, leavesAt: AT + 5000, returnAt: AT + 8000, paid: true });
    expect(branchExhibits(park, branch, AT)).toEqual(preview);
    expect(admissionAtTile(park, AT, branch.gate)).toMatchObject({
      admittingVisitors: true,
      branchVisitors: 1,
    });
    expect(admissionAtTile(park, AT + 5000, branch.gate).branchVisitors).toBe(0);
    const snapshot = admissionSnapshot(park, AT);
    expect(snapshot.exhibitedDinosaurIds).toEqual(['para']);
    expect(snapshot.connectedHabitatIds).toEqual(['grass']);
    expect(snapshot.demand).toBe(main.demand);
    expect(snapshot.occupancyCapacity).toBe(main.occupancyCapacity);
    expect(snapshot.visitorPaths.has('remote')).toBe(false);
    expect(snapshot.pathTiles).toContainEqual(branch.gate);
    expect(authoredRoadReservedTiles(park, AT)).toContainEqual(branch.road.start);
    expect(snapshot.roadBlockedTiles).not.toContainEqual(branch.road.start);
  });

  it('requires a continuous authored walk from the automatic booth, even on legacy road saves', () => {
    const { park, branch } = fixture();
    for (const roadLayout of [null, [], [approach[1]], [approach[0]]]) {
      park.roadLayout = roadLayout;
      expect(branchExhibits(park, branch, AT)).toMatchObject({
        capacity: 0,
        demandPerMinute: 0,
        exhibitIds: [],
      });
      expect(authoredRoadReservedTiles(park, AT)).toContainEqual(branch.gate);
    }
    park.roadLayout = approach;
    expect(branchExhibits(park, branch, AT).exhibitIds).toEqual(['remote']);
    park.dinosaurs[1].isInPark = false;
    expect(branchExhibits(park, branch, AT).exhibitIds).toEqual([]);
    park.dinosaurs[1].isInPark = true;
    park.buildings[2].status = 'CONSTRUCTING';
    park.buildings[2].completesAt = new Date(AT + 1000);
    expect(branchExhibits(park, branch, AT).exhibitIds).toEqual([]);
    expect(branchExhibits(park, branch, AT + 1000).exhibitIds).toEqual(['remote']);
  });

  it('keeps the parks separated when a newly purchased plot touches both road networks', () => {
    const { park, branch, main } = fixture();
    park.islandParcelIds!.push(adjacent);
    park.roadLayout = [
      ...main.pathTiles,
      ...Array.from({ length: 17 }, (_, i) => ({ x: 13 + i, y: 15 })),
      ...approach,
    ];
    const mainSnapshot = admissionSnapshot(park, AT);
    const local = admissionAtTile(park, AT, branch.gate);
    expect(mainSnapshot.connectedHabitatIds).toEqual(['grass']);
    expect(local.connectedHabitatIds).toEqual(['remote']);
    expect(mainSnapshot.connectedRoadTiles).toContainEqual({ x: 27, y: 15 });
    expect(mainSnapshot.connectedRoadTiles).not.toContainEqual({ x: 28, y: 15 });
    expect(mainSnapshot.pathEdges.every(({ from, to }) => sameParkArea(park, [from, to]))).toBe(
      true,
    );
    expect(entranceSides(building('moved', PARK_ADMISSION.entranceTypeId, 32, 16), park)).toEqual(
      [],
    );
    expect(
      sameParkArea(park, [
        { x: 27, y: 18 },
        { x: 28, y: 18 },
      ]),
    ).toBe(false);
    expect(authoredRoadReservedTiles(park, AT)).toEqual(expect.arrayContaining(road.tiles));
    expect(mainSnapshot.roadBlockedTiles).toEqual(expect.arrayContaining(road.tiles));
  });

  it('counts only safe exhibits and uses the existing capacity increment for each additional one', () => {
    const { park, branch } = fixture();
    const before = branchExhibits(park, branch, AT);
    park.buildings.push(building('third', 'habitat-grassland', 31, 17));
    park.roadLayout = [...approach, { x: 30, y: 15 }, { x: 30, y: 16 }, { x: 30, y: 17 }];
    park.dinosaurs.push({ ...dinosaur('third'), positionX: 32, positionY: 18 });
    const both = branchExhibits(park, branch, AT);
    expect(both.capacity).toBe(before.capacity + PARK_ADMISSION.additionalExhibitCapacity);
    expect(both.exhibitIds).toEqual(['remote', 'third']);
    park.dinosaurs.push({ ...dinosaur('overlap'), positionX: 32, positionY: 18 });
    expect(branchExhibits(park, branch, AT)).toEqual(before);
  });

  it('checks dangerous residents against the same security coverage as the main park', () => {
    const { park, branch } = fixture();
    park.buildings[2].typeId = 'habitat-desert';
    park.dinosaurs[1].speciesId = 'coelophysis';
    expect(branchExhibits(park, branch, AT).capacity).toBe(0);
    park.buildings.push(building('security', SECURITY_CENTER_TYPE_ID, 3, 4));
    expect(branchExhibits(park, branch, AT).exhibitIds).toEqual(['remote']);
  });

  it('charges the same upkeep and security discount once in either location', () => {
    const { park, branch } = fixture();
    const center = { ...building('security', SECURITY_CENTER_TYPE_ID, 3, 4), level: 2 };
    park.buildings[2].typeId = 'habitat-desert';
    park.buildings.push(center);
    park.dinosaurs[1].speciesId = 'coelophysis';
    const comparison = world();
    comparison.level = park.level;
    comparison.buildings.push(center, building('remote', 'habitat-desert', 4, 8));
    comparison.dinosaurs.push({ ...park.dinosaurs[1], positionX: 4, positionY: 8 });
    const normal = admissionSnapshot(comparison, AT).hourlyMaintenance;
    expect(admissionSnapshot(park, AT).hourlyMaintenance).toBeCloseTo(normal);
    branch.open = true;
    branch.vehicle = 'jeep';
    expect(admissionSnapshot(park, AT).hourlyMaintenance).toBeCloseTo(normal);
    park.roadLayout = [];
    expect(admissionSnapshot(park, AT).hourlyMaintenance).toBeGreaterThan(normal);
  });
});

it('edits the walk, builds and places a real resident before opening the new site', async () => {
  const { park, branch, main } = fixture();
  const save = {
    ...park,
    id: 'park',
    roadLayout: main.pathTiles,
    buildings: park.buildings.slice(0, 2),
  };
  const candidate = save.dinosaurs[1];
  candidate.isInPark = false;
  const db = {
    park: {
      findUnique: async () => save,
      findUniqueOrThrow: async () => save,
      update: async ({ data }: { data: object }) => Object.assign(save, data),
    },
    building: {
      create: async ({ data }: { data: Building }) => {
        const created = {
          ...building('site', data.typeId, data.positionX, data.positionY),
          ...data,
        };
        save.buildings.push(created);
        return created;
      },
      findMany: async () => save.buildings,
    },
    dinosaur: {
      findUnique: async () => candidate,
      findMany: async () => save.dinosaurs.filter((d) => d.isInPark),
      update: async ({ data }: { data: object }) => Object.assign(candidate, data),
    },
    greatFigureActivity: { createMany: jest.fn() },
    currency: {
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ gold: 30000 }),
    },
    transaction: { create: jest.fn() },
  };
  const store = {
    ...db,
    $transaction: async (run: (tx: typeof db) => unknown) => run(db),
  } as unknown as PrismaService;
  const ops = new ParkOperationsService(store);
  let now = AT;
  Object.assign(ops, {
    settleInTransaction: async () => ({ settledAt: new Date(now) }),
    readOperationsInTransaction: async () => ({}),
  });
  const builds = new BuildingService(store, ops, {} as ResourcesService);
  const dinosaurs = new DinosaurService(store, ops);
  await expect(ops.editRoads('u', { add: [], remove: [branch.gate] })).rejects.toThrow('매표소');
  await ops.editRoads('u', { add: approach, remove: [] });
  expect(ops.positionFree(save, null, 28, 14)).toBe(false);
  expect(ops.positionFree(save, null, 19, 14)).toBe(false);
  const result = await builds.construct('u', 'habitat-grassland', 31, 14);
  now = result.completesAt!.getTime();
  save.buildings[2].status = 'ACTIVE';
  expect(branchExhibits(save, branch, now).capacity).toBe(0);
  await expect(dinosaurs.placeInPark('second', 'u', 29, 14)).rejects.toThrow('관람길');
  await expect(dinosaurs.placeInPark('second', 'u', 32, 15)).resolves.toMatchObject({
    isInPark: true,
  });
  expect(branchExhibits(save, branch, now).exhibitIds).toEqual(['site']);
  expect(admissionSnapshot(save, now).exhibitedDinosaurIds).toEqual(['para']);
  await ops.editRoads('u', { add: [], remove: [approach[0]] });
  expect(branchExhibits(save, branch, now).capacity).toBe(0);
});
