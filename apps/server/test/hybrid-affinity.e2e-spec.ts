import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  RESEARCH_LAB_ID,
  SECURITY_CENTER_TYPE_ID,
  GOLD_VAULT_ID,
  RESEARCH_STORAGE_ID,
} from '@dino-park/game-data';
import {
  Rarity,
  MaterialQuality,
  ResearchMaterial,
  type ExperimentalHybridStart,
} from '@dino-park/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { ParkOperationsService } from '../src/modules/park/park-operations.service';
import { ResourcesService } from '../src/modules/resources/resources.service';
import { DinosaurService } from '../src/modules/dinosaur/dinosaur.service';
import { DinosaurCodexService } from '../src/modules/dinosaur/dinosaur-codex.service';
import { BuildingService } from '../src/modules/building/building.service';
import { ExperimentalHybridService } from '../src/modules/experimental-hybrid/experimental-hybrid.service';
import { ExperimentalHybridMarketService } from '../src/modules/experimental-hybrid/experimental-hybrid-market.service';
import { ExperimentalHybridArtWorker } from '../src/modules/experimental-hybrid/experimental-hybrid-art-worker';
import { ExperimentalHybridProviderError } from '../src/modules/experimental-hybrid/experimental-hybrid-art.service';
import { installHybridModel } from '../src/modules/experimental-hybrid/experimental-hybrid-model';
import { admissionSnapshot } from '../src/modules/park/park-admission.logic';

