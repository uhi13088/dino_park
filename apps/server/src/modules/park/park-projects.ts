// Times are server instants. Monday 00:00 in Korea is Sunday 15:00 UTC.
const HOUR = 3600000;
export const WEEK = 168 * HOUR;
const MONDAY = 87 * HOUR;
export const TOUR_MS = HOUR / 2;
export const monday = (at: number) => Math.floor((at - MONDAY) / WEEK) * WEEK + MONDAY;

type Meter = { ms: number; guests: number; quietMs: number; quiet: number };
const meter = (): Meter => ({ ms: 0, guests: 0, quietMs: 0, quiet: 0 });
type Week = {
  operations?: string;
  care?: string;
  areas: Record<string, Meter>;
  visits: Record<string, number>;
  surveys?: string[];
  result?: boolean;
  improved?: { id: string; ms: number; guests: number; signature: string };
};
type Sample = { guests: number; crowd: number; satisfaction: number };
type Tour = {
  id: string;
  name: string;
  start: number;
  end: number;
  stop?: string;
  candidates: number;
  moved: number;
  before: Record<string, Sample>;
  after: Record<string, Sample>;
};
export type Projects = {
  since: number;
  firstEnd: number;
  pin?: string;
  weeks: Record<string, Week>;
  visits: Record<string, number>;
  opening: { ms: number; visitors: Record<string, number>; net: number; completed?: number };
  care: Record<string, Meter>;
  environments: Record<string, { name: string; at: number; guests: number }>;
  plaques: Record<string, string>;
  recent: Record<string, Record<string, number>>;
  tour?: Tour;
};
export function startProjects(at: number): Projects {
  const end = monday(at) + WEEK;
  return {
    since: at,
    firstEnd: end + (end - at < 72 * HOUR ? WEEK : 0),
    weeks: {},
    visits: {},
    opening: { ms: 0, visitors: {}, net: 0 },
    care: {},
    environments: {},
    plaques: {},
    recent: {},
  };
}
export function weekEnd(p: Projects, at: number) {
  return Math.max(p.firstEnd, monday(at) + WEEK);
}
export function weekAt(p: Projects, at: number) {
  return (p.weeks[weekEnd(p, at)] ??= { areas: {}, visits: {} });
}
export function projectBoundaries(p: Projects, points: Set<number>, from: number, end: number) {
  for (let time = weekEnd(p, from); time < end; time += WEEK) points.add(time);
  if (p.tour && p.tour.end > from && p.tour.end < end) points.add(p.tour.end);
}
export type ProjectArea = {
  id: string;
  name: string;
  type: string;
  caredAt: number;
  comfortable: boolean;
  reason: string;
  crowd: number;
  satisfaction: number;
  tourBlock: string;
};
export function stopTour(p: Projects, at: number, reason: string) {
  if (p.tour && p.tour.end > at) {
    p.tour.end = at;
    p.tour.stop = reason;
  }
}
export function reviewTour(p: Projects, areas: ProjectArea[], at: number) {
  const t = p.tour;
  if (!t || t.end <= at) return;
  const target = areas.find((a) => a.id === t.id);
  if (!target || target.tourBlock)
    stopTour(p, at, target?.tourBlock || '관람길 또는 전시 상태 변경');
  else
    for (const a of areas) {
      const s = (t.after[a.id] ??= { guests: 0, crowd: 0, satisfaction: 0 });
      s.crowd = a.crowd;
      s.satisfaction = a.satisfaction;
    }
}
export function startTour(p: Projects, areas: ProjectArea[], target: ProjectArea, at: number) {
  const before: Tour['before'] = {},
    after: Tour['after'] = {};
  for (const a of areas) {
    const guests = Object.entries(p.recent).reduce(
      (n, [minute, rows]) => n + (+minute > at - TOUR_MS ? (rows[a.id] ?? 0) : 0),
      0,
    );
    before[a.id] = { guests, crowd: a.crowd, satisfaction: a.satisfaction };
    after[a.id] = { ...before[a.id], guests: 0 };
  }
  p.tour = {
    id: target.id,
    name: target.name,
    start: at,
    end: at + TOUR_MS,
    candidates: 0,
    moved: 0,
    before,
    after,
  };
}
export function projectArrival(
  p: Projects,
  id: string,
  species: string[],
  at: number,
  connected: number,
) {
  const minute = Math.floor(at / 60000) * 60000;
  if (!p.recent[minute]) {
    for (const old of Object.keys(p.recent)) if (+old <= minute - TOUR_MS) delete p.recent[old];
    p.recent[minute] = {};
  }
  const rows = p.recent[minute];
  rows[id] = (rows[id] ?? 0) + 1;
  const t = p.tour;
  if (t && at >= t.start && at < t.end && t.after[id]) t.after[id].guests++;
  if (connected >= 3 && !p.opening.completed)
    p.opening.visitors[id] = (p.opening.visitors[id] ?? 0) + 1;
  for (const s of species) p.visits[s] = (p.visits[s] ?? 0) + 1;
}

