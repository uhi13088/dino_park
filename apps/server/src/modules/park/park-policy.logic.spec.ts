import {
  PARK_POLICIES,
  PARK_POLICY_PLANS,
  PARK_GUIDE_MISSIONS,
  availablePreset,
} from '@dino-park/game-data';
import {
  PARK_LEADER_IDS,
  policySlots,
  type ParkGuideMissionView,
  type PolicyReading,
} from '@dino-park/shared';
import { policyPlan, policyState } from './policy-types';
import { registerCards, changePlan, policyAdvice, policySchedule } from './park-policy.logic';
import { journal, asJournalJson } from './park-outcomes';

const complete = PARK_GUIDE_MISSIONS.map((m, i) => ({
  ...m,
  status: i % 2 ? 'claimable' : 'claimed',
  storageBlocked: !!(i % 2),
})) as ParkGuideMissionView[];
function awarded() {
  const s = policyState(null);
  registerCards(s, 111, complete, [5, 6, ...Array.from({ length: 14 }, (_, i) => 37 + i)]);
  return s;
}
const reading = (id: number, status: PolicyReading['status'] = 'ready'): PolicyReading => ({
  id,
  status,
  summary: '조건 ' + id,
});
test('지급은 미션 증거와 실측 업적만. 보관 한도와 재접속은 무관', () => {
  const s = policyState(null);
  registerCards(s, 55, [], []);
  expect(Object.keys(s.unlocked)).toEqual(['1', '2', '3', '4']);
  registerCards(s, 100, complete, []);
  expect(Object.keys(s.unlocked)).toHaveLength(34);
  expect(s.unlocked[5]).toBeUndefined();
  expect(s.unlocked[6]).toBeUndefined();
  registerCards(s, 200, [], [5, 6]);
  expect(Object.keys(s.unlocked)).toHaveLength(36);
  registerCards(s, 300, [], [37, 41, 45, 46, 47, 50]);
  expect(s.unlocked[1].at).toBe(55);
  expect(s.unlocked[13].at).toBe(100);
  expect(s.unlocked[37].at).toBe(300);
  expect(s.unlocked[49]).toBeUndefined();
  expect(Object.keys(awarded().unlocked)).toHaveLength(50);
  expect([1, 9, 10, 19, 20, 34, 35, 49, 50].map((level) => policySlots(level))).toEqual([
    2, 2, 3, 3, 4, 4, 5, 5, 6,
  ]);
});

