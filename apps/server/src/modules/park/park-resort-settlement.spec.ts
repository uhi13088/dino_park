import { getOfflineAdmissionRate, PARK_ADMISSION, PARK_RESORT } from '@dino-park/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { AT, building, world } from './park-admission.fixtures';
import { ParkOperationsService } from './park-operations.service';
import { ParkResortSettlement, resortHasGuests } from './park-resort-settlement';

const visitMs = PARK_ADMISSION.visitSeconds * 1000;
const stayMs = PARK_RESORT.staySeconds * 1000;
const bookAt = AT + 600_000;
const firstCheckout = bookAt + visitMs + stayMs;

function reserveRoom(resort: ParkResortSettlement, at: number) {
  for (let i = 0; i < PARK_RESORT.admissionsPerBooking; i++) resort.offerToPaidVisitor(at);
}

describe('resort room and fee settlement', () => {
  it('changes from reserved to lodged after sightseeing and credits the completed stay once', () => {
    const lodge = new ParkResortSettlement(null);
    reserveRoom(lodge, bookAt);
    expect(lodge.summary(bookAt + visitMs - 1)).toMatchObject({ guests: 0, reservedGuests: 1 });
    expect(lodge.summary(bookAt + visitMs)).toMatchObject({ guests: 1, reservedGuests: 0 });
    expect(lodge.checkout(firstCheckout - 1, 1000)).toBe(0);
    const reloaded = new ParkResortSettlement(lodge.update());
    expect(reloaded.checkout(firstCheckout, 1000)).toBe(PARK_RESORT.ticketGold);
    expect(reloaded.checkout(firstCheckout, 1000)).toBe(0);
    expect(reloaded.summary(firstCheckout)).toEqual({
      guests: 0,
      reservedGuests: 0,
      pendingGold: 0,
      totalStays: 1,
      totalGold: PARK_RESORT.ticketGold,
    });
  });

  it('keeps one due booking at capacity and picks the next eligible visitor when a slot frees', () => {
    const lodge = new ParkResortSettlement(null);
    for (let i = 0; i <= PARK_RESORT.roomCapacity; i++) reserveRoom(lodge, bookAt + i);
    expect(lodge.summary(bookAt + visitMs * 2).guests).toBe(PARK_RESORT.roomCapacity);

    const reloaded = new ParkResortSettlement(lodge.update());
    expect(reloaded.checkout(firstCheckout, 1000)).toBe(PARK_RESORT.ticketGold);
    reloaded.offerToPaidVisitor(firstCheckout);
    expect(reloaded.summary(firstCheckout)).toMatchObject({
      guests: PARK_RESORT.roomCapacity - 1,
      reservedGuests: 1,
      totalStays: 1,
    });
  });

  it('lets guests depart with a full vault, but retains their receipts and bounds deferred value', () => {
    const lodge = new ParkResortSettlement(null);
    const gold = PARK_RESORT.roomCapacity * PARK_RESORT.ticketGold;
    for (let i = 0; i < PARK_RESORT.roomCapacity; i++) reserveRoom(lodge, bookAt);
    expect(resortHasGuests(lodge.update(), firstCheckout - 1)).toBe(true);
    expect(lodge.checkout(firstCheckout, PARK_RESORT.ticketGold - 1)).toBe(0);
    expect(resortHasGuests(lodge.update(), firstCheckout)).toBe(false);
    reserveRoom(lodge, firstCheckout + 1);
    expect(lodge.summary(firstCheckout)).toMatchObject({
      guests: 0,
      reservedGuests: 0,
      totalStays: PARK_RESORT.roomCapacity,
      pendingGold: gold,
      totalGold: 0,
    });
    expect(lodge.checkout(firstCheckout + 1, gold)).toBe(gold);
    expect(lodge.checkout(firstCheckout + 1, gold)).toBe(0);
    lodge.offerToPaidVisitor(firstCheckout + 1);
    expect(lodge.summary(firstCheckout + 1)).toMatchObject({
      pendingGold: 0,
      totalGold: gold,
      reservedGuests: 1,
    });
  });
});

function operationsFixture() {
  const park = {
    ...world(),
    id: 'park',
    level: 15,
    exp: 0,
    harborService: { targetLevel: 3, completesAt: AT },
    resortService: undefined as unknown,
    onlineUntil: new Date(AT + 3600_000),
    economySettledAt: new Date(AT),
    visitorRemainder: 0,
    visitorDepartures: [] as number[],
    maintenanceRemainder: 0,
    totalVisitors: 0,
    totalAdmissionGold: 0,
    firstVisitorsRewarded: true,
    rideVenues: [],
  };
  const currency = { gold: 2000 };
  const patch = (target: object, data: Record<string, unknown>) => {
    const row = target as Record<string, unknown>;
    for (const [key, value] of Object.entries(data))
      row[key] =
        value && typeof value === 'object' && 'increment' in value
          ? Number(row[key]) + Number(value.increment)
          : value;
  };
  park.buildings.push(building('lodge', PARK_RESORT.buildingTypeId, 15, 10));
  const tx = {
    $queryRaw: jest.fn(),
    park: {
      findUnique: jest.fn(async () => park),
      findUniqueOrThrow: jest.fn(async () => park),
      update: jest.fn(async ({ data }) => patch(park, data)),
    },
    currency: {
      findUniqueOrThrow: jest.fn(async () => currency),
      update: jest.fn(async ({ data }) => patch(currency, data)),
    },
    building: { updateMany: jest.fn() },
    greatFigureActivity: { createMany: jest.fn() },
    storyFlag: { findMany: jest.fn().mockResolvedValue([]), createMany: jest.fn() },
    transaction: { create: jest.fn() },
  };
  const prisma = { $transaction: jest.fn(async (callback) => callback(tx)) };
  const service = new ParkOperationsService(prisma as unknown as PrismaService);
  return {
    park,
    currency,
    tx,
    async settle(at: number) {
      jest.setSystemTime(at);
      return service.settleInTransaction(tx as never, 'user', false, new Date(at));
    },
    read() {
      return service.readOperationsInTransaction(tx as never, 'user');
    },
  };
}

