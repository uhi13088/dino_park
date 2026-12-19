import { closeViewing, startViewLayout, viewingRecord, viewingReports } from './policy-viewing';

test('두 구간에 각각 10명 초과일 때만 안내하고 다섯 명 이하면 해제한다', () => {
  const report = viewingRecord();
  startViewLayout(report, 'A');
  let clock = 0;
  const sample = (n: number, hidden: number) => {
    for (let i = 0; i < n; i++)
      closeViewing(report, {
        end: ++clock,
        online: true,
        arrived: true,
        sight: true,
        seen: i < hidden ? [] : ['a', 'b'],
        evidence: { generation: report.generation },
      });
  };
  sample(100, 10);
  sample(100, 11);
  expect(report.online.warning).toBe(false);
  sample(99, 11);
  expect(report.online.warning).toBe(false);
  sample(1, 0);
  expect(report.online.warning).toBe(true);
  expect(viewingReports(report, '본점', clock)[0].facts.at(-1)).toMatch('관람 지점');
  sample(100, 6);
  expect(report.online.warning).toBe(true);
  sample(100, 5);
  expect(report.online.warning).toBe(false);
  expect(report.online.recent).toHaveLength(2);
  expect(viewingReports(report, '본점', clock + 7 * 86400000)).toEqual([]);
  clock += 7 * 86400000;
  sample(3, 1);
  expect(report.online.recent).toHaveLength(0);
  expect(report.online.current.n).toBe(3);
});

test('한 표는 한 번 집계하고 다른 전시에서 보인 경우와 미확인 표를 구별한다', () => {
  const r = viewingRecord();
  startViewLayout(r, 'a');
  const t = { online: false, end: 20, seen: [], evidence: { generation: r.generation } };
  closeViewing(r, { ...t, evidence: { ...t.evidence, noSeat: true } });
  closeViewing(r, { ...t, arrived: true });
  closeViewing(r, {
    ...t,
    arrived: true,
    sight: true,
    evidence: { ...t.evidence, laterVisible: true },
  });
  closeViewing(r, {
    ...t,
    arrived: true,
    sight: true,
    evidence: { ...t.evidence, couldStay: true },
  });
  closeViewing(r, { ...t, arrived: true, sight: true, seen: ['a', 'b'] });
  closeViewing(r, { ...t, interrupted: true });
  closeViewing(r, { ...t, evidence: undefined });
  expect(r.offline.current).toEqual({
    n: 5,
    noArrival: 1,
    seats: 1,
    short: 1,
    hidden: 2,
    visible: 1,
    recovered: 1,
    redirectedLoss: 1,
  });
  expect(r.offline.unknown).toBe(2);
  expect(r.online.current.n).toBe(0);
  expect(viewingReports(r, '지점', 30)[0].facts[0]).toMatch('보이지 않은 손님 3명');
  startViewLayout(r, 'b');
  closeViewing(r, t);
  expect(r.offline.current.n).toBe(0);
  expect(r.offline.unknown).toBe(1);
});
