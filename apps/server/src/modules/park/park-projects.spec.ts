import { assessPlacement } from '../dinosaur/dinosaur.service';
import { isConnectedResearch } from '../research/technology-progress';
import { AT, world, building, busyHarborWorld } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { journal, OutcomeLedger } from './park-outcomes';
import {
  monday,
  projectArrival,
  projectBoundaries,
  projectInterval,
  reviewTour,
  startProjects,
  startTour,
  TOUR_MS,
  WEEK,
  weekAt,
  weekEnd,
  type ProjectArea,
} from './park-projects';
import { projectInvestment } from './park-project-advice';
import type { ScoutWorld } from '../exploration/scout-world';

const expanded = Array.from({ length: 16 }, (_, i) => ({ x: i % 4, y: Math.floor(i / 4) })).filter(
  (t) => t.x === 3 || t.y === 3,
);
const license = { technologyId: 'care-giant', level: 1, completesAt: new Date(AT) };
const hour = 3600000;
const start = Date.parse('2026-12-14T00:00:00+09:00');
const grass: ProjectArea = {
  id: 'grass',
  name: '파라',
  type: 'habitat-grassland',
  caredAt: start,
  comfortable: true,
  reason: '',
  crowd: 0,
  satisfaction: 85,
  tourBlock: '',
};
const fish = { ...grass, id: 'marine', type: 'marine', name: '해양관' };
describe('park projects after level 50', () => {
  it('carries 29 visits across promotion and records the 30th without another level action', () => {
    const park = world();
    const j = journal(null);
    const key = 'species:parasaurolophus';
    for (const [level, amount] of [
      [49, 29],
      [50, 1],
      [50, 1],
    ]) {
      const at = AT + (level - 49) * 300000;
      const ledger = new OutcomeLedger(j, level, at);
      ledger.begin(park, admissionSnapshot(park, at), at, 1, new Set(['grass']), true);
      for (let i = 1; i <= amount; i++) ledger.offer(i, at + i * 100, 120);
      ledger.end(at + 120000, at + 120000);
      expect(ledger.actions).toHaveLength(0);
      expect(j.counts[key]).toBe(level === 49 ? 29 : 30);
    }
    expect(j.projects?.visits.parasaurolophus).toBe(2);
    expect(j.earned[key]).toBeDefined();
  });
  it('extends only the short first week, with an exclusive Korean Monday boundary', () => {
    expect(monday(start - 1)).toBe(start - WEEK);
    expect(monday(start)).toBe(start);
    const end = start + WEEK;
    expect(startProjects(end - 72 * hour).firstEnd).toBe(end);
    const sunday = startProjects(end - 1);
    expect(weekEnd(sunday, end)).toBe(end + WEEK);
    expect(weekAt(sunday, end - 1)).toBe(weekAt(sunday, end));
    expect(weekAt(sunday, end)).not.toBe(weekAt(sunday, end + WEEK));
    const points = new Set<number>();
    projectBoundaries(sunday, points, end - 1, end + WEEK * 3);
    expect([...points]).toEqual([end + WEEK, end + WEEK * 2]);
  });
  it.each([1, 2, 12])(
    'uses separate paid intervals for operations, care and lineage views in %i batches',
    (n) => {
      const p = startProjects(start);
      const w = weekAt(p, start);
      const tick = (2 * hour) / n;
      for (let i = 0; i < n; i++) {
        const from = start + tick * i;
        const times = Array.from({ length: 120 / n }, (_, k) => from + 60000 * (k + 1));
        projectInterval(p, [grass], from, from + tick, new Map([['grass', times]]), () => ['para']);
        if ((i + 1) * tick === hour) {
          expect(w.operations).toBe('파라');
          expect(w.care).toBeUndefined();
        }
      }
      expect(w.operations).toBe('파라');
      expect(w.care).toBe('파라');
      expect(w.visits.para).toBeUndefined();
      projectInterval(
        p,
        [grass],
        start + 2 * hour,
        start + 3 * hour,
        new Map([['grass', Array(60).fill(start + 3 * hour)]]),
        () => ['para'],
      );
      expect(w.visits.para).toBe(60);
    },
  );
  it('does not grant care for last week’s feeding, unsafe exhibits, or empty time', () => {
    const p = startProjects(start);
    const a = { ...grass, comfortable: false };
    const run = (area: ProjectArea, offset: number, n: number) =>
      projectInterval(
        p,
        [area],
        start + offset * hour,
        start + (offset + 12) * hour,
        new Map([['grass', Array(n).fill(start + (offset + 1) * hour)]]),
        () => [],
      );
    run({ ...a, caredAt: start - 1 }, 0, 250);
    run({ ...a, reason: '사육 스트레스 주의' }, 12, 250);
    run(a, 24, 0);
    expect(weekAt(p, start).care).toBeUndefined();
    run(a, 36, 250);
    expect(weekAt(p, start).care).toBe('파라');
  });
  it('requires three eligible sites for the opening, and keeps completed records', () => {
    const p = startProjects(start);
    const areas = [grass, fish, { ...grass, id: 'third' }];
    for (const a of areas) for (let k = 0; k < 30; k++) projectArrival(p, a.id, [], start + k, 3);
    projectInterval(p, areas, start, start + hour - 1, new Map(), () => []);
    expect(p.opening.completed).toBeUndefined();
    projectInterval(p, areas, start + hour - 1, start + hour, new Map(), () => []);
    projectInterval(p, [], start + hour, start + hour * 2, new Map(), () => []);
    expect(p.opening.completed).toBe(start + hour);
  });
  it('stops promotion of unsafe or removed targets and respects the half hour cutoff', () => {
    for (const active of [[grass, { ...fish, tourBlock: '사육 스트레스 주의' }], [grass]]) {
      const p = startProjects(start);
      projectArrival(p, 'marine', [], start - 1, 2);
      startTour(p, [grass, fish], fish, start);
      const points = new Set<number>();
      projectBoundaries(p, points, start, start + hour);
      expect([...points]).toEqual([start + TOUR_MS]);
      projectArrival(p, fish.id, [], start + 1000, 2);
      reviewTour(p, active, start + 2000);
      projectArrival(p, fish.id, [], start + 2000, 2);
      expect(p.tour?.before.marine.guests).toBe(1);
      expect(p.tour?.after.marine.guests).toBe(1);
      expect(p.tour?.stop).toBeTruthy();
    }
  });
  it('redirects the lab 12 quote through the actual vault 3 price', () => {
    const vault = building('vault', 'operation-vault', 1, 2);
    vault.level = 2;
    const park = { buildings: [vault] };
    const w = {
      park,
      labLevel: 11,
      research: new Map([['ops-engineering', 2]]),
    } as unknown as ScoutWorld;
    const quote = (goldCapacity: number) =>
      projectInvestment(w, { goldCapacity, capacityPerMaterial: 600 });
    expect(quote(43750)).toMatchObject({
      label: '금고 Lv.3 강화',
      reason: expect.stringContaining('17,500'),
    });
    expect(quote(62500)).toMatchObject({
      label: '연구소 Lv.12 강화',
      reason: expect.stringContaining('48,000'),
    });
  });

  it.each(['closed', 'recovery', 'full'])('suspends opening and special visits when %s', (mode) => {
    const park = busyHarborWorld();
    const snap = admissionSnapshot(park, AT);
    const safe = new Set(snap.exhibits.keys());
    expect(safe.size).toBeGreaterThanOrEqual(3);
    const j = journal(null);
    const l = new OutcomeLedger(j, 50, AT);
    const p = j.projects!;
    const active = { ...grass, id: [...safe][0] };
    startTour(p, [active], active, AT);
    j.walk.push({ id: active.id, ticket: 5, at: AT + 20000 });
    l.begin(
      park,
      { ...snap, admittingVisitors: mode !== 'closed', isRecovery: mode === 'recovery' },
      AT,
      1,
      safe,
      mode !== 'full',
    );
    l.offer(6, AT + 30000, 120);
    l.end(AT + hour, AT + hour);
    expect(j.walk).toHaveLength(0);
    expect(p.opening.ms).toBe(0);
    expect(p.tour?.end).toBe(AT);
    expect(Object.keys(p.visits)).toHaveLength(0);
  });
  it('offers one giant program at research rank 2 and never stacks it with the previous program', () => {
    const park = busyHarborWorld();
    for (const b of park.buildings.filter((b) => b.typeId === 'habitat-grassland')) {
      b.level = 15;
      b.habitatTiles = expanded;
    }
    const giants = ['brachiosaurus', 'diplodocus', 'argentinosaurus'];
    park.dinosaurs.forEach((d, i) => {
      d.speciesId = [...giants, 'parasaurolophus', 'iguanodon', 'triceratops'][i % 6];
    });
    const theme = (level: number, themedExhibition: string | null) =>
      admissionSnapshot(
        {
          ...park,
          themedExhibition,
          technologyResearch: [
            license,
            { technologyId: 'ops-exhibitions', level, completesAt: new Date(AT) },
          ],
        },
        AT,
      );
    const base = theme(2, null);
    expect(theme(1, 'giant-footprints').themedExhibition.active).toBe(false);
    const giant = theme(2, 'giant-footprints');
    expect(giant.themedExhibition.giants?.missing).toEqual([]);
    expect(giant.demand).toBeCloseTo(base.demand * 1.06, 1);
    expect(theme(2, 'herbivore-friends').demand).toBeCloseTo(base.demand * 1.03, 1);
    park.dinosaurs = park.dinosaurs.filter((d) => d.speciesId !== giants[1]);
    expect(theme(2, 'giant-footprints').themedExhibition.active).toBe(false);
  });
  it('continues to count normal visits when the previous week ends during a walk', () => {
    const park = world();
    const j = journal(null);
    const at = start + WEEK;
    const l = new OutcomeLedger(j, 50, start);
    const open = (t: number) =>
      l.begin(park, admissionSnapshot(park, t), t, 1, new Set(['grass']), true);
    open(at - 5000);
    j.walk.push({ ticket: 11, id: 'grass', at });
    l.end(at, at);
    expect(j.walk).toHaveLength(1);
    open(at);
    l.end(at + 5000, at + 5000);
    expect(j.projects?.visits.parasaurolophus).toBe(1);
    expect(j.walk).toHaveLength(0);
  });

  it('checks the license, species minimum, and continuous clear area before a giant moves in', () => {
    const park = world(),
      grass = park.buildings[0],
      animal = park.dinosaurs[0];
    expect(isConnectedResearch('care-giant', 1)).toBe(true);
    expect(isConnectedResearch('care-giant', 2)).toBe(true);
    animal.speciesId = 'argentinosaurus';
    animal.isInPark = false;
    const placement = () => assessPlacement(park, animal, { x: 9, y: 9 }, AT);
    expect(placement()?.issues[0]).toMatchObject({
      message: expect.stringContaining('거대종 사육'),
    });
    park.technologyResearch = [license];
    expect(placement()?.issues[0]).toMatchObject({ message: expect.stringContaining('Lv.15') });
    grass.level = 15;
    expect(placement()?.issues[0]).toMatchObject({
      message: expect.stringContaining('초원을 넓히고'),
    });
    grass.habitatTiles = expanded;
    expect(placement()?.status).not.toBe('blocked');
    animal.isInPark = true;
    expect(admissionSnapshot(park, AT).exhibitedDinosaurIds).toContain(animal.id);
    park.technologyResearch = [];
    grass.level = 1;
    animal.speciesId = 'triceratops';
    expect(admissionSnapshot(park, AT).exhibitedDinosaurIds).toContain(animal.id);
  });
});