test('소라만 레벨별로 한 자리 더 받고 Lv.50에서 일곱 장까지 확정한다', () => {
  const seven = [1, 2, 3, 4, 5, 6, 7];
  for (const leader of PARK_LEADER_IDS) {
    const extra = leader === 'sora' ? 1 : 0;
    for (const level of [1, 9, 10, 19, 20, 34, 35, 49, 50]) {
      expect(policySlots(level, leader)).toBe(policySlots(level) + extra);
    }
    const s = awarded();
    const equip = (active: number[]) =>
      changePlan(s, { revision: 0, active }, 50, [], 1000, 10, leader);
    expect(() => equip([...seven, 9])).toThrow('자리 수');
    if (leader === 'sora') {
      equip(seven);
      expect(s.active).toEqual(seven);
    } else {
      expect(() => equip(seven)).toThrow('자리 수');
      equip(seven.slice(0, 6));
      expect(s.active).toHaveLength(6);
    }
  }
});
test('50장 1225쌍을 서버에서 직접 장착 검사', () => {
  let blocked = 0;
  let checked = 0;
  for (const a of PARK_POLICIES)
    for (const b of PARK_POLICIES) {
      if (a.id >= b.id) continue;
      const s = awarded();
      checked++;
      const equip = () =>
        changePlan(s, { revision: s.revision, active: [a.id, b.id] }, 50, [], 1000, 10);
      if (a.axis === b.axis) {
        expect(equip).toThrow('한 장만 적용');
        expect(policySchedule(s, 50, []).review).toBe('opening');
        blocked++;
      } else {
        equip();
        expect(s.active).toEqual([a.id, b.id]);
      }
    }
  expect(checked).toBe(1225);
  expect(blocked).toBe(24);
});
test('모든 리더 조합은 보유분으로만 활성화되고 실제 순서를 따른다', () => {
  const seen = new Set<number>();
  let total = 0;
  for (const leader of PARK_LEADER_IDS) {
    for (const plan of PARK_POLICY_PLANS[leader]) {
      const s = awarded();
      total++;
      const subset = availablePreset(plan.ids, { 1: true, 2: true, 3: true, 4: true }, 2);
      expect(subset).toEqual(plan.ids.filter((n) => n <= 4).slice(0, 2));
      const active = availablePreset(plan.ids, s.unlocked, 6);
      active.forEach((id) => seen.add(id));
      changePlan(s, { revision: 0, active }, 50, [], 500, 10);
      const rows = active.map((id) => reading(id)).reverse();
      expect(policyAdvice(rows, s, leader, 0).suggestions[0]).toBe(active[0]);
      const j = journal(null);
      j.policy = s;
      expect(policyPlan(JSON.parse(JSON.stringify(asJournalJson(j)))).active).toEqual(active);
    }
  }
  expect(total).toBe(22);
  expect(seen.size).toBe(50);
});
test('주마다 증거 한 건으로 07~46 한 번만, 예전 저장 미수령과 중복 방지', () => {
  const s = policyState(null);
  const use = (recover: number, week: number) =>
    changePlan(s, { recover, week, revision: s.revision, active: [] }, 50, [1, 2], 8000, 1);
  expect(() => use(50, 1)).toThrow();
  expect(() => use(12, 3)).toThrow();
  use(12, 1);
  expect(() => use(13, 1)).toThrow();
  expect(() => use(12, 2)).toThrow();
  use(13, 2);
  expect(s.unlocked[13].source).toBe('week-2');
});
test('예전 저장의 기본 지급 05·06은 회수하지 않고 첫 회의 뒤 확정 기록도 보존한다', () => {
  const s = policyState(null);
  s.active = [5, 6];
  s.unlocked = { 5: { at: 10, source: 'starter' }, 6: { at: 10, source: 'starter' } };
  registerCards(s, 100, [], []);
  expect(policySchedule(s, 20, []).review).toBe('opening');
  changePlan(s, { revision: 0, active: [6, 5] }, 20, [], 110, 20);
  const restored = policyState(
    JSON.parse(JSON.stringify(asJournalJson({ ...journal(null), policy: s }))),
  );
  registerCards(restored, 120, [], [5, 6]);
  expect(restored.unlocked[5]).toEqual({ at: 10, source: 'starter' });
  expect(restored.unlocked[6]).toEqual({ at: 10, source: 'starter' });
  expect(restored.active).toEqual([6, 5]);
  expect(policySchedule(restored, 20, []).review).toBe('locked');
  expect(() => changePlan(restored, { revision: 1, active: [5, 6] }, 20, [], 130, 30)).toThrow(
    '다음 레벨',
  );
});

test('같은 구성 저장과 목표·직접 관리·일시정지·무음 설정은 기회를 쓰거나 만들지 않는다', () => {
  const s = awarded();
  changePlan(s, { revision: 0, active: [], reserve: 1000 }, 1, [], 1, 0);
  expect(policySchedule(s, 1, []).review).toBe('opening');
  changePlan(s, { revision: 1, active: [1, 2] }, 1, [], 2, 0);
  const same = {
    active: [1, 2],
    reserve: 500,
    goal: 'facility:research-dna-lab:2',
    manual: ['h1'],
  };
  changePlan(s, { ...same, revision: 2, paused: true, dismiss: 'message' }, 1, [], 3, 0);
  expect(s).toMatchObject({ ...same, paused: true, skipped: 'message' });
  changePlan(s, { ...same, revision: 3, paused: false }, 1, [], 4, 0);
  expect(policySchedule(s, 1, []).review).toBe('locked');
  expect(() => changePlan(s, { revision: 4, active: [] }, 1, [], 5, 0)).toThrow('다음 레벨');
  changePlan(s, { revision: 4, active: [1, 2] }, 2, [], 6, 0);
  expect(policySchedule(s, 2, []).review).toBe('level');
  changePlan(s, { revision: 5, active: [2, 1] }, 2, [], 7, 0);
  expect(policySchedule(s, 2, []).review).toBe('locked');
  expect(policySchedule(s, 3, []).review).toBe('level');
  changePlan(s, { revision: 6, active: [2, 4] }, 35, [], 8, 0);
  expect(() => changePlan(s, { revision: 7, active: [2, 3] }, 35, [], 9, 0)).toThrow('다음 레벨');
});

