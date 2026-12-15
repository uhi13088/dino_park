import {
  chooseIceCreamRoute,
  ParkIceCreamSettlement,
  type IceCreamRoute,
} from './park-ice-cream.logic';

const route: IceCreamRoute = {
  buildingId: 'stall',
  path: [{ x: 2, y: 0 }],
  bay: 'side',
  exhibitIds: ['meadow'],
  share: 1,
};

it('offers a connected turnout before a stall stop on the primary exhibit route', () => {
  const main = [
    { x: 2, y: 1 },
    { x: 2, y: 0 },
  ];
  const side = [...main, { x: 3, y: 0 }];
  const exhibits = new Map([['meadow', { path: main, interest: 12 }]]);
  expect(chooseIceCreamRoute('stall', [main, side], exhibits)).toMatchObject({
    bay: 'side',
    path: side,
    exhibitIds: ['meadow'],
    share: 1,
  });
  expect(chooseIceCreamRoute('stall', [[{ x: 6, y: 5 }]], exhibits).bay).toBeNull();
});

it('charges for visits served and reserves a smaller stop on the main road', () => {
  const main = new ParkIceCreamSettlement(null);
  const side = new ParkIceCreamSettlement(null);
  const admit = (stall: ParkIceCreamSettlement, candidate: IceCreamRoute, gold: number) =>
    Array.from({ length: 20 }, (_, tick) =>
      stall.offer(candidate, tick * 1000, gold),
    ).reduce<number>((sum, amount) => sum + amount, 0);
  expect(admit(main, { ...route, bay: 'main' }, 10)).toBe(1);
  expect(admit(side, route, 10)).toBe(3);
  expect(main.summary(route, 20_000).mainRoadStopSeconds).toBe(25);
  expect(side.summary(route, 20_000)).toMatchObject({
    served: 3,
    missed: 1,
    mainRoadStopSeconds: 0,
  });
  expect(admit(new ParkIceCreamSettlement(null), route, 0)).toBe(0);
});

it('replays cleaning at the scheduled boundary even with no visitor or login', () => {
  const stall = new ParkIceCreamSettlement(null);
  stall.assign(route.buildingId, 0);
  for (let guest = 0; guest < 50; guest++) stall.offer(route, guest * 30_000, 10);
  const started = stall.update();
  const afterLogin = new ParkIceCreamSettlement(started);
  expect(afterLogin.summary(route, 7_199_999).litter).toBe(1);
  afterLogin.advance(12 * 3600_000);
  expect(afterLogin.summary(route, 12 * 3600_000)).toMatchObject({
    litter: 0,
    cleaner: { activeUntil: null, removed: 1 },
  });
  afterLogin.advance(12 * 3600_000);
  expect(afterLogin.summary(route, 12 * 3600_000).cleaner.removed).toBe(1);
});