describe('park resort entry and revenue', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('opens with harbor Lv.3 and a connected resort, then settles one paid stay during closure', async () => {
    const fixture = operationsFixture();
    expect(await fixture.read()).toMatchObject({ resort: { status: 'open', guests: 0 } });
    expect(await fixture.settle(bookAt)).toMatchObject({
      visitors: PARK_RESORT.admissionsPerBooking,
      resortGold: 0,
    });
    expect(await fixture.read()).toMatchObject({ resort: { guests: 0, reservedGuests: 1 } });
    fixture.park.isOpen = false;
    await fixture.settle(bookAt + visitMs);
    expect(await fixture.read()).toMatchObject({
      totalVisitors: PARK_RESORT.admissionsPerBooking,
      occupancy: { current: 0 },
      resort: { status: 'closed', guests: 1, reservedGuests: 0 },
    });
    expect(await fixture.settle(firstCheckout - 1)).toMatchObject({ resortGold: 0 });
    expect(await fixture.settle(firstCheckout)).toMatchObject({
      resortGold: PARK_RESORT.ticketGold,
    });
    expect(await fixture.settle(firstCheckout + 1000)).toMatchObject({ resortGold: 0 });
    expect(await fixture.read()).toMatchObject({
      totalVisitors: PARK_RESORT.admissionsPerBooking,
      totalAdmissionGold: PARK_RESORT.admissionsPerBooking * PARK_ADMISSION.ticketPrice,
      resort: { guests: 0, totalStays: 1, totalGold: PARK_RESORT.ticketGold },
    });
    const lodgingReceipts = fixture.tx.transaction.create.mock.calls.filter(
      ([{ data }]) => data.reason === '리조트 숙박료',
    );
    expect(lodgingReceipts).toHaveLength(1);
  });

  it('leaves lodging unchanged if the resort has no gate-connected road', async () => {
    const fixture = operationsFixture();
    // This straight path still connects the entrance and the existing grassland only.
    fixture.park.roadLayout = [
      ...Array.from({ length: 6 }, (_, index) => ({ x: 13, y: 10 + index })),
      { x: 12, y: 10 },
      { x: 11, y: 10 },
    ];
    expect(await fixture.read()).toMatchObject({ resort: { status: 'disconnected' } });
    await fixture.settle(firstCheckout);
    expect(fixture.park.totalVisitors).toBeGreaterThan(PARK_RESORT.admissionsPerBooking);
    expect(await fixture.read()).toMatchObject({
      resort: { guests: 0, reservedGuests: 0, totalStays: 0, totalGold: 0 },
    });
  });

  it('keeps booked arrivals, lodging fees and park revenue independent of offline poll frequency', async () => {
    const whole = operationsFixture();
    const split = operationsFixture();
    for (const fixture of [whole, split]) fixture.park.onlineUntil = new Date(AT);
    const guestIntervalMs = 60_000 / getOfflineAdmissionRate(12, whole.park.level);
    const thirdBooking = Math.ceil(3 * PARK_RESORT.admissionsPerBooking * guestIntervalMs);
    const thirdCheckout = AT + thirdBooking + visitMs + stayMs;
    const end = thirdCheckout - 8 * 60_000;
    await whole.settle(end);
    await split.settle(AT + 1007_000);
    await split.settle(AT + 2039_000);
    await split.settle(end);
    expect(whole.park.resortService).toEqual(split.park.resortService);
    expect(whole.park.totalAdmissionGold).toBe(
      whole.park.totalVisitors * PARK_ADMISSION.offlineTicketPrice,
    );
    expect(whole.park.totalAdmissionGold).toBe(split.park.totalAdmissionGold);
    expect(whole.currency.gold).toBe(split.currency.gold);
    expect(await whole.read()).toMatchObject({
      resort: { guests: 1, totalStays: 2, totalGold: PARK_RESORT.ticketGold * 2 },
    });

    await whole.settle(thirdCheckout);
    await split.settle(end + 3 * 60_000);
    await split.settle(thirdCheckout);
    expect(whole.park.resortService).toEqual(split.park.resortService);
    expect(whole.currency.gold).toBe(split.currency.gold);
    expect(await whole.read()).toMatchObject({
      resort: { totalStays: 3, totalGold: PARK_RESORT.ticketGold * 3 },
    });
  });
});