function add(m: Meter, ms: number, guests: number, quiet: boolean) {
  if (!guests && !m.guests) return;
  m.guests += guests;
  m.ms += ms;
  if (quiet && (guests || m.quiet)) {
    m.quietMs += ms;
    m.quiet += guests;
  }
}
const comfortable = (m: Meter) => m.quietMs >= HOUR && m.quiet >= 60;
const stable = (m: Meter) => comfortable(m) || (m.ms >= 12 * HOUR && m.guests >= 250);

// Allocate a visit only once to weekly credit. Lifetime milestones are independent.
// Split long offline intervals at the exact qualifying guest/time, not the next login.
export function projectInterval(
  p: Projects,
  areas: ProjectArea[],
  from: number,
  until: number,
  arrivals: Map<string, number[]>,
  roster: (id: string) => string[],
  improvement?: { id: string; signature: string },
) {
  if (until <= from) return;
  const w = weekAt(p, from);
  const start = Math.max(
    p.since,
    weekEnd(p, from) - WEEK - (weekEnd(p, from) === p.firstEnd ? WEEK : 0),
  );
  const o = p.opening;
  if (areas.length >= 3 && !o.completed) {
    o.ms += until - from;
    if (o.ms >= HOUR && areas.filter((a) => o.visitors[a.id] >= 30).length >= 3)
      o.completed = until;
  }
  for (const a of areas) {
    const visits = arrivals.get(a.id) ?? [];
    const n = visits.length;
    if (!a.reason && a.caredAt >= p.since && !p.environments[a.type]) {
      const long = (p.care[a.id] ??= meter());
      add(long, until - from, n, a.comfortable);
      if (stable(long)) p.environments[a.type] = { name: a.name, at: until, guests: long.guests };
    }
    let cursor = from;
    let i = 0;
    const cut = (end: number) => {
      const before = i;
      while (i < n && visits[i] <= end) i++;
      cursor = end;
      return i - before;
    };
    if (!w.operations && improvement?.id === a.id) {
      if (w.improved?.signature !== improvement.signature)
        w.improved = { ...improvement, ms: 0, guests: 0 };
      const m = w.improved;
      const threshold = Math.max(
        cursor + Math.max(0, 600000 - m.ms),
        m.guests >= 10 ? cursor : (visits[9 - m.guests] ?? Infinity),
      );
      m.ms += Math.min(until, threshold) - cursor;
      m.guests += cut(Math.min(until, threshold));
      if (threshold <= until) w.operations = a.name;
    }
    // A comfortable exhibit can earn operations first, then care with a fresh interval.
    for (let pass = 0; pass < 2 && cursor < until && !a.reason; pass++) {
      const ops = !w.operations && a.comfortable;
      if (!ops && (w.care || a.caredAt < start)) break;
      const key = (ops ? 'o:' : 'c:') + a.id;
      const m = (w.areas[key] ??= meter());
      const deadline = (ms: number, left: number) =>
        Math.max(cursor + Math.max(0, ms), left <= 0 ? cursor : (visits[i + left - 1] ?? Infinity));
      const threshold = Math.min(
        a.comfortable ? deadline(HOUR - m.quietMs, 60 - m.quiet) : Infinity,
        ops ? Infinity : deadline(12 * HOUR - m.ms, 250 - m.guests),
      );
      const end = Math.min(until, threshold);
      const duration = end - cursor;
      add(m, duration, cut(end), a.comfortable);
      if (ops && comfortable(m)) w.operations = a.name;
      else if (!ops && stable(m)) w.care = a.name;
      else break;
    }
    if (n > i) for (const s of roster(a.id)) w.visits[s] = Math.min(60, (w.visits[s] ?? 0) + n - i);
  }
}
