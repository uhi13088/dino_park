import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import {
  AVIARY_ID,
  AVIARY_STAGES,
  GOLD_VAULT_ID,
  RESEARCH_LAB_ID,
  RESEARCH_STORAGE_ID,
  SECURITY_CENTER_TYPE_ID,
  exhibitFacilityPlan,
  nextAviaryShapes,
} from '@dino-park/game-data';
import { PrismaService } from '../src/prisma/prisma.service';
import { BuildingService } from '../src/modules/building/building.service';
import { DinosaurService } from '../src/modules/dinosaur/dinosaur.service';
import { ParkHabitatExpansionService } from '../src/modules/park/park-habitat-expansion.service';
import { ParkOperationsService } from '../src/modules/park/park-operations.service';
import { ResearchService } from '../src/modules/research/research.service';
import { ResourcesService } from '../src/modules/resources/resources.service';

// Set RESEARCH_TEST_DATABASE_URL to a disposable PostgreSQL database containing the game schema.
const database = process.env.RESEARCH_TEST_DATABASE_URL;
(database ? describe : describe.skip)('Giant pterosaur exhibit', () => {
  const userId = randomUUID();
  const parkId = randomUUID();
  const labId = randomUUID();
  const [giant, second, ...flock] = Array.from({ length: 5 }, () => randomUUID());
  let prisma: PrismaService;
  let operations: ParkOperationsService;
  let buildings: BuildingService;
  let animals: DinosaurService;
  let expansion: ParkHabitatExpansionService;
  let research: ResearchService;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: database }) as unknown as PrismaService;
    operations = new ParkOperationsService(prisma);
    const resources = new ResourcesService(prisma, operations);
    buildings = new BuildingService(prisma, operations, resources);
    research = new ResearchService(prisma, operations, resources);
    animals = new DinosaurService(prisma, operations, resources);
    expansion = new ParkHabitatExpansionService(prisma, operations, resources);
    // Start from a funded developed park. Purchases, construction, placement,
    // upgrades and settlement below all use their actual service methods.
    const at = new Date(Date.now() - 60_000);
    await prisma.user.create({
      data: {
        id: userId,
        tossId: userId,
        nickname: '거대 익룡 전시 검증',
        currency: { create: { gold: 20_000_000 } },
        park: {
          create: {
            id: parkId,
            level: 50,
            admissionCareCompleted: true,
            firstSynthesis: { create: { labId, parentIds: [], readyAt: at, claimedAt: at } },
            buildings: {
              create: [
                { id: labId, typeId: RESEARCH_LAB_ID, level: 25, positionX: 16, positionY: 1 },
                { typeId: GOLD_VAULT_ID, level: 25, positionX: 16, positionY: 4 },
                { typeId: RESEARCH_STORAGE_ID, level: 25, positionX: 16, positionY: 7 },
              ],
            },
            resourceInventory: {
              create: ['wood', 'stone', 'metal'].map((material) => ({
                material,
                amount: 4500,
                quality: 0,
              })),
            },
            technologyResearch: {
              create: [
                { technologyId: 'care-incubation', level: 2 },
                { technologyId: 'care-upkeep', level: 1 },
                { technologyId: 'ops-engineering', level: 3 },
              ].map((rank) => ({ ...rank, startedAt: at, completesAt: at })),
            },
            dinosaurs: {
              create: [giant, second, ...flock].map((id, i) => ({
                id,
                speciesId: i < 2 ? 'quetzalcoatlus' : 'pterodactylus',
                positionX: 0,
                positionY: 0,
                isInPark: false,
              })),
            },
          },
        },
      },
    });
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'performance',
        'queueMicrotask',
        'hrtime',
      ],
    });
  });
  afterAll(async () => {
    jest.useRealTimers();
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  async function study(technologyId: string, level: number) {
    const state = await research.start(userId, technologyId, level);
    const job = state.queue.jobs[0];
    expect(job).toMatchObject({ technologyId, level });
    jest.setSystemTime(new Date(job.completesAt));
    expect(
      (await research.getState(userId)).technologies.find((t) => t.id === technologyId)
        ?.completedLevel,
    ).toBe(level);
  }
  async function complete(id: string) {
    const { completesAt } = await prisma.building.findUniqueOrThrow({ where: { id } });
    jest.setSystemTime(completesAt!);
    expect((await buildings.checkCompletion(id, userId)).completed).toBe(true);
  }
  async function upgrade(id: string, typeId: string, level: number) {
    const plan = exhibitFacilityPlan(typeId, level)!;
    const before = await research.getState(userId);
    const bill = await buildings.upgrade(id, userId, level);
    expect(bill.goldSpent).toBe(plan.gold);
    const after = await research.getState(userId);
    expect(before.gold - after.gold).toBe(plan.gold);
    for (const key of ['wood', 'stone', 'metal'] as const)
      expect(before.stock[key] - after.stock[key]).toBe(plan.materials[key] ?? 0);
  }

  it('builds and expands through all five stages and admits a real giant only with space, research, and security', async () => {
    const buildDome = () => buildings.construct(userId, AVIARY_ID, 1, 1);
    await expect(buildDome()).rejects.toThrow('익룡 사육');
    await study('care-aerial', 1);
    const dome = await buildDome();
    expect(dome.goldSpent).toBe(30000);
    await complete(dome.id);
    const center = await buildings.construct(userId, SECURITY_CENTER_TYPE_ID, 16, 10);
    expect(center.goldSpent).toBe(8000);
    await complete(center.id);
    const starter = await expansion.get(userId, dome.id);
    expect(starter).toMatchObject({ extraTiles: [], availableArea: 5 });
    const skip = nextAviaryShapes(nextAviaryShapes([])[0])[0];
    await expect(
      expansion.save(userId, dome.id, {
        revision: starter.revision,
        extraTiles: skip,
        quotedGold: 0,
      }),
    ).rejects.toThrow('다음 단계');
    const place = (id = giant, x = 2, y = 2) => animals.placeInPark(id, userId, x, y);
    await expect(place()).rejects.toThrow('Lv.15');
    for (let level = 2; level <= 15; level++) {
      await upgrade(dome.id, AVIARY_ID, level);
      if (level === 15) await expect(place()).rejects.toThrow('Lv.15');
      await complete(dome.id);
    }
    await expect(place()).rejects.toThrow('거대종 사육 Lv.3');
    for (let level = 1; level <= 3; level++) await study('care-giant', level);
    const prices: number[] = [];
    for (const stage of AVIARY_STAGES.slice(1)) {
      await expect(place()).rejects.toThrow('5단계');
      const current = await expansion.get(userId, dome.id);
      const extraTiles = nextAviaryShapes(current.extraTiles)[0];
      const draft = { revision: current.revision, extraTiles };
      const preview = await expansion.get(userId, dome.id, draft);
      expect(preview.issues).toEqual([]);
      const request = { ...draft, quotedGold: preview.priceGold };
      const updated = await expansion.save(userId, dome.id, request);
      prices.push(preview.priceGold);
      expect(updated.availableArea).toBe(stage.flightPoints);
      expect(updated.extraTiles).toHaveLength(stage.width * stage.height - 16);
      const repeated = await expansion.save(userId, dome.id, request);
      expect(repeated.gold).toBe(current.gold - preview.priceGold);
    }
    expect(prices).toEqual([27400, 44800, 57600, 153600]);
    const preview = await animals.getExhibitPlacementPreview(userId, giant, { x: 13, y: 13 });
    expect(preview.welfare?.status).toBe('allowed');
    await place(giant, 13, 13);
    expect(await prisma.dinosaur.findUniqueOrThrow({ where: { id: giant } })).toMatchObject({
      isInPark: true,
      positionX: 13,
      positionY: 13,
    });
    await expect(place(second, 12, 12)).rejects.toThrow('1마리');
    await place(flock[0], 11, 11);
    await place(flock[1], 10, 10);
    const fourth = () => place(flock[2], 9, 9);
    await expect(fourth()).rejects.toThrow('보안');
    await upgrade(center.id, SECURITY_CENTER_TYPE_ID, 2);
    await complete(center.id);
    await expect(fourth()).rejects.toThrow('보안');
    await upgrade(center.id, SECURITY_CENTER_TYPE_ID, 3);
    await expect(fourth()).rejects.toThrow('보안');
    await complete(center.id);
    await fourth();
    expect(await prisma.dinosaur.count({ where: { parkId, isInPark: true } })).toBe(4);
    const gate = await buildings.construct(userId, 'operation-entrance-gate', 8, 16);
    await complete(gate.id);
    const opened = await operations.setOpen(userId, true);
    expect(opened.entrance?.connected).toBe(true);
    expect(opened.security).toEqual({ used: 4, capacity: 4 });
    expect(opened.admission.exhibits[0].dinosaurIds).toContain(giant);
    jest.setSystemTime(Date.now() + 60_000);
    const seen = await operations.getOperations(userId);
    expect(seen.totalVisitors).toBeGreaterThan(0);
    expect(seen.totalAdmissionGold).toBe(seen.totalVisitors * 3);
    expect(seen.admission.exhibits[0].visitors).toBeGreaterThan(0);
    await expect(buildings.demolish(center.id, userId)).rejects.toThrow();
    await expect(buildings.demolish(dome.id, userId)).rejects.toThrow();
  }, 60000);
});
