// Read-only evidence. A sight line is measurable. Attention, preference and
// satisfaction are not inferred from an animal's visibility or a crowd.
const week = 7 * 86400000;
const group = 100;
const counts = () => ({
  n: 0,
  noArrival: 0,
  seats: 0,
  short: 0,
  hidden: 0,
  visible: 0,
  recovered: 0,
  redirectedLoss: 0,
});
type Counts = ReturnType<typeof counts>;
function stream() {
  return {
    since: 0,
    current: counts(),
    recent: [] as Counts[],
    warning: false,
    unknown: 0,
  };
}
type Stream = ReturnType<typeof stream>;
export function viewingRecord() {
  return { key: '', generation: 0, online: stream(), offline: stream() };
}
type RecordSet = ReturnType<typeof viewingRecord>;
export function startViewLayout(record: RecordSet, key: string) {
  if (record.key === key) return;
  Object.assign(record, viewingRecord(), { key, generation: record.generation + 1 });
}

export type SightEvidence = {
  generation: number;
  noSeat?: boolean;
  couldStay?: boolean;
  laterVisible?: boolean;
};
type Visit = {
  online: boolean;
  end: number;
  arrived?: boolean;
  sight?: boolean;
  seen: string[];
  interrupted?: boolean;
  evidence?: SightEvidence;
};

function losses(c: Counts) {
  return c.n - c.visible - c.recovered;
}

export function closeViewing(record: RecordSet, guest: Visit) {
  const s = guest.online ? record.online : record.offline;
  if (guest.end - s.since >= week || !(s.current.n || s.unknown || s.recent.length)) {
    Object.assign(s, stream(), { since: guest.end });
  }
  const ev = guest.evidence;
  if (!ev || ev.generation !== record.generation || guest.interrupted) {
    s.unknown++;
    return;
  }
  const c = s.current;
  c.n++;
  if (!guest.arrived) {
    c.noArrival++;
    if (ev.noSeat) c.seats++;
  } else if (!guest.sight) c.short++;
  else if (!guest.seen.length) c.hidden++;
  else c.visible++;
  if (!guest.seen.length && ev.laterVisible) c.recovered++;
  if (!guest.seen.length && !ev.laterVisible && ev.couldStay) c.redirectedLoss++;
  if (c.n !== group) return;
  s.recent.push(c);
  if (s.recent.length > 2) s.recent.shift();
  if (s.recent.length === 2 && s.recent.every((x) => losses(x) > 10)) s.warning = true;
  if (losses(c) <= 5) s.warning = false;
  s.current = counts();
}

function describe(s: Stream, label: string, now: number) {
  if (now - s.since >= week) return [];
  const c = s.recent.at(-1) ?? s.current;
  if (!c.n && !s.unknown) return [];
  const facts = [];
  if (c.n) {
    const span = s.recent.length ? '직전 100명' : '집계 중 ' + c.n + '명';
    facts.push(span + ' 중 퇴장까지 공룡이 보이지 않은 손님 ' + losses(c) + '명');
    facts.push(
      '첫 전시 미도착 ' +
        c.noArrival +
        '명(만석 ' +
        c.seats +
        '명) · 3초 미만 ' +
        c.short +
        '명 · 시야 가림 ' +
        c.hidden +
        '명 · 관람 가능 ' +
        c.visible +
        '명',
    );
    if (c.recovered) facts.push('첫 관람을 놓쳤지만 다음에 볼 수 있던 손님 ' + c.recovered + '명');
    if (c.redirectedLoss)
      facts.push(
        '원래 전시에 자리가 있었으나 경로 변경 뒤 관람하지 못한 손님 ' + c.redirectedLoss + '명',
      );
  }
  if (s.unknown) facts.push('기록 변경·중단 등으로 집계 제외 ' + s.unknown + '명');
  if (s.warning) {
    const problems: [number, string][] = [
      [c.seats, '도착할 때 빈자리가 있는지 확인해 보세요.'],
      [c.hidden, '공룡이 보이는 관람 지점을 확인해 보세요.'],
      [c.noArrival - c.seats + c.short, '관람길과 남은 관람 시간을 확인해 보세요.'],
    ];
    facts.push(problems.sort((a, b) => b[0] - a[0])[0][1]);
  }
  return [{ label, facts, warning: s.warning }];
}

export function viewingReports(records: RecordSet, site: string, now: number) {
  return [
    ...describe(records.online, site + ' · 접속', now),
    ...describe(records.offline, site + ' · 비접속', now),
  ];
}