// Control only the rolls. The same service runs the success check and records the cost.
let mockDraw = 0.35;
jest.mock('node:crypto', () => ({
  ...jest.requireActual('node:crypto'),
  randomInt: (limit: number) => Math.floor(mockDraw * limit),
}));
const database = process.env.RESEARCH_TEST_DATABASE_URL;
(database ? describe : describe.skip)('Mixed-environment experimental synthesis', () => {
  const userId = randomUUID(),
    parkId = randomUUID(),
    labId = randomUUID(),
    poolId = randomUUID();
  const flight = { x: 2, y: 2 },
    water = { x: 9, y: 2 };
  const input: ExperimentalHybridStart = {
    requestId: randomUUID(),
    parentIds: [randomUUID(), randomUUID()],
    focus: 'balanced',
    tier: Rarity.EPIC,
    guidance: { environment: 'flight', quality: MaterialQuality.HIGH },
  };
  let prisma: PrismaService;
  let hybrid: ExperimentalHybridService;
  let animals: DinosaurService;
  let buildings: BuildingService;
  const testLineages = new Set<string>();
  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: database }) as unknown as PrismaService;
    const operations = new ParkOperationsService(prisma);
    const resources = new ResourcesService(prisma, operations);
    buildings = new BuildingService(prisma, operations, resources);
    animals = new DinosaurService(prisma, operations, resources);
    hybrid = new ExperimentalHybridService(
      prisma,
      operations,
      { enabled: true } as never,
      { wake: jest.fn() } as never,
      new ExperimentalHybridMarketService(prisma, operations),
    );
    const at = new Date(Date.now() - 60000);
    await prisma.user.create({
      data: {
        id: userId,
        tossId: userId,
        nickname: '환경 적응 검증',
        currency: { create: { gold: 500000 } },
        park: {
          create: {
            id: parkId,
            level: 50,
            admissionCareCompleted: true,
            gridSizeX: 20,
            gridSizeY: 20,
            firstSynthesis: {
              create: { labId, parentIds: [], readyAt: at, claimedAt: at, exhibitedAt: at },
            },
            buildings: {
              create: [
                { typeId: 'operation-entrance-gate', positionX: 11, positionY: 16 },
                { id: labId, typeId: RESEARCH_LAB_ID, level: 15, positionX: 16, positionY: 1 },
                { typeId: GOLD_VAULT_ID, level: 25, positionX: 16, positionY: 4 },
                { typeId: RESEARCH_STORAGE_ID, level: 25, positionX: 16, positionY: 7 },
                { typeId: SECURITY_CENTER_TYPE_ID, level: 3, positionX: 16, positionY: 11 },
                { typeId: AVIARY_ID, positionX: flight.x, positionY: flight.y },
                {
                  id: poolId,
                  typeId: MARINE_AQUARIUM_TYPE_ID,
                  positionX: water.x,
                  positionY: water.y,
                },
              ],
            },
            resourceInventory: {
              create: [
                ...Object.values(ResearchMaterial).map((material) => ({
                  material,
                  amount: 200,
                  quality: MaterialQuality.HIGH,
                })),
                ...['wood', 'metal', 'stone'].map((material) => ({
                  material,
                  amount: 500,
                  quality: 0,
                })),
              ],
            },
            technologyResearch: {
              create: ['gene-analysis', 'care-marine', 'care-aerial'].map((technologyId) => ({
                technologyId,
                level: technologyId === 'gene-analysis' ? 3 : 1,
                startedAt: at,
                completesAt: at,
              })),
            },
            dinosaurs: {
              create: input.parentIds.map((id, index) => ({
                id,
                speciesId: index ? 'nothosaurus' : 'dimorphodon',
                nickname: index ? '물결' : '하늘',
                level: index ? 2 : 5,
                positionX: 0,
                positionY: 0,
                isInPark: false,
                happiness: 100,
                hunger: 0,
              })),
            },
          },
        },
      },
    });
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    for (const lineageId of testLineages)
      await prisma.experimentalHybridLineage.deleteMany({
        where: { id: lineageId, jobs: { none: {} } },
      });
    await prisma.$disconnect();
  });
  async function cells() {
    return (
      await prisma.resourceInventory.findFirstOrThrow({
        where: { parkId, material: ResearchMaterial.MUTATION_CELL, quality: MaterialQuality.HIGH },
      })
    ).amount;
  }
  async function parents() {
    return prisma.dinosaur.findMany({
      where: { parkId, id: { in: input.parentIds } },
      select: {
        id: true,
        speciesId: true,
        nickname: true,
        level: true,
        isInPark: true,
        positionX: true,
        positionY: true,
      },
      orderBy: { id: 'asc' },
    });
  }
  async function interest(id: string) {
    const park = await prisma.park.findUniqueOrThrow({
      where: { id: parkId },
      include: { buildings: true, dinosaurs: true, technologyResearch: true },
    });
    const snapshot = admissionSnapshot(park, Date.now());
    return [...snapshot.exhibits.values()].find((e) => e.dinosaurIds.includes(id))!.interest;
  }
  it('pays once, receives one individual, previews and moves it between the two exhibits', async () => {
    const original = await parents();
    expect(original).toHaveLength(2);
    const quote = await hybrid.quote(userId, input);
    expect(quote.blockers).toEqual([]);
    expect(quote.successChance).toBe(0.5);
    expect(quote.guidance?.chance).toBe(80);
    expect(quote.design?.affinity).toBeUndefined();
    expect(quote.habitats).toHaveLength(2);
    const before = await cells();
    const state = await hybrid.start(userId, input);
    expect(state.parents).toEqual(
      expect.arrayContaining(
        input.parentIds.map((id, i) => expect.objectContaining({ id, level: i ? 2 : 5 })),
      ),
    );
    const id = state.job!.id;
    for (const parent of original)
      await expect(animals.release(parent.id, userId)).rejects.toThrow('합성 결과를 수령');
    expect(await parents()).toEqual(original);
    expect((await hybrid.start(userId, input)).job!.id).toBe(id);
    expect(await cells()).toBe(before - 1);
    const result = await prisma.experimentalHybridJob.update({
      where: { id },
      data: { readyAt: new Date(Date.now() - 1) },
    });
    const lineageId = result.lineageId;
    testLineages.add(lineageId);
    expect(result.success).toBe(true);
    // Use a local fake only at the paid API boundary. Preserve the real worker,
    // unique lineage, retry checkpoints, claim, discovery gate and model installer.
    const artist = {
      enabled: true,
      generateName: jest.fn().mockResolvedValue('아쿠라프테루스'),
      generateSheet: jest.fn().mockResolvedValue(Buffer.from('test-sheet')),
      generateSprite: jest
        .fn()
        .mockRejectedValueOnce(new ExperimentalHybridProviderError(429))
        .mockResolvedValue(Buffer.from('test-idle')),
    };
    const worker = new ExperimentalHybridArtWorker(prisma, artist as never);
    worker.wake();
    await worker.onModuleDestroy();
    const saved = await prisma.experimentalHybridLineage.findUniqueOrThrow({
      where: { id: lineageId },
    });
    expect(saved).toMatchObject({
      artworkState: 'queued',
      generatedName: '아쿠라프테루스',
      artworkAttempts: 1,
    });
    expect(saved.characterSheet).toEqual(Buffer.from('test-sheet'));
    await prisma.experimentalHybridLineage.update({
      where: { id: lineageId },
      data: { artworkLease: null },
    });
    worker.wake();
    await worker.onModuleDestroy();
    expect(artist.generateName).toHaveBeenCalledTimes(1);
    expect(artist.generateSheet).toHaveBeenCalledTimes(1);
    expect(artist.generateSprite).toHaveBeenCalledTimes(2);
    expect(artist.generateSprite).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: '아쿠라프테루스' }),
      saved.characterSheet,
    );
    await expect(hybrid.artwork(lineageId, 'sheet')).rejects.toThrow('찾을 수 없어요');
    const claimed = await hybrid.claim(userId, id);
    expect(await parents()).toEqual(original);
    const url = '/api/experimental-hybrids/art/' + lineageId;
    expect(claimed.job!.design).toMatchObject({
      species: { nameKo: '아쿠라프테루스' },
      artwork: { sheetUrl: url + '/sheet', idleUrl: url },
    });
    expect(claimed.job!.design.artwork?.modelUrl).toBeUndefined();
    expect(await hybrid.artwork(lineageId, 'sheet')).toEqual(saved.characterSheet);
    expect(await hybrid.artwork(lineageId)).toEqual(Buffer.from('test-idle'));
    await expect(hybrid.artwork(lineageId, 'model')).rejects.toThrow('찾을 수 없어요');
    const baby = claimed.job!.dinosaurId!;
    expect(claimed.job!.design.affinity).toEqual({ flight: 70, water: 30 });
    expect(claimed.documents[0].lineage.affinity).toBeUndefined();
    expect((await hybrid.claim(userId, id)).job?.dinosaurId).toBe(baby);
    expect(await prisma.dinosaur.count({ where: { parkId } })).toBe(3);
    const preview = async (tile: typeof water) =>
      (await animals.getExhibitPlacementPreview(userId, baby, tile)).welfare!;
    expect((await preview(flight)).occupants[0]).toMatchObject({
      targetStress: 0,
      dinosaurId: baby,
    });
    expect((await preview(water)).occupants[0]).toMatchObject({
      targetStress: 20,
      dinosaurId: baby,
    });
    await animals.placeInPark(baby, userId, flight.x, flight.y);
    const suited = await interest(baby);
    await animals.move(baby, userId, water.x, water.y);
    expect(suited).toBeGreaterThan(0);
    expect((await interest(baby)) / suited).toBeCloseTo(0.96, 3);
    const bill = await buildings.upgrade(poolId, userId, 2);
    expect(bill.goldSpent).toBe(7000);
    expect((await interest(baby)) / suited).toBeCloseTo(0.96, 3);
    await animals.move(baby, userId, flight.x, flight.y);
    expect(await interest(baby)).toBeCloseTo(suited, 3);
    expect((await animals.getById(baby, userId)).hybrid?.affinity).toEqual({
      flight: 70,
      water: 30,
    });
    // A real rig as a format fixture, only in the disposable test database.
    const glb = await readFile(
      resolve(__dirname, '../../../docs/assets/source/clay-3d/para/model/Para-Field.glb'),
    );
    expect(await installHybridModel(prisma, lineageId, glb)).toMatchObject({ updated: 1 });
    expect((await animals.getById(baby, userId)).hybrid).toMatchObject({
      affinity: { flight: 70, water: 30 },
      artwork: { modelUrl: url + '/model', sheetUrl: url + '/sheet' },
    });
    expect((await hybrid.artwork(lineageId, 'model')).equals(glb)).toBe(true);
    const codex = await new DinosaurCodexService(prisma).getByUserId(userId);
    expect(codex.entries.find((item) => item.speciesId === lineageId)).toMatchObject({
      nameKo: '아쿠라프테루스',
      sheetUrl: url + '/sheet',
      modelUrl: url + '/model',
    });
    await expect(installHybridModel(prisma, lineageId, glb)).rejects.toThrow();
    const repeat = await hybrid.start(userId, {
      ...input,
      parentIds: [input.parentIds[1], input.parentIds[0]],
      requestId: randomUUID(),
    });
    await prisma.experimentalHybridJob.update({
      where: { id: repeat.job!.id },
      data: { readyAt: new Date(Date.now() - 1) },
    });
    const second = await hybrid.claim(userId, repeat.job!.id);
    expect(second.job!.dinosaurId).not.toBe(baby);
    expect(second.job!.design).toMatchObject({
      species: { nameKo: '아쿠라프테루스' },
      artwork: { modelUrl: url + '/model' },
    });
    expect(await parents()).toEqual(original);
  }, 45000);

  it.each([false, true])(
    'keeps both parents after a failed attempt (technical=%s)',
    async (technical) => {
      const original = await parents();
      const beforeGold = (await prisma.currency.findUniqueOrThrow({ where: { userId } })).gold;
      const beforeCells = await cells();
      const before = await prisma.dinosaur.count({ where: { parkId } });
      mockDraw = technical ? 0.35 : 0.95;
      const started = await hybrid.start(userId, {
        ...input,
        focus: technical ? 'audience' : 'sprint',
        requestId: randomUUID(),
      });
      const id = started.job!.id;
      const job = await prisma.experimentalHybridJob.update({
        where: { id },
        data: { readyAt: new Date(Date.now() - 1) },
      });
      testLineages.add(job.lineageId);
      expect(job.success).toBe(technical);
      const artist = {
        enabled: true,
        generateName: jest.fn().mockRejectedValue(new Error('timeout')),
      };
      const worker = new ExperimentalHybridArtWorker(prisma, artist as never);
      worker.wake();
      await worker.onModuleDestroy();
      expect(artist.generateName).toHaveBeenCalledTimes(technical ? 1 : 0);
      const state = await hybrid.claim(userId, id);
      expect(state.job?.status).toBe(technical ? 'refunded' : 'failed');
      expect(await parents()).toEqual(original);
      expect(await prisma.dinosaur.count({ where: { parkId } })).toEqual(before);
      expect(await cells()).toBe(beforeCells - (technical ? 0 : 1));
      expect((await prisma.currency.findUniqueOrThrow({ where: { userId } })).gold).toBe(
        beforeGold - (technical ? 0 : job.goldCost),
      );
    },
    20000,
  );
});
