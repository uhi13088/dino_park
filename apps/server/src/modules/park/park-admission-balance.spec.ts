import {
  GOLD_VAULT_ID,
  PARK_GROWTH_OPERATIONS_MILESTONES,
  RESEARCH_LAB_ID,
} from '@dino-park/game-data';
import {
  getOfflineAdmissionRate,
  getOfflineMaintenanceRate,
  PARK_ADMISSION,
  PARK_HARBOR,
} from '@dino-park/shared';
import { getStorageLimits } from '../economy/park-storage-limits';
import { AT, building, dinosaur } from './park-admission.fixtures';
import { admissionDiagnosis, admissionSnapshot } from './park-admission.logic';
import { setup } from './park-operations.fixtures';

// Keep the old price local to this suite. Both runs execute the real queue, vault and
// upkeep settlement with new fixtures, including all sales after the other run fills up.
jest.mock('@dino-park/shared', () => {
  const shared = jest.requireActual<typeof import('@dino-park/shared')>('@dino-park/shared');
  return { ...shared, PARK_ADMISSION: { ...shared.PARK_ADMISSION } };
});

// Default: first-hour regressions. PARK_ADMISSION_REPORT=twice runs two daily half-hour
// sessions. PARK_ADMISSION_REPORT=1 also replays the historical rates on each schedule.
const report = process.env.PARK_ADMISSION_REPORT;
const extended = report === '1' || report === 'twice';

// Compare the same 10,000 gold opening balance, without purchases, bonuses or ancillary sales.
// These are operating parks, not a simulation of the cost of constructing each layout.
const parks = [
  { level: 1, exhibits: 1, gate: 1, harbor: 1, vault: 1 },
  { level: 10, exhibits: 4, gate: 3, harbor: 2, vault: 3 },
  { level: 15, exhibits: 6, gate: 5, harbor: 3, vault: 4 },
];
type Layout = (typeof parks)[number];

function scenario({ level, exhibits, gate, harbor, vault }: Layout) {
  const s = setup();
  const { park } = s;
  park.level = level;
  park.isOpen = false;
  park.firstVisitorsRewarded = park.admissionCareCompleted = level > 1;
  park.buildings.find((b) => b.id === 'gate')!.level = gate;
  park.buildings.push({ ...building('vault', GOLD_VAULT_ID, 1, 1), level: vault });
  if (harbor > 1) {
    park.harborService = { targetLevel: harbor, completesAt: AT };
    park.buildings.push(
      building('deck', PARK_ADMISSION.platformTypeId, 13, 8),
      building('hatchery', 'research-hatchery', 1, 14),
      { ...building('lab', RESEARCH_LAB_ID, 4, 14), level: 5 },
      { ...building('security', 'operation-security-center', 7, 14), level: 2 },
    );
  }
  const additions = [
    ['stegoceratops', 'habitat-hybrid-zone', 13, 5],
    ['iguanodon', 'habitat-forest', 3, 8],
    ['triceratops', 'habitat-grassland', 8, 3],
    ['gallimimus', 'habitat-grassland', 3, 3],
    ['edmontosaurus', 'habitat-grassland', 14, 10],
  ] as const;
  for (const [species, habitat, x, y] of additions.slice(0, exhibits - 1)) {
    park.buildings.push(building('pen-' + species, habitat, x, y));
    park.dinosaurs.push({ ...dinosaur(species, species), positionX: x + 1, positionY: y + 1 });
  }
  return s;
}

// Minutes since midnight. Set the exact end of each connected interval without an extra
// heartbeat grace period. A completely offline day starts immediately after opening.
const sessions = {
  twice: [
    [0, 30],
    [720, 750],
  ],
  once: [[0, 60]],
  offline: [],
} as const;
type Mode = keyof typeof sessions;

