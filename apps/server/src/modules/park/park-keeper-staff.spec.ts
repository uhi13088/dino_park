import { AT, dinosaur, world } from './park-admission.fixtures';
import { keeperCount, keeperCoverage, keeperPlan, keeperWorkload } from './park-keeper-staff';
import { KeeperSchedule } from './park-keeper-schedule';

const hour = 3_600_000;
const oldHire = { startedAt: AT, employed: true };

it('weights the actual welfare sizes and ignores relief and not-yet-born dinosaurs', () => {
  const residents = [
    dinosaur('small', 'gallimimus'),
    dinosaur(),
    dinosaur('large', 'triceratops'),
    dinosaur('giant', 'brachiosaurus'),
  ];
  expect(residents.map(keeperWorkload)).toEqual([1, 1, 2, 3]);
  const plan = keeperPlan(residents, oldHire, AT);
  expect(plan).toMatchObject({ count: 1, recommended: 2 });
  expect(plan.reason).toContain('중형 7마리');
  expect(plan.addEffect).toContain('4마리 모두');
  expect(plan.removeEffect).toContain('직접');
  expect(plan.priority).toBe(65);
  expect(keeperPlan(residents, undefined, AT).priority).toBe(90);
  expect(keeperPlan([...residents, ...residents], undefined, AT).priority).toBe(95);
  const empty = keeperPlan(
    [
      { ...dinosaur(), isRelief: true },
      { ...dinosaur(), createdAt: new Date(AT + 1) },
    ],
    oldHire,
    AT,
  );
  expect(empty).toMatchObject({ count: 1, recommended: 0, addEffect: null });
  expect(empty.priority).toBe(35);
  expect(keeperPlan([], undefined, AT)).toMatchObject({
    count: 0,
    recommended: 0,
    addEffect: null,
    removeEffect: null,
    priority: 0,
  });
});

it('feeds the hungriest first and uses leftover time for smaller residents in a stable order', () => {
  const residents = [
    { ...dinosaur('late', 'brachiosaurus'), hunger: 90 },
    { ...dinosaur('early', 'brachiosaurus'), hunger: 90, lastFedAt: new Date(AT - hour) },
    { ...dinosaur('z'), hunger: 98 },
    { ...dinosaur('a'), hunger: 50 },
    { ...dinosaur('b'), hunger: 50 },
    { ...dinosaur('relief'), isRelief: true, hunger: 100 },
    dinosaur('full'),
  ];
  const expected = ['z', 'early', 'a'];
  expect(keeperCoverage(residents, 1).map((d) => d.id)).toEqual(expected);
  expect(keeperCoverage([...residents].reverse(), 1).map((d) => d.id)).toEqual(expected);
  expect(keeperCoverage(residents, 2).map((d) => d.id)).toEqual(['z', 'early', 'late', 'a', 'b']);
  expect(keeperCoverage(residents, 0)).toEqual([]);
  expect(residents[0].lastFedAt).toEqual(new Date(AT));
});

it('respects the paid period and carries the team through every later shift', () => {
  const residents = Array.from({ length: 6 }, (_, i) => dinosaur(String(i)));
  const until = AT + 12 * hour;
  const paid = { ...oldHire, prepaidUntil: until };
  expect(keeperCount({ startedAt: AT })).toBe(0);
  expect(keeperCount(oldHire)).toBe(1);
  expect(keeperPlan(residents, paid, until - 1)).toMatchObject({ recommended: 1, addEffect: null });
  expect(keeperPlan(residents, paid, until).recommended).toBe(2);
  const park = world();
  park.buildings[0].habitatEnrichment = {
    revision: 2,
    props: [],
    owned: [],
    keeper: { ...oldHire, count: 2, hiredAt: AT },
  };
  const roster = new KeeperSchedule(park, AT);
  for (const hours of [6, 18, 30, 42, 54, 66]) {
    const at = AT + hours * hour;
    const [job] = roster.take(park, at);
    expect(job.state.keeper).toMatchObject({ count: 2, hiredAt: AT });
    expect(job.next.at).toBe(at);
    roster.complete(job, { fed: 6, completedAt: new Date(at).toISOString() });
  }
});
