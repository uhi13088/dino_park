import type { DesignZone, GuestPlan, GuestProgram, ParkDesign } from '@dino-park/shared';
import { PARK_DINOSAUR_RIDES } from '@dino-park/shared';
import { AT, building, dinosaur } from './park-admission.fixtures';
import { mateoSchedule, runTrial } from './design-mateo';
import { setup } from './park-operations.fixtures';
import { journal } from './park-outcomes';
import { admissionDiagnosis, admissionSnapshot } from './park-admission.logic';
import { validateGuestProgram, guestReport } from './park-design-guest';
import { readTraffic, TrafficLedger } from './policy-traffic-ledger';
import type { PolicyContext } from './policy-types';
import { keeperAppointment, nextKeeperAppointment } from './design-keeper';
import { recordPolicyFeeding } from './policy-care-feed';
import { ParkRideSettlement } from './park-ride-settlement';

function make(kind: GuestProgram['kind'], level = 50) {
  const s = setup();
  const { park, tx } = s;
  park.leaderId = kind;
  park.level = level;
  s.currency.gold = 1000;
  park.buildings.push(building('second', 'habitat-grassland', 12, 8));
  park.dinosaurs.push({ ...dinosaur('ig', 'iguanodon'), positionX: 13, positionY: 9 });
  const zone: DesignZone = { id: 'zone', name: '초원', buildings: ['grass', 'second', 'station'] };
  const design: ParkDesign = { revision: 0, zones: [zone] };
  const policy = {
    active: kind === 'sora' ? [12] : kind === 'alex' ? [37] : [],
    manual: [] as string[],
  };
  Object.assign(park, { growthJournal: { ...journal(null), policy, design } });
  const context = { ...policy, park, now: AT, tx, gold: 1000 } as unknown as PolicyContext;
  const activate = (plan: GuestPlan) => {
    const value = validateGuestProgram(
      { kind, slot: 0, plans: [plan], since: AT - 100, mounts: ['unknown'] },
      context,
      zone,
      design,
    );
    zone.program = value;
    return value;
  };
  const home = (id: string) => park.buildings.find((b) => b.id === id)!;
  const station = () => {
    park.buildings.push(building('station', PARK_DINOSAUR_RIDES.buildingTypeId, 2, 12));
    park.rideVenues.push({
      id: 'venue',
      parkId: park.id,
      buildingId: 'station',
      dinosaurId: 'para',
      speciesId: 'parasaurolophus',
      enabled: true,
      offlineThirds: 0,
      totalRiders: 0,
      totalGold: 0,
      nextAvailableAt: null,
      pendingReadyAt: null,
      pendingDinosaurId: null,
      pendingPrice: null,
      waitingDinosaurId: null,
      waitingUntil: null,
      createdAt: new Date(AT),
      updatedAt: new Date(AT),
    });
  };
  return {
    ...s,
    zone,
    design,
    context,
    activate,
    station,
    policy,
    home,
    traffic: () => readTraffic(park.harborService),
  };
}

