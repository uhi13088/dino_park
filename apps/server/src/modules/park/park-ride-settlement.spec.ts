import { ParkRideSettlement } from './park-ride-settlement';

function venue(id = 'a', dinosaurId: string | null = 'para') {
  return {
    id,
    dinosaurId,
    nextAvailableAt: null as Date | null,
    pendingReadyAt: null as Date | null,
    pendingDinosaurId: null as string | null,
    pendingPrice: null as number | null,
  };
}

describe('dinosaur ride settlement', () => {
  it('offers each interested paid admission once, rotating between venues with availability', () => {
    const rides = new ParkRideSettlement([venue('b', 'trike'), venue()]);
    rides.setOperatingVenuePrices(
      new Map([
        ['a', 10],
        ['b', 15],
      ]),
    );
    for (let i = 1; i < 10; i++) rides.offerToPaidVisitor(i, i * 1000, 120);
    expect(rides.updates()).toEqual([]);

    rides.offerToPaidVisitor(10, 10_000, 120);
    rides.offerToPaidVisitor(20, 20_000, 120);
    rides.offerToPaidVisitor(30, 30_000, 120);
    expect(rides.nextCheckoutAt()).toBe(40_000);
    expect(rides.checkout(39_999, 100)).toBe(0);
    expect(rides.checkout(40_000, 100)).toBe(10);
    expect(rides.checkout(50_000, 100)).toBe(15);
    rides.offerToPaidVisitor(40, 69_999, 120);
    expect(rides.nextCheckoutAt()).toBe(70000);
    expect(rides.checkout(70000, 100)).toBe(0);
    rides.offerToPaidVisitor(50, 70_000, 120);
    expect(rides.nextCheckoutAt()).toBe(80_000);
    expect(rides.checkout(80_000, 100)).toBe(0);
    expect(rides.nextCheckoutAt()).toBe(100_000);
    expect(rides.updates()[0]).toMatchObject({ id: 'a', data: { totalRiders: { increment: 1 } } });
    expect(rides.updates()[1]).toMatchObject({ id: 'b', data: { totalGold: { increment: 15 } } });
  });

  it('resumes a pending checkout once and drops it when the vault is unable to accept payment', () => {
    const original = venue();
    const start = new ParkRideSettlement([original]);
    const prices = new Map([['a', 10]]);
    start.setOperatingVenuePrices(prices);
    start.offerToPaidVisitor(10, 1_000.125, 120);
    const saved = { ...original, ...start.updates()[0].data };

    const reload = new ParkRideSettlement([saved]);
    reload.setOperatingVenuePrices(prices);
    expect(reload.nextCheckoutAt()).toBe(31_001);
    expect(reload.checkout(31_001, 9)).toBe(0);
    expect(reload.checkout(60_000, 100)).toBe(0);
    expect(reload.updates()[0].data).toEqual({
      nextAvailableAt: new Date(61_001),
      pendingReadyAt: null,
      pendingDinosaurId: null,
      pendingPrice: null,
    });
  });

  it('cancels rides if their animal is changed or the venue stops, preserving the rest timer', () => {
    const original = venue();
    const prices = new Map([['a', 10]]);
    const start = new ParkRideSettlement([original]);
    start.setOperatingVenuePrices(prices);
    start.offerToPaidVisitor(10, 0, 120);
    const saved = { ...original, ...start.updates()[0].data };
    for (const [assigned, operatingPrices] of [
      ['other', prices],
      ['para', new Map<string, number>()],
    ] as const) {
      const rides = new ParkRideSettlement([{ ...saved, dinosaurId: assigned }]);
      rides.setOperatingVenuePrices(operatingPrices);
      expect(rides.checkout(30_000, 100)).toBe(0);
      expect(rides.updates()[0].data.nextAvailableAt).toEqual(new Date(60_000));
    }
  });
});

it('keeps a fractional balance per venue across reloads and uses the exact checkout time', () => {
  let carry = 0;
  function finish(ready: number, room = 30) {
    const saved = {
      ...venue(),
      pendingDinosaurId: 'para',
      pendingPrice: 10,
      pendingReadyAt: new Date(ready),
      offlineThirds: carry,
    };
    const rides = new ParkRideSettlement([saved], 100);
    rides.setOperatingVenuePrices(new Map([['a', 10]]));
    const paid = rides.checkout(200, room);
    carry = rides.updates()[0].data.offlineThirds ?? carry;
    return paid;
  }
  expect([finish(100), finish(99), finish(101), finish(105, 0), finish(107)]).toEqual([
    3, 10, 3, 0, 4,
  ]);
  expect(carry).toBe(0);
});
