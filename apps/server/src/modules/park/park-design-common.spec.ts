import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ParkDesign } from '@dino-park/shared';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import { designEvidence, countTours } from './park-design-evidence';
import { designLimits, editDesign } from './park-design.service';
import type { PolicyContext } from './policy-types';

const zone = (name: string, ...buildings: string[]) => ({ name, buildings, emblem: 'sun' });
const walk = (...stops: string[]) => ({ kind: 'yujin', travel: 'walk', stops });
const savedTraffic = {
  traffic: {
    schema: 1,
    current: [],
    tourOnline: [
      [AT - 1, 'grass', 1, 1],
      [AT, 'grass', 12, 1],
      [AT + 1, 'grass', -1, 0],
      [AT + 2, 'far', 20, 1],
    ],
    tourOffline: [[AT + 3, 'grass', 23, 0]],
  },
  branch: {
    parcelIds: ['p'],
    gate: { x: 3, y: 4 },
    road: { tiles: [] },
    guests: [],
    traffic: {
      schema: 1,
      current: [],
      tourOnline: [[AT, 'branch', 9, 1]],
      tourOffline: [[AT, 'branch', -1, 0]],
    },
  },
};
async function fixture(level = 50) {
  const policy = {
    active: [5, 7],
    revision: 8,
    review: { level: 50 },
    unlocked: { 5: AT, 7: AT },
    weeks: {},
  };
  const park = {
    ...world(),
    level,
    leaderId: 'yujin',
    id: 'park',
    userId: 'user',
    user: { greatFigures: [] },
    technologyResearch: [],
    islandParcelIds: [],
    rideVenues: [],
    dinosaurCollections: [{ speciesId: 'parasaurolophus', firstCollectedAt: new Date(AT) }],
    growthJournal: { policy },
  };
  park.buildings.push(
    building('far', 'habitat-grassland', 2, 2),
    building('north', 'habitat-grassland', 12, 2),
    building('south', 'habitat-grassland', 3, 14),
  );
  park.dinosaurs.push(
    { ...dinosaur('ig', 'iguanodon'), positionX: 3, positionY: 3 },
    { ...dinosaur('relief'), isRelief: true },
  );
  const tx = {
    scoutAssignment: { findMany: jest.fn().mockResolvedValue([]) },
    hatchingQueue: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const ctx = { park, tx, now: AT, gold: 9000, active: policy.active } as unknown as PolicyContext;
  const e = await designEvidence(ctx);
  e.records.push({
    id: 'r_field',
    region: '초원',
    name: '조사',
    detail: '초원 알',
    species: 'iguanodon',
  });
  let d: ParkDesign = { revision: 0, zones: [{ id: 'first', name: '초원', buildings: ['grass'] }] };
  async function save(kind: string, value: unknown, id = 'first', revision = d.revision) {
    // The service only persists the candidate after all validation has succeeded.
    const next = structuredClone(d);
    await editDesign(ctx, next, e, { kind, zone: id, value, revision });
    d = next;
  }
  return {
    ctx,
    policy,
    e,
    save,
    get d() {
      return d;
    },
  };
}
describe('shared park design controls', () => {
  it.each([
    [24, 0, 0],
    [25, 2, 1],
    [34, 2, 1],
    [35, 3, 2],
    [49, 3, 2],
    [50, 4, 4],
  ])('enforces Lv.%i zone and simultaneous program caps', async (level, zones, programs) => {
    expect(designLimits(level)).toEqual({ zones, programs });
    const s = await fixture(level);
    if (!zones) {
      await expect(s.save('zone', zone('동쪽', 'grass'))).rejects.toThrow(BadRequestException);
      return;
    }
    await s.save('program', walk('grass'));
    for (let i = 1; i < zones; i++) {
      const name = '별관' + i;
      const home = ['grass', 'far', 'north', 'south'][i];
      await s.save('add', name);
      const id = s.d.zones[i].id;
      await s.save('zone', zone(name, home), id);
      if (i < programs) await s.save('program', walk(home), id);
      else await expect(s.save('program', walk(home), id)).rejects.toThrow(/동시에/);
    }
    await expect(s.save('add', '한도 밖')).rejects.toThrow(/한도/);
    expect(s.d.zones.filter((z) => z.program)).toHaveLength(programs);
  });
  it('rejects foreign and duplicated zones, buildings, programs, specimens and stale writes', async () => {
    const s = await fixture();
    await expect(s.save('remove', null)).rejects.toThrow();
    await expect(s.save('add', ' 초원 ')).rejects.toThrow();
    await expect(s.save('zone', zone('우리', 'grass'), 'foreign')).rejects.toThrow();
    await expect(s.save('zone', zone('초원', 'grass', 'grass'))).rejects.toThrow();
    await expect(s.save('zone', zone('초원', 'foreign'))).rejects.toThrow();
    await expect(
      s.save('program', { kind: 'ines', parents: ['parasaurolophus', 'iguanodon'] }),
    ).rejects.toThrow();
    await expect(s.save('program', walk('far'))).rejects.toThrow();
    await expect(s.save('sign', 'ig')).rejects.toThrow();
    await expect(s.save('sign', 'relief')).rejects.toThrow();
    await expect(s.save('notes', ['foreign'])).rejects.toThrow();
    await s.save('add', '남쪽');
    const id = s.d.zones[1].id;
    await expect(s.save('zone', zone('남쪽', 'grass'), id)).rejects.toThrow();
    await expect(s.save('zone', zone('남쪽', 'south'), id, 0)).rejects.toThrow(ConflictException);
    expect(s.d.revision).toBe(1);
    expect(s.d.zones[1].buildings).toEqual([]);
  });
  it.each<[number, string, unknown]>([
    [26, 'sign', 'para'],
    [30, 'spotlight', true],
    [31, 'pair', []],
    [32, 'lookout', null],
    [33, 'notes', ['para']],
    [38, 'family', ['ig']],
    [40, 'link', ['first', 'first']],
    [41, 'origins', ['r_field']],
    [44, 'compare', true],
    [46, 'festival', 'species'],
    [49, 'snapshot', 0],
    [50, 'store', { name: '시험', slot: 0 }],
  ])('opens %i only for the actual level', async (lv, kind, value) => {
    const s = await fixture(lv - 1);
    if (kind === 'festival') await s.save('sign', 'para');
    await expect(s.save(kind, value)).rejects.toThrow('Lv.' + lv);
    s.ctx.park.level = lv;
    await s.save(kind, value);
    expect(s.d.revision).toBe(kind === 'festival' ? 2 : 1);
  });
  it('requires evidence for a lineage, viewing spot, regional record, linked zone or festival', async () => {
    const s = await fixture();
    await expect(s.save('festival', 'lineage')).rejects.toThrow();
    await expect(s.save('family', ['ig', 'para'])).rejects.toThrow();
    await expect(s.save('pair', ['para', 'ig'])).rejects.toThrow();
    await expect(s.save('origins', ['para'])).rejects.toThrow();
    await expect(s.save('lookout', 'para')).rejects.toThrow();
    await expect(s.save('link', ['first', 'foreign'])).rejects.toThrow();
    s.e.records.push({
      id: 'r_field2',
      region: '초원',
      name: '조사',
      detail: '초원 알',
      species: 'parasaurolophus',
    });
    await s.save('family', ['ig', 'para']);
    await s.save('festival', 'lineage');
    await s.save('zone', zone('동쪽', 'grass', 'far'));
    await s.save('pair', ['para', 'ig']);
    await s.save('sign', 'para');
    await s.save('compare', true);
    await s.save('zone', zone('서쪽', 'far'));
    expect(s.d.comparison).toBeUndefined();
    expect(s.d.zones[0].sign).toBeUndefined();
    expect(s.d.zones[0].pair).toBeUndefined();
  });
  it('stores a server-derived album, caps at three, and does not roll it back with a preset', async () => {
    const s = await fixture();
    await expect(s.save('snapshot', { stars: ['위조'] })).rejects.toThrow();
    await expect(s.save('snapshot', 1)).rejects.toThrow();
    await s.save('sign', 'para');
    await s.save('snapshot', 0);
    expect(s.d.album?.[0].stars).toEqual(['파라사우롤로푸스']);
    expect(s.d.album?.[0].births).toHaveLength(1);
    await s.save('store', { slot: 0, name: '첫 전시' });
    await s.save('sign', null);
    await s.save('snapshot', 1);
    await s.save('snapshot', 2);
    await expect(s.save('snapshot', 3)).rejects.toThrow();
    await s.save('snapshot', 0);
    await s.save('apply', 0);
    expect(s.d.album).toHaveLength(3);
    expect(s.d.album?.[0].stars).toEqual([]);
    expect(s.d.zones[0].sign).toBe('para');
  });
  it('saves layout alone, validates actual card order, and never bypasses a paid change on restore', async () => {
    const s = await fixture();
    await s.save('program', { ...walk('grass'), trips: [{ depart: AT, id: 'grass' }] });
    await s.save('store', {
      slot: 0,
      name: '산책',
      plan: '아침 산책',
      policy: [2, 9],
      goldCost: 0,
    });
    expect(s.d.presets?.[0].policy).toEqual([5, 7]);
    await s.save('program', null);
    await s.save('zone', zone('보관', 'far'));
    for (const cards of [[7, 5], [5, 9], []]) {
      s.policy.active = cards;
      const prior = structuredClone(s.policy);
      await expect(s.save('apply', 0)).rejects.toThrow(/정책/);
      expect(s.policy).toEqual(prior);
      expect(s.ctx.gold).toBe(9000);
      expect(s.d.zones[0].name).toBe('보관');
    }
    s.policy.active = [5, 7];
    await s.save('apply', 0);
    expect(s.d.zones[0].program).toEqual(walk('grass'));
    expect(s.d.zones[0].buildings).toEqual(['grass']);
    expect(s.d.plan).toBe('아침 산책');
    await s.save('program', null);
    s.ctx.park.leaderId = 'ines';
    await expect(s.save('apply', 0)).rejects.toThrow();
    s.ctx.park.leaderId = 'yujin';
    s.e.buildings = s.e.buildings.filter((b) => b.id !== 'grass');
    await expect(s.save('apply', 0)).rejects.toThrow(/시설/);
  });
  it('separates online and offline, HQ and branch, misses and real arrivals, filters by time and zone', async () => {
    const stats = countTours(savedTraffic, AT);
    expect(stats).toEqual({
      '본점 · 접속': { n: 3, miss: 1, first: 32, served: 2, seen: 2 },
      '본점 · 비접속': { n: 1, miss: 0, first: 23, served: 1, seen: 0 },
      '지점 · 접속': { n: 1, miss: 0, first: 9, served: 1, seen: 1 },
      '지점 · 비접속': { n: 1, miss: 1, first: 0, served: 0, seen: 0 },
    });
    const subset = countTours(savedTraffic, AT, ['grass']);
    expect(subset['본점 · 접속']).toEqual({ n: 2, miss: 1, first: 12, served: 1, seen: 1 });
    expect(subset['지점 · 비접속'].n).toBe(0);
    expect(Object.keys(countTours(null, AT))).toHaveLength(2);
    const s = await fixture();
    s.ctx.park.harborService = savedTraffic;
    await s.save('compare', true);
    expect(s.d.comparison?.counts['본점 · 접속']).toEqual({
      n: 3,
      miss: 1,
      first: 13,
      served: 2,
      seen: 2,
    });
    expect(s.d.comparison?.at).toBe(AT);
  });
});
