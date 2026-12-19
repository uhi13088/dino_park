// Passive advice needs repeat observations of the same problem. A reconnect,
// rapid polling, or a fresh reading of a different issue cannot skip the wait.
export interface Observation {
  key: string;
  last: number;
  active: number;
}
const minute = 60_000;
export const ADVICE_DELAY = 5 * minute;
export const STAFF_QUIET = 30 * minute;
export function observeProblem(
  previous: Observation | undefined,
  key: string | undefined,
  at: number,
): Observation | undefined {
  if (!key) return undefined;
  if (previous?.key !== key) return { key, last: at, active: 0 };
  if (previous.active >= ADVICE_DELAY) return previous;
  const elapsed = at - previous.last;
  if (elapsed < 30_000 && previous.active + elapsed < ADVICE_DELAY) return previous;
  // Park reads happen every 1–5s, policy reads every 30s. Do not count an
  // offline gap. Save at most one checkpoint per half minute.
  return {
    key,
    last: at,
    active: Math.min(ADVICE_DELAY, previous.active + (elapsed <= 90_000 ? elapsed : 0)),
  };
}
export const readyToAdvise = (watch?: Observation) => !!watch && watch.active >= ADVICE_DELAY;