test('Lv.50의 네 기념 기록은 각 한 번만, 합쳐서 달성하면 한 번만 갱신한다', () => {
  const s = policyState(null);
  registerCards(s, 1, [], []);
  changePlan(s, { revision: 0, active: [1] }, 49, [], 1, 0);
  registerCards(s, 2, [], [37, 46]);
  expect(policySchedule(s, 49, []).review).toBe('locked');
  expect(policySchedule(s, 50, []).review).toBe('level');
  changePlan(s, { revision: 1, active: [2] }, 50, [], 2, 0);
  for (const id of [47, 48, 49, 50]) {
    registerCards(s, id, [], [id]);
    expect(policySchedule(s, 50, []).review).toBe('milestone');
    changePlan(s, { revision: s.revision, active: [id] }, 50, [], id, 0);
    registerCards(s, id + 1, [], [id]);
    expect(policySchedule(s, 50, []).review).toBe('locked');
  }
  const batch = policyState(null);
  registerCards(batch, 1, [], []);
  changePlan(batch, { revision: 0, active: [1] }, 49, [], 1, 0);
  registerCards(batch, 2, [], [47, 48, 49, 50]);
  changePlan(batch, { revision: 1, active: [49] }, 50, [1, 2], 3, 0);
  expect(policySchedule(batch, 50, [1, 2]).review).toBe('locked');
  expect(() => changePlan(batch, { revision: 2, active: [48] }, 50, [1, 2], 4, 0)).toThrow(
    '변경 비용',
  );
});

test('주간 완료 기록이 늘어나면 한 번 무료로 편성하고 누락 카드 수령으로 기회를 늘리지 않는다', () => {
  const s = policyState(null);
  registerCards(s, 1, [], []);
  changePlan(s, { revision: 0, active: [1] }, 50, [], 1, 0);
  expect(policySchedule(s, 50, [10]).review).toBe('project');
  changePlan(s, { revision: 1, active: [1], week: 10, recover: 12 }, 50, [10], 2, 0);
  expect(policySchedule(s, 50, [10]).review).toBe('project');
  changePlan(s, { revision: 2, active: [12] }, 50, [10, 20, 30], 3, 0);
  changePlan(s, { revision: 3, active: [12], week: 20, recover: 13 }, 50, [10, 20, 30], 4, 0);
  expect(policySchedule(s, 50, [10, 20, 30]).review).toBe('locked');
  expect(policySchedule(s, 50, [10, 20, 30, 40]).review).toBe('project');
});