describe('leader programs using real settlement', () => {
  test('programs reject mismatched owners, foreign homes, locked stages and forged manual targets', () => {
    const s = make('alex', 25);
    expect(() => s.activate({ mode: 'watch', primary: 'grass' })).toThrow();
    expect(() => s.activate({ mode: 'quiet', primary: 'grass', via: ['8,8'] })).toThrow();
    expect(() => s.activate({ mode: 'quiet', primary: 'gate' })).toThrow();
    expect(() =>
      validateGuestProgram(
        { kind: 'sora', plans: [{ primary: 'grass', mode: 'alternate' }], slot: 0 },
        s.context,
        s.zone,
        s.design,
      ),
    ).toThrow();
    expect(s.activate({ mode: 'quiet', primary: 'grass' }).since).toBe(AT);
    s.context.manual = ['grass'];
    expect(() => s.activate({ mode: 'quiet', primary: 'grass' })).toThrow();
  });
  test('Alex advances only an existing shift and the actual paid feed is processed once across reloads', async () => {
    const s = make('alex', 25);
    s.park.harborService = { firstSailingAt: AT };
    const h = s.home('grass');
    h.habitatEnrichment = {
      owned: [],
      props: [],
      revision: 1,
      keeper: { startedAt: AT - 6 * 3600000 + 120000 },
    };
    s.park.dinosaurs[0].hunger = 34;
    const db = { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() };
    Object.assign(s.tx.storyFlag, db);
    s.activate({ primary: 'grass', mode: 'quiet' });
    const time = keeperAppointment(s.park, h, AT, AT + 120000);
    expect(time.at).toBe(AT + 7150);
    await s.settle(7);
    expect(db.upsert).not.toHaveBeenCalled();
    await s.settle(8);
    await s.settle(121);
    expect(db.upsert).toHaveBeenCalledTimes(1);
    expect(s.park.dinosaurs[0].lastFedAt.getTime()).toBe(AT + 7150);
    expect(s.tx.dinosaur.update).toHaveBeenCalledTimes(1);
  });
  test('Alex advances an urgent visit after a completed patrol only as far as the next period starts', () => {
    const s = make('alex', 45);
    const home = s.home('grass');
    const hour = 3_600_000;
    const keeper = {
      startedAt: AT - 8 * hour,
      report: { fed: 0, completedAt: new Date(AT - 2 * hour).toISOString() },
    };
    const state = { revision: 1, owned: [], props: [] };
    home.habitatEnrichment = { ...state, keeper };
    s.activate({ primary: 'grass', mode: 'quiet' });
    s.park.dinosaurs[0].hunger = 90;
    expect(nextKeeperAppointment(s.park, home, AT)).toBeNull();
    home.habitatEnrichment = { ...state, keeper: { ...keeper, employed: true } };
    expect(nextKeeperAppointment(s.park, home, AT)).toMatchObject({
      at: AT + 4 * hour,
      urgent: true,
    });
  });
  test('Alex uses only reachable waypoints, skips detours for adaptation, and never delays an emergency', async () => {
    const s = make('alex', 45);
    s.home('grass').habitatEnrichment = {
      revision: 1,
      props: [
        { kind: 'tree', x: 1, y: 0 },
        { kind: 'pond', x: 2, y: 0 },
      ],
      owned: ['tree', 'pond'],
    };
    const d = s.park.dinosaurs[0];
    const store = { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() };
    Object.assign(s.tx.storyFlag, store);
    const p = s.activate({
      primary: 'grass',
      mode: 'watch',
      via: ['8,8', '8,10', '10,10'],
      first: true,
    });
    expect(p.herd).toEqual(['para']);
    await recordPolicyFeeding(s.context.tx, s.park, d, new Date(AT));
    expect(store.upsert.mock.calls[0][0].create.value).toMatchObject({
      adapting: true,
      sheltered: true,
    });
    d.createdAt = new Date(AT - 86400001);
    await recordPolicyFeeding(s.context.tx, s.park, d, new Date(AT + 1));
    expect(store.upsert.mock.calls[1][0].create.value.via.length).toBeGreaterThan(0);
    d.hunger = 89;
    expect(keeperAppointment(s.park, s.home('grass'), AT, AT + 999999).at).toBe(AT);
  });
  test('Mira allocates existing seats only, takes closed seats out of booking and preserves gate admission', () => {
    const s = make('mira');
    const allocation = () => {
      const snap = admissionSnapshot(s.park, AT);
      const rows = admissionDiagnosis(snap, undefined, AT, 20).exhibits;
      return {
        rows,
        total: rows.reduce((sum, x) => sum + (x.viewingCapacity ?? 0), 0),
        capacity: snap.occupancyCapacity,
      };
    };
    const normal = allocation();
    s.activate({ primary: 'grass', secondary: 'second', share: 70, mode: 'forest' });
    const shared = allocation();
    expect(shared.total).toBe(normal.total);
    expect(shared.rows.find((r) => r.id === 'grass')?.viewingCapacity).toBe(
      Math.round(normal.total * 0.7),
    );
    s.activate({ primary: 'grass', secondary: 'second', share: 70, mode: 'wide', closed: 'right' });
    const works = allocation();
    expect(works.rows.find((r) => r.id === 'second')?.viewingCapacity).toBe(0);
    expect(works.capacity).toBe(normal.capacity);
    expect(works.total).toBeLessThan(normal.total);
  });
  test('Sora alternates actual boats, keeps original demand and counts only completed guests', () => {
    const s = make('sora', 30);
    s.activate({ primary: 'grass', secondary: 'second', mode: 'alternate' });
    const ledger = new TrafficLedger(null, s.park.growthJournal, Infinity);
    const snap = admissionSnapshot(s.park, AT);
    ledger.configure(
      s.park,
      snap,
      admissionDiagnosis(snap, undefined, AT).exhibits,
      new Set(['grass', 'second']),
      AT,
    );
    const offer = (n: number, boat: number) =>
      ledger.offer(n, AT + boat * 180000 + n, 120, 'grass', 'grass', false, {
        price: 3,
        online: true,
        ferry: { departAt: AT + boat * 180000, gateAt: AT + boat * 180000, seat: n },
      });
    expect(offer(1, 0).id).toBe('grass');
    expect(offer(2, 0).id).toBe('grass');
    expect(ledger.data.shows.closed).toEqual({});
    expect(offer(3, 1).id).toBe('grass');
    expect(offer(4, 1).id).toBe('second');
    ledger.advance(AT + 400000);
    expect(ledger.data.shows.closed).toEqual({ grass: 1, second: 1 });
    expect(ledger.data.shows.seen).toEqual({ grass: 1, second: 1 });
  });
  test('Sora covers four approved signs over three departures without changing the first choice of a new party', () => {
    const s = make('sora');
    for (const [id, x] of [
      ['third', 4],
      ['fourth', 16],
    ] as const) {
      s.park.buildings.push(building(id, 'habitat-grassland', x, 8));
      s.park.dinosaurs.push({ ...dinosaur('d-' + id), positionX: x + 1 });
    }
    const all = ['grass', 'second', 'third', 'fourth'];
    s.design.zones = all.map((id) => ({ id, name: id, buildings: [id] }));
    for (const z of s.design.zones)
      z.program = validateGuestProgram(
        {
          kind: 'sora',
          slot: 0,
          plans: [{ primary: z.id, mode: 'alternate' }],
        },
        s.context,
        z,
        s.design,
      );
    const ledger = new TrafficLedger(null, s.park.growthJournal, Infinity);
    const snap = admissionSnapshot(s.park, AT);
    ledger.configure(
      s.park,
      snap,
      admissionDiagnosis(snap, undefined, AT).exhibits,
      new Set(all),
      AT,
    );
    for (let boat = 0; boat < 3; boat++) {
      const departAt = AT + boat * 180000;
      for (let seat = 0; seat < 4; seat++) {
        const g = ledger.offer(1 + seat + boat * 4, departAt + seat, 120, 'grass', 'grass', false, {
          price: 3,
          online: true,
          ferry: { departAt, gateAt: departAt, seat },
        });
        if (seat % 2 === 0) expect(g.id).toBe('grass');
      }
    }
    ledger.advance(AT + 600000);
    expect(ledger.data.shows.wave).toBe(3);
    expect(ledger.data.shows.seen).toEqual({ grass: 2, second: 2, third: 1, fourth: 1 });
  });
  test('Sora carries persistent wave and the same paid tickets through offline partitions', async () => {
    const single = make('sora'),
      split = make('sora'),
      base = make('sora');
    for (const s of [single, split])
      s.activate({ primary: 'grass', secondary: 'second', mode: 'alternate', retry: true });
    for (const s of [single, split, base]) {
      s.park.onlineUntil = new Date(AT);
      s.park.harborService = { firstSailingAt: AT };
    }
    await single.settle(7200);
    for (const t of [40, 177, 333, 621, 960, 2222, 5401, 7200]) await split.settle(t);
    await base.settle(7200);
    expect(single.park.totalAdmissionGold).toBe(base.park.totalAdmissionGold);
    expect(single.traffic().shows.wave).toBeGreaterThan(2);
    expect(single.traffic().shows).toEqual(split.traffic().shows);
    expect(single.park.totalAdmissionGold).toBe(split.park.totalAdmissionGold);
  });
  test('Mateo withholds only new bookings during observation and reserves a real rest clock for a local event', async () => {
    const s = make('mateo', 50);
    s.station();
    const trial = s.activate({ primary: 'station', mode: 'trial' });
    expect(trial.mounts).toEqual(['para']);
    await s.settle(31);
    const result = s.traffic().races[0];
    expect(result).toMatchObject({ dinosaur: 'para', at: AT + 30000 });
    expect(result.skipped).toBeFalsy();
    expect(s.park.rideVenues[0].nextAvailableAt?.getTime()).toBe(result.restUntil);
    expect(s.park.rideVenues[0].totalGold).toBe(0);
    await s.settle(65);
    expect(s.traffic().races).toHaveLength(1);
    s.context.now = AT + 65000;
    s.activate({ primary: 'station', mode: 'observe' });
    await s.settle(600);
    expect(s.park.rideVenues[0].totalRiders).toBe(0);
    expect((await guestReport(s.context, s.design)).rides[0].best).toBeDefined();
  });
  test.each([30, 31])(
    'Mateo does not lose local events at a full vault or an exact save boundary (%i seconds)',
    async (seconds) => {
      const s = make('mateo');
      s.station();
      s.currency.gold = 25000;
      s.activate({ primary: 'station', mode: 'trial' });
      await s.settle(seconds);
      expect(s.traffic().races[0]).toMatchObject({ at: AT + 30000 });
      const rest = s.traffic().races[0].restUntil;
      await s.settle(120);
      expect(s.traffic().races).toHaveLength(1);
      expect(s.park.rideVenues[0].nextAvailableAt?.getTime()).toBe(rest);
      expect(s.park.totalAdmissionGold).toBe(0);
      expect(s.park.rideVenues[0].totalGold).toBe(0);
    },
  );
  test('Mateo schedules five independent starts without awarding riders or gold for a local event', () => {
    const s = make('mateo');
    s.station();
    const entrants = ['station2', 'station3', 'station4', 'station5'];
    const species = ['edmontosaurus', 'corythosaurus', 'triceratops', 'saurolophus'];
    s.zone.buildings.push(...entrants);
    for (const [index, id] of entrants.entries()) {
      const mount = {
        ...dinosaur('d-' + id, species[index]),
        positionX: 2 + 4 * index,
        positionY: 3,
      };
      s.park.buildings.push(building('home-' + id, 'habitat-grassland', mount.positionX - 1, 2));
      s.park.dinosaurs.push(mount);
      s.park.buildings.push(building(id, PARK_DINOSAUR_RIDES.buildingTypeId, 4 + index * 2, 12));
      s.park.rideVenues.push({
        ...s.park.rideVenues[0],
        id,
        buildingId: id,
        dinosaurId: mount.id,
        speciesId: mount.speciesId,
      });
    }
    s.activate({ primary: 'station', mode: 'trial', entrants });
    const { entries } = mateoSchedule(s.park, s.park.rideVenues, AT);
    expect(entries.map((e) => (e.at - AT) / 1000)).toEqual([30, 75, 120, 165, 210]);
    const rides = new ParkRideSettlement(s.park.rideVenues);
    rides.setOperatingVenuePrices(new Map(s.park.rideVenues.map((v) => [v.id, 10])));
    const history: typeof entries = [];
    for (const e of entries) runTrial(rides, entries, history, e.at);
    expect(history.every((e) => !e.skipped)).toBe(true);
    expect(rides.checkout(AT + 600000, 100)).toBe(0);
    expect(rides.paid).toEqual([]);
  });
  test('Mateo preserves a pre-existing sale and rejects an incompatible race or early rest termination', () => {
    const s = make('mateo');
    s.station();
    const rides = new ParkRideSettlement(s.park.rideVenues);
    rides.setOperatingVenuePrices(new Map([['venue', 10]]));
    expect(rides.offerToPaidVisitor(20, AT, 120)).toBeDefined();
    rides.observation.add('venue');
    expect(rides.reserveTrial('station', 'para', AT + 10000, AT + 90000)).toBe(false);
    expect(rides.checkout(AT + 30000, 100)).toBe(6);
    expect(rides.reserveTrial('station', 'para', AT + 45000, AT + 90000)).toBe(false);
    expect(rides.offerToPaidVisitor(40, AT + 60000, 120)).toBeUndefined();
  });
  test('Mateo keeps the current reservation when saving a draft and does not create a second trial during rest', async () => {
    const s = make('mateo');
    s.station();
    const trial = s.activate({ primary: 'station', mode: 'trial' });
    const draft = { ...trial, plans: [...trial.plans, { mode: 'observe', primary: 'station' }] };
    s.context.now += 10000;
    const write = (repeat = false) =>
      validateGuestProgram({ ...draft, repeat }, s.context, s.zone, s.design);
    expect(write().since).toEqual(AT);
    expect(() => write(true)).toThrow('마지막 출전');
    await s.settle(31);
    const rest = s.traffic().races[0].restUntil;
    s.context.now = AT + 31000;
    s.zone.program = write(true);
    await s.settle(62);
    expect(s.traffic().races.map((r) => !!r.skipped)).toEqual([false, true]);
    expect(s.park.rideVenues[0].nextAvailableAt!.getTime()).toBe(rest);
  });
  test('Mateo #38 reports a short visit when an otherwise eligible ride is too far from the gate', async () => {
    const s = make('mateo');
    s.station();
    s.policy.active.push(38);
    s.activate({ primary: 'station', mode: 'ride' });
    Object.assign(s.home('station'), { positionX: 0, positionY: 0 });
    const remote = await guestReport(s.context, s.design);
    expect(remote.rides[0].reason).toBeUndefined();
    expect(remote.message).toContain('가능한 전시 0/2곳');
    Object.assign(s.home('station'), { positionX: 14, positionY: 14 });
    const near = await guestReport(s.context, s.design);
    expect(near.message).toMatch(/가능한 전시 [12]\/2곳/);
  });
  test('Sora #12 retains a non-approved policy target instead of introducing a different animal', () => {
    const s = make('sora', 45);
    Object.assign(s.policy, { target: 'parasaurolophus' });
    s.activate({ primary: 'second', mode: 'focus', species: 'iguanodon' });
    const ledger = new TrafficLedger(null, s.park.growthJournal, Infinity),
      snap = admissionSnapshot(s.park, AT);
    ledger.configure(
      s.park,
      snap,
      admissionDiagnosis(snap, undefined, AT).exhibits,
      new Set(['grass', 'second']),
      AT,
    );
    for (let n = 1; n <= 4; n++)
      expect(
        ledger.offer(n, AT + n, 120, 'grass', 'grass', false, {
          price: 3,
          online: true,
          ferry: { departAt: AT, gateAt: AT, seat: n },
        }).id,
      ).toBe('grass');
    ledger.advance(AT + 200000);
    expect(ledger.data.shows.closed).toEqual({});
  });
  test('Alex protects a newly moved adult for a day and opens regular visits after adaptation', async () => {
    const s = make('alex', 45);
    const d = s.park.dinosaurs[0];
    d.createdAt = new Date(AT - 86400001);
    let value: { adapting?: boolean } | undefined;
    Object.assign(s.tx.storyFlag, {
      findUnique: async () => (value ? { value } : null),
      upsert: async ({ create }: { create: { value: typeof value } }) => {
        value = create.value;
      },
    });
    s.activate({ primary: 'grass', mode: 'watch' });
    await recordPolicyFeeding(s.context.tx, s.park, d, new Date(AT));
    expect(value?.adapting).toBeUndefined();
    Object.assign(s.park.dinosaurs[1], {
      positionX: 10,
      positionY: 10,
      createdAt: new Date(AT - 86400001),
    });
    for (const elapsed of [1, 60000, 86399000, 86400001]) {
      await recordPolicyFeeding(s.context.tx, s.park, d, new Date(AT + elapsed));
      expect(!!value?.adapting).toEqual(elapsed < 86400000);
    }
  });
});
