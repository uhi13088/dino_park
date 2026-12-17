import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { RESEARCH_LAB_ID, RESEARCH_STORAGE_ID } from '@dino-park/game-data';
import { PrismaService } from '../src/prisma/prisma.service';
import { BuildingService } from '../src/modules/building/building.service';
import { ParkOperationsService } from '../src/modules/park/park-operations.service';
import { ResearchService } from '../src/modules/research/research.service';
import { ResourcesService } from '../src/modules/resources/resources.service';

// Opt in with RESEARCH_TEST_DATABASE_URL pointing at a disposable schema-synced PostgreSQL.
const database = process.env.RESEARCH_TEST_DATABASE_URL;
(database ? describe : describe.skip)('DNA lab upgrade and prepaid research', () => {
  let prisma: PrismaService;
  let operations: ParkOperationsService;
  let buildings: BuildingService;
  let research: ResearchService;
  let userId: string;
  let parkId: string;
  let labId: string;
  const order = { technologyId: 'gene-common-carnivore', level: 3 };
  const book = () => buildings.upgrade(labId, userId, 6, false, order);
  const state = () => research.getState(userId);
  const settle = (at: string) =>
    prisma.$transaction((tx) => operations.settleInTransaction(tx, userId, false, new Date(at)));

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: database }) as unknown as PrismaService;
    operations = new ParkOperationsService(prisma);
    const resources = new ResourcesService(prisma, operations);
    buildings = new BuildingService(prisma, operations, resources);
    research = new ResearchService(prisma, operations, resources);
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => {
    userId = randomUUID();
    labId = randomUUID();
    parkId = randomUUID();
    const at = new Date(Date.now() - 60_000);
    await prisma.user.create({
      data: {
        id: userId,
        tossId: userId,
        nickname: '예약 검증',
        currency: { create: { gold: 25000 } },
        park: {
          create: {
            id: parkId,
            level: 20,
            firstSynthesis: { create: { labId, parentIds: [], claimedAt: at, readyAt: at } },
            buildings: {
              create: [
                { id: labId, typeId: RESEARCH_LAB_ID, positionX: 1, positionY: 2, level: 5 },
                { typeId: RESEARCH_STORAGE_ID, positionX: 6, positionY: 2, level: 5 },
              ],
            },
            resourceInventory: {
              create: ['wood', 'stone', 'metal'].map((material) => ({
                material,
                quality: 0,
                amount: 200,
                produced: 200,
              })),
            },
            technologyResearch: {
              create: [
                { technologyId: 'ops-engineering', level: 1 },
                { technologyId: order.technologyId, level: 1 },
                { technologyId: order.technologyId, level: 2 },
              ].map((t) => ({ ...t, startedAt: at, completesAt: at })),
            },
          },
        },
      },
    });
  });
  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it('charges once, shows the combined schedule and applies the result after an offline interval', async () => {
    const before = await state();
    const plan = before.facilities.find((f) => f.typeId === RESEARCH_LAB_ID)!.next!;
    expect(plan.costs.gold).toBe(15000);
    expect(plan.durationSeconds).toBe(1200);
    const option = plan.researchOptions!.find((o) => o.technologyId === order.technologyId)!;
    expect(option.unavailableReason).toBeUndefined();
    expect(option.durationSeconds).toBe(1368);
    expect(option.costs.gold).toBe(2760);
    await Promise.all([book(), book()]);
    const after = await state();
    const reservation = after.queue.reservation!;
    expect(after.queue.jobs).toHaveLength(0);
    expect(after.gold).toBe(25000 - 17760);
    expect(after.stock).toEqual({ wood: 81, stone: 110, metal: 170 });
    expect(after.technologies.find((t) => t.id === order.technologyId)?.completedLevel).toBe(2);
    expect(after.facilities.find((f) => f.typeId === RESEARCH_LAB_ID)!.building!.completesAt).toBe(
      reservation.startsAt,
    );
    expect(Date.parse(reservation.completesAt) - Date.parse(reservation.startsAt)).toBe(1368000);
    await expect(buildings.demolish(labId, userId)).rejects.toThrow('예약');
    await prisma.currency.update({ where: { userId }, data: { gold: 25000 } });
    await expect(research.start(userId, 'care-marine', 1)).rejects.toThrow('겹쳐요');
    await research.start(userId, 'ops-entry', 1);
    const debits = await prisma.transaction.count({ where: { userId, type: 'SPEND' } });
    await settle(reservation.completesAt);
    await settle(reservation.completesAt);
    expect(await prisma.parkTechnologyResearch.findMany({ where: { parkId, ...order } })).toEqual([
      expect.objectContaining({
        startedAt: new Date(reservation.startsAt),
        completesAt: new Date(reservation.completesAt),
      }),
    ]);
    expect(await prisma.transaction.count({ where: { userId, type: 'SPEND' } })).toBe(debits);
    expect(
      (await prisma.park.findUniqueOrThrow({ where: { id: parkId } })).researchReservation,
    ).toBeNull();
  });

  it('returns overflow on a later claim and preserves material origin without double refunding', async () => {
    await book();
    const { queue, goldCapacity, capacityPerMaterial } = await state();
    const id = queue.reservation!.id;
    await prisma.currency.update({ where: { userId }, data: { gold: goldCapacity - 200 } });
    await prisma.resourceInventory.updateMany({
      where: { parkId, material: 'wood' },
      data: { amount: capacityPerMaterial - 1 },
    });
    await Promise.all([research.refund(userId, id), research.refund(userId, id)]);
    const capped = await state();
    expect(capped.queue.reservation).toBeUndefined();
    expect(capped.queue.refund).toEqual({ gold: 2560, wood: 14, stone: 0, metal: 0 });
    expect(capped.gold).toBe(goldCapacity);
    expect(capped.stock).toEqual({ wood: capacityPerMaterial, stone: 122, metal: 174 });
    await prisma.currency.update({ where: { userId }, data: { gold: 100 } });
    await prisma.resourceInventory.updateMany({
      where: { parkId, material: 'wood' },
      data: { amount: 90 },
    });
    await Promise.all([research.refund(userId), research.refund(userId)]);
    const result = await state();
    expect(result.queue.refund).toBeUndefined();
    expect(result.gold).toBe(2660);
    expect(result.stock.wood).toBe(104);
    expect(
      (await prisma.resourceInventory.findFirstOrThrow({ where: { parkId, material: 'wood' } }))
        .produced,
    ).toBe(96);
  });

  it('freezes leader and scientist discounts and grants support XP only once on completion', async () => {
    await prisma.park.update({ where: { id: parkId }, data: { leaderId: 'ines' } });
    const figure = await prisma.userGreatFigure.create({
      data: { userId, figureId: 'gf-004', assignedBuildingId: labId },
    });
    const next = (await state()).facilities.find((f) => f.typeId === RESEARCH_LAB_ID)!.next!;
    const option = next.researchOptions!.find((o) => o.technologyId === order.technologyId)!;
    expect(option.costs.gold).toBeLessThan(2760);
    expect(option.durationSeconds).toBeLessThan(1368);
    await book();
    const reservation = (await state()).queue.reservation!;
    const scientist = () => prisma.userGreatFigure.findUniqueOrThrow({ where: { id: figure.id } });
    expect((await scientist()).exp).toBe(0);
    expect(reservation.costs).toEqual(option.costs);
    await settle(reservation.startsAt);
    expect((await scientist()).exp).toBe(0);
    await settle(reservation.completesAt);
    const earned = (await scientist()).exp;
    expect(earned).toBeGreaterThan(0);
    await settle(reservation.completesAt);
    expect((await scientist()).exp).toBe(earned);
  });

  it('keeps a longer prior job and begins only after it finishes', async () => {
    const prior = await research.start(userId, 'care-marine', 1);
    const until = prior.queue.jobs[0].completesAt;
    await prisma.currency.update({ where: { userId }, data: { gold: 25000 } });
    await book();
    const after = await state();
    expect(after.queue.jobs).toHaveLength(1);
    expect(after.queue.reservation!.startsAt).toBe(until);
    await settle(until);
    expect(
      (await prisma.parkTechnologyResearch.findFirstOrThrow({ where: { parkId, ...order } }))
        .startedAt,
    ).toEqual(new Date(until));
  });

  it('rolls back the entire upgrade if funds or selected rank are invalid; upgrading alone still works', async () => {
    const initial = await state();
    const locked = initial.facilities
      .find((facility) => facility.typeId === RESEARCH_LAB_ID)!
      .next!.researchOptions!.find((option) => option.technologyId === 'gene-common-herbivore')!;
    expect(locked.unavailableReason).toContain('Lv.2');
    await expect(
      buildings.upgrade(labId, userId, 6, false, {
        technologyId: locked.technologyId,
        level: locked.level,
      }),
    ).rejects.toThrow('Lv.2');
    await expect(
      buildings.upgrade(labId, userId, 6, false, { ...order, level: 2 }),
    ).rejects.toThrow('단계');
    await prisma.currency.update({ where: { userId }, data: { gold: 15000 } });
    await expect(book()).rejects.toThrow('골드');
    expect((await state()).gold).toBe(15000);
    expect((await state()).stock.wood).toBe(200);
    await buildings.upgrade(labId, userId, 6);
    const result = await state();
    expect(result.gold).toBe(0);
    expect(result.queue.reservation).toBeUndefined();
  });

  it('advances the research start with instant completion and refuses a late cancellation', async () => {
    await book();
    const reservation = (await state()).queue.reservation!;
    await buildings.instantComplete(labId, userId);
    const result = await research.refund(userId, reservation.id);
    expect(result.queue.reservation).toBeUndefined();
    expect(result.gold).toBe(7240);
    expect(result.queue.jobs[0].technologyId).toBe(order.technologyId);
    expect(Date.parse(result.queue.jobs[0].startedAt)).toBeLessThan(
      Date.parse(reservation.startsAt),
    );
  });
});
