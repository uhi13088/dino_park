// Windows close on completed, eligible first choices only. An exhibit with very
// little interest can carry its own denominator over several ferry crossings.
export type ChoiceSample = {
  n: number;
  expected: number;
  actual: number;
  total: number;
  missed: number;
  base: number;
  lost: number;
};

export type ChoiceWindow = ChoiceSample & {
  start: number;
  last?: ChoiceSample;
  status?: 'low' | 'direct' | 'review' | 'recovered' | 'stop' | 'access' | 'missed' | 'normal';
  quota: number;
  lastAt: number;
};

function counts(): ChoiceSample {
  return { n: 0, expected: 0, actual: 0, total: 0, missed: 0, base: 0, lost: 0 };
}

export function newWindow(start: number): ChoiceWindow {
  return { ...counts(), start, quota: 0, lastAt: 0 };
}
const eps = 1e-9;
const week = 7 * 86400000;
export const ratio = (w: ChoiceSample) => (w.expected > 0 ? w.actual / w.expected : Infinity);
export function resetExpired(w: ChoiceWindow, now: number) {
  if (now - w.start >= week) {
    Object.assign(w, newWindow(now));
    delete w.last;
    delete w.status;
  }
}
export function firstChoice(
  w: ChoiceWindow,
  now: number,
  base: number,
  accessible: boolean,
  probability: number | undefined,
  reached: boolean,
  missed: boolean,
  auto: boolean,
) {
  resetExpired(w, now);
  w.total++;
  w.base += base;
  if (!accessible) w.lost += base;
  if (missed) w.missed++;
  else if (probability !== undefined) {
    w.n++;
    w.expected += probability;
    if (reached) w.actual++;
  }
  let next: ChoiceWindow['status'];
  if (w.total >= 100 && w.missed / w.total > 0.1 + eps) next = 'missed';
  else if (w.base >= 20 - eps && w.lost >= w.base * 0.2 - eps) next = 'access';
  else if (w.n < 100 || w.expected < 20 - eps) return;
  else if ((w.status === 'direct' || w.status === 'review') && auto) {
    next = ratio(w) >= 0.85 - eps ? 'recovered' : w.status === 'review' ? 'stop' : 'review';
  } else if (ratio(w) <= 0.6 + eps) next = w.status === 'low' ? 'direct' : 'low';
  else next = 'normal';
  const { n, actual, expected, total, missed: lostGuests, base: all, lost } = w;
  w.last = { n, actual, expected, total, missed: lostGuests, base: all, lost };
  w.status = next;
  w.quota =
    next === 'direct' || next === 'review'
      ? Math.max(0, Math.ceil(0.85 * expected - actual - eps))
      : 0;
  Object.assign(w, counts(), { start: now });
}

export function featuredId(windows: Record<string, ChoiceWindow>, now: number) {
  return Object.keys(windows)
    .filter((id) => {
      const w = windows[id];
      return !!w.last && w.quota > 0 && now - w.start < week;
    })
    .sort((a, b) => {
      const x = windows[a],
        y = windows[b],
        p = x.last!,
        q = y.last!;
      return (
        ratio(p) - ratio(q) ||
        q.expected - q.actual - (p.expected - p.actual) ||
        x.lastAt - y.lastAt ||
        a.localeCompare(b)
      );
    })[0];
}