async function measure(layout: Layout, mode: Mode, policy: 'current' | 'former' | 'full') {
  const s = scenario(layout);
  const { park, currency } = s;
  const offlinePrice = policy === 'former' ? 1 : 3;
  if (policy !== 'current') {
    const shared = jest.requireMock<typeof import('@dino-park/shared')>('@dino-park/shared');
    const { getOfflineAdmissionRate: rate } = shared;
    jest
      .spyOn(shared, 'getOfflineAdmissionRate')
      .mockImplementation((...args) => (args[2] ? rate(...args) : rate(...args) * 3));
    jest.replaceProperty(
      PARK_ADMISSION as { offlineTicketPrice: number },
      'offlineTicketPrice',
      offlinePrice,
    );
  }
  const start = currency.gold;
  const { goldCapacity: cap } = getStorageLimits(park.buildings, AT);
  await s.service.setOpen('user', true);
  const snapshot = admissionSnapshot(park, AT);
  expect(snapshot.exhibits.size).toBe(layout.exhibits);
  expect(snapshot.harbor.level).toBe(layout.harbor);

  let minute = 0;
  let firstHourNet = 0;
  let fullMinute: number | null = null;
  let upkeep = 0;
  let offlineGuests = 0;
  async function advance(toMinute: number, online: boolean) {
    park.onlineUntil = new Date(AT + (online ? toMinute : minute) * 60_000);
    const { visitors, gross, maintenance } = await s.settle(toMinute * 60);
    expect(gross).toBe(visitors * (online ? 3 : offlinePrice));
    expect(park.visitorDepartures.length).toBeLessThanOrEqual(snapshot.occupancyCapacity);
    expect(currency.gold).toBeLessThanOrEqual(cap);
    if (!online) offlineGuests += visitors;
    upkeep += maintenance;
    minute = toMinute;
    if (minute === 60) firstHourNet = currency.gold - start;
    if (currency.gold === cap) fullMinute ??= minute;
  }

  await advance(PARK_HARBOR.openingTravelSeconds / 60, mode !== 'offline');
  expect(park.totalVisitors).toBe(0);
  // Sample just before the first discharge. A departure is scheduled only on paid entry.
  await advance(
    (PARK_HARBOR.openingTravelSeconds + snapshot.visitSeconds) / 60,
    mode !== 'offline',
  );
  const firstPaidSeconds = (park.visitorDepartures[0] - AT) / 1000 - snapshot.visitSeconds;
  expect(firstPaidSeconds).toBeGreaterThan(PARK_HARBOR.openingTravelSeconds);
  if (layout.level === 1) {
    const offlineStart = mode === 'offline' && policy === 'current';
    expect(firstPaidSeconds).toBeCloseTo(offlineStart ? 30 : 20);
    expect(park.visitorDepartures).toHaveLength(offlineStart ? 8 : 24);
  }
  const occupancy = park.visitorDepartures.length;
  const { exhibits } = admissionDiagnosis(snapshot, undefined, AT + minute * 60_000, occupancy);
  expect(exhibits.reduce((n, e) => n + (e.visitors ?? 0), 0)).toBe(occupancy);
  const crowding = Math.max(...exhibits.map((e) => e.crowdingPercent));

  const day = 1440;
  const boundaries = [...new Set([60, ...sessions[mode].flat(), day])].sort((a, b) => a - b);
  async function runDay(offset: number) {
    for (const end of boundaries) {
      if (!extended && end > 60) break;
      const online = sessions[mode].some(([from, to]) => end > from && end <= to);
      while (minute < offset + end) {
        // Jump over time where even a continuously busy gate cannot fill the vault.
        // Near capacity, sample every minute. A full vault pauses admissions and upkeep.
        const room = cap - currency.gold;
        const perMinute = snapshot.gateCapacity * (online ? 3 : offlinePrice);
        const step = Math.max(1, Math.floor(room / perMinute) - 1);
        const next = fullMinute === null ? Math.floor(minute) + step : offset + end;
        await advance(Math.min(next, offset + end), online);
      }
    }
  }
  await runDay(0);
  const net = currency.gold - start;
  expect(net).toBe(park.totalAdmissionGold - upkeep);
  const period = {
    guests: park.totalVisitors,
    offlineGuests,
    gross: park.totalAdmissionGold,
    upkeep,
    net,
  };
  for (let i = 1; extended && i < 14 && fullMinute === null; i++) await runDay(i * day);
  return {
    level: layout.level,
    mode,
    policy,
    offlinePrice,
    offlineShare: policy === 'current' ? '1/3' : '1',
    cap,
    firstPaidSeconds,
    occupancy,
    crowding,
    firstHourNet,
    ...period,
    fullMinute,
  };
}