test('10명 체험은 정규 편성과 독립적이며 중단·복원으로 연장하거나 누적할 수 없다', () => {
  const s = awarded();
  changePlan(s, { revision: 0, active: [], trial: 5 }, 10, [], 1, 80);
  expect(s.throughTicket).toBe(90);
  expect(policySchedule(s, 10, [])).toEqual({
    review: 'opening',
    trialAvailable: false,
    goldCost: 0,
  });
  changePlan(s, { revision: 1, active: [1] }, 10, [], 2, 81);
  expect(() => changePlan(s, { revision: 2, active: [1], trial: 13 }, 11, [], 3, 82)).toThrow(
    '연장',
  );
  expect(s.throughTicket).toBe(90);
  changePlan(s, { revision: 2, active: [1], trial: 0 }, 11, [], 4, 83);
  expect(policySchedule(s, 11, [])).toEqual({ review: 'level', trialAvailable: true, goldCost: 0 });
  changePlan(s, { revision: 3, active: [2], trial: 12 }, 50, [1, 2], 5, 84);
  expect(s.throughTicket).toBe(94);
  changePlan(s, { revision: 4, active: [2], paused: true }, 50, [1, 2], 6, 85);
  const restored = policyState(
    JSON.parse(JSON.stringify(asJournalJson({ ...journal(null), policy: s }))),
  );
  expect(restored.once).toBeUndefined();
  expect(policySchedule(restored, 50, [1, 2])).toEqual({
    review: 'locked',
    trialAvailable: false,
    goldCost: 5000,
  });
  expect(() =>
    changePlan(restored, { revision: 5, active: [2], trial: 5 }, 50, [1, 2], 7, 86),
  ).toThrow();
  expect(policySchedule(restored, 50, [1, 2, 3])).toEqual({
    review: 'project',
    trialAvailable: true,
    goldCost: 0,
  });
});
test('같은 버전 덮어쓰기와 미획득·같은 결정·자리 초과 방지, 안전·자금·무음 제어', () => {
  const s = policyState(null);
  registerCards(s, 20, [], []);
  expect(() => changePlan(s, { revision: 0, active: [13] }, 1, [], 22, 8)).toThrow();
  expect(() => changePlan(s, { revision: 0, active: [1, 2, 3] }, 1, [], 22, 8)).toThrow();
  expect(() => changePlan(s, { revision: 0, active: [1, 4], trial: 5 }, 1, [], 22, 8)).toThrow();
  registerCards(s, 24, [], [5]);
  changePlan(s, { revision: 0, active: [1, 4], trial: 5 }, 1, [], 25, 8);
  expect(s.throughTicket).toBe(18);
  expect(() => changePlan(s, { revision: 0, active: [] }, 1, [], 26, 9)).toThrow();
  const rows = [reading(2), { ...reading(4), cost: 300 }];
  const reply = policyAdvice(rows, s, 'leo', 200);
  expect(rows[1].status).toBe('blocked');
  expect(reply.suggestions).toEqual([2]);
  s.skipped = reply.key;
  expect(policyAdvice([reading(2)], s, 'leo').suggestions).toEqual([]);
  changePlan(s, { revision: 1, active: [1, 4], paused: true }, 1, [], 28, 9);
  expect(s.once).toBeUndefined();
  expect(policyPlan({ policy: s }).active).toEqual([]);
  expect(policyAdvice([reading(2), reading(11, 'urgent')], s, 'leo').suggestions).toEqual([11]);
});

test('같은 제안의 대기 시간만 달라지면 다시 묻지 않고 새 대상이나 위험은 즉시 알린다', () => {
  const s = awarded();
  const route = (n: number, target = 'a') => ({
    ...reading(5),
    summary: '줄에서 ' + n + '초를 기다려요.',
    target,
  });
  s.skipped = policyAdvice([route(15)], s, 'sora').key;
  expect(policyAdvice([route(13)], s, 'sora').suggestions).toEqual([]);
  expect(policyAdvice([route(13, 'b')], s, 'sora').suggestions).toEqual([5]);
  expect(policyAdvice([route(13), reading(11, 'urgent')], s, 'sora').suggestions).toEqual([11]);
});
test('개별 전시 직접 지정은 전역 일시정지와 카드 교체 후에도 유지한다', () => {
  const s = awarded();
  changePlan(s, { active: [5], revision: 0, manual: ['h1'] }, 20, [], 0, 1);
  changePlan(s, { active: [12], paused: true, revision: 1 }, 21, [], 5, 1);
  expect(policyPlan({ policy: s })).toMatchObject({ manual: ['h1'], active: [] });
  changePlan(s, { active: [12], paused: false, revision: 2, manual: [] }, 21, [], 10, 1);
  expect(policyPlan({ policy: s })).toMatchObject({ manual: [], active: [12] });
});