describe('Crescent Bay admission balance', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('scales paid arrivals after research and caps without changing recovery or upkeep', () => {
    expect(getOfflineAdmissionRate(0, 1)).toBe(0);
    expect(getOfflineAdmissionRate(12, 1)).toBe(4);
    expect(getOfflineAdmissionRate(6, 10)).toBeCloseTo((6 * 16) / 23 / 3);
    expect(getOfflineAdmissionRate(12, 10)).toBeCloseTo((8 * 16) / 23 / 3);
    expect(getOfflineAdmissionRate(36, 8)).toBeCloseTo((36 * 0.8 * 16) / 23 / 3);
    expect(getOfflineAdmissionRate(36, 9)).toBeCloseTo((36 * 0.55 * 16) / 23 / 3);
    expect(getOfflineAdmissionRate(36, 15, false, 5)).toBeCloseTo(
      ((36 * 0.35 * 16) / 23 + 1.8) / 3,
    );
    expect(getOfflineAdmissionRate(36, 50, false, 100)).toBe(12);
    expect(getOfflineAdmissionRate(12, 1, true)).toBe(12);
    expect(getOfflineAdmissionRate(36, 15, true, 5)).toBeCloseTo(36 * 0.35);
    expect(getOfflineMaintenanceRate(1)).toBe(0.5);
    expect(getOfflineMaintenanceRate(15)).toBeCloseTo(8 / 23);
  });

  it('earns the 50 and 70 concurrent visitor milestones on returning to a four-exhibit park', async () => {
    const s = scenario({ level: 6, exhibits: 4, gate: 3, harbor: 1, vault: 1 });
    await s.service.setOpen('user', true);
    const milestones = Object.values(PARK_GROWTH_OPERATIONS_MILESTONES);
    s.park.onlineUntil = new Date(AT);
    await s.settle(180);
    expect(s.park.visitorDepartures).toHaveLength(24);
    for (const { flagId } of milestones) expect(s.storyFlags.has(flagId)).toBe(false);

    s.park.onlineUntil = new Date(AT + 300_000);
    await s.settle(300);
    expect(s.park.visitorDepartures).toHaveLength(72);
    for (const { flagId } of milestones) expect(s.storyFlags.has(flagId)).toBe(true);
  });

  it('earns Lv.7 operations with a single ferry after flow research without changing ticket sales', async () => {
    const outcomes = [];
    for (const flow of [0, 1]) {
      const s = scenario({ level: 7, exhibits: 4, gate: 3, harbor: 1, vault: 1 });
      s.park.buildings.push({ ...building('lab', RESEARCH_LAB_ID, 4, 14), level: 5 });
      s.park.technologyResearch = [
        { technologyId: 'ops-entry', level: 2, completesAt: new Date(AT) },
      ];
      if (flow) {
        s.park.technologyResearch.push({
          technologyId: 'ops-flow',
          level: flow,
          completesAt: new Date(AT),
        });
      }
      await s.service.setOpen('user', true);
      const snapshot = admissionSnapshot(s.park, AT);
      expect(snapshot).toMatchObject({
        visitSeconds: flow ? 110 : 120,
        occupancyCapacity: 84,
        visitorsPerMinute: 36,
      });
      const { flagId } = PARK_GROWTH_OPERATIONS_MILESTONES[7];
      s.park.onlineUntil = new Date(AT + 3600_000);
      await s.settle(120);
      expect(s.park.visitorDepartures).toHaveLength(63);
      expect(s.storyFlags.has(flagId)).toBe(false);
      await s.settle(135);
      expect(s.park.visitorDepartures).toHaveLength(flow ? 66 : 72);
      expect(s.storyFlags.has(flagId)).toBe(true);
      await s.settle(3600);
      outcomes.push([s.park.totalVisitors, s.park.totalAdmissionGold, s.currency.gold]);
    }
    expect(outcomes[0].slice(0, 2)).toEqual([2151, 6453]);
    expect(outcomes[1]).toEqual(outcomes[0]);
  });

  if (extended) {
    it('keeps a gate upgrade profitable with the same six exhibits and two ferries', async () => {
      const layout = { level: 15, exhibits: 6, harbor: 2, vault: 4 };
      const before = await measure({ ...layout, gate: 4 }, 'twice', 'current');
      const after = await measure({ ...layout, gate: 5 }, 'twice', 'current');
      expect(after.guests).toBeGreaterThan(before.guests);
      expect(after.net).toBeGreaterThan(before.net);
      process.stdout.write(JSON.stringify({ gate4: before, gate5: after }) + '\n');
    });
  }

  it.each(
    parks.flatMap((layout) =>
      (['twice', 'once', 'offline'] as const)
        .filter((mode) => report !== 'twice' || mode === 'twice')
        .flatMap((mode) =>
          (['current', 'former', 'full'] as const)
            .filter((policy) => report === '1' || policy === 'current')
            .map((policy) => ({ ...layout, mode, policy })),
        ),
    ),
  )('measures a Lv.$level park with $mode sessions ($policy)', async (layout) => {
    expect(PARK_ADMISSION.ticketPrice).toBe(3);
    expect(PARK_ADMISSION.offlineTicketPrice).toBe(3);
    const row = await measure(layout, layout.mode, layout.policy);
    expect(row.net).toBeGreaterThan(0);
    if (layout.mode === 'offline') expect(row.offlineGuests).toBe(row.guests);
    else expect(row.offlineGuests).toBeLessThan(row.guests);
    if (extended) {
      expect(row.fullMinute).not.toBeNull();
      process.stdout.write(JSON.stringify(row) + '\n');
    }
  });
});
