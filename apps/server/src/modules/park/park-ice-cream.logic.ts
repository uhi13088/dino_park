import { ICE_CREAM_CLEANER, shiftGold, staffHourlyGold } from './park-leader-effects';
import type { ParkIceCreamServiceResponse, StaffPlan } from '@dino-park/shared';

type Tile = { x: number; y: number };
const hour = 3_600_000;
export { ICE_CREAM_CLEANER };
const SERVICE_SECONDS = 25;
const SUPPLY_GOLD = 1;
const VISIT_SHARE = 0.2;
const ROUND_MS = ICE_CREAM_CLEANER.roundHours * hour;
const LITTER_PER_PENALTY = 10;

export interface IceCreamRoute {
  buildingId: string;
  path: Tile[];
  bay: 'main' | 'side' | null;
  exhibitIds: string[];
  share: number;
}

interface CleanerShift {
  employed?: boolean;
  count?: number;
  rosterChangedAt?: number;
  workedMs?: number;
  prepaidUntil?: number;
  startedAt: number;
  rounds: number;
  removed: number;
}
interface IceCreamState {
  buildingId: string;
  served: number;
  missed: number;
  litter: number;
  litterCarry: number;
  lastVisitAt?: number;
  litterEvents?: number[];
  demandCarry: number;
  stops: number[];
  mainRoadStopSeconds: number;
  cleaner?: CleanerShift;
  cleanerRevision?: number;
  removedBefore?: number;
  completedShiftAt?: number;
}

const tileKey = ({ x, y }: Tile) => `${x},${y}`;

export function chooseIceCreamRoute(
  buildingId: string,
  candidates: readonly Tile[][],
  exhibits: ReadonlyMap<string, { path: Tile[]; interest: number }>,
): IceCreamRoute {
  const routes = [...exhibits.entries()].map(([id, { path, interest }]) => ({
    id,
    keys: new Set(path.map(tileKey)),
    interest,
  }));
  const mainTiles = new Set(routes.flatMap(({ keys }) => [...keys]));
  const totalInterest = routes.reduce((sum, route) => sum + route.interest, 0);
  const choices = candidates.flatMap((path) => {
    let joining = path.length - 1;
    while (joining >= 0 && !mainTiles.has(tileKey(path[joining]))) joining--;
    if (joining < 0 || path.length - 1 - joining > 3) return [];
    const reachable = routes.filter(({ keys }) => keys.has(tileKey(path[joining])));
    const share = totalInterest
      ? reachable.reduce((sum, route) => sum + route.interest, 0) / totalInterest
      : reachable.length / routes.length;
    return [
      {
        buildingId,
        path,
        bay: (joining === path.length - 1 ? 'main' : 'side') as 'main' | 'side',
        exhibitIds: reachable.map(({ id }) => id),
        share,
      },
    ];
  });
  return (
    choices.sort(
      (a, b) =>
        Number(b.bay === 'side') - Number(a.bay === 'side') ||
        a.path.length - b.path.length ||
        tileKey(a.path.at(-1)!).localeCompare(tileKey(b.path.at(-1)!)),
    )[0] ?? { buildingId, path: [], bay: null, exhibitIds: [], share: 0 }
  );
}

export function iceCreamComfort(state: ParkIceCreamServiceResponse) {
  const restBenefit = state.currentGuests > 0 ? 6 : 0;
  const roadCrowding = state.bay === 'main' ? state.currentGuests * 6 : 0;
  return restBenefit - roadCrowding - Math.floor(state.litter / LITTER_PER_PENALTY);
}

function cleanerCount(shift?: CleanerShift) {
  return shift?.employed ? (shift.count ?? 1) : 0;
}

// One patrol consumes two person-hours. Keep the work already done when
// headcount changes so a new hire cannot clean a backlog retroactively.
function workedMs(shift: CleanerShift, at: number) {
  const end = shift.employed ? at : Math.min(at, shift.startedAt + ICE_CREAM_CLEANER.hours * hour);
  const elapsed = Math.max(0, end - (shift.rosterChangedAt ?? shift.startedAt));
  return (shift.workedMs ?? 0) + elapsed * Math.max(1, cleanerCount(shift));
}

function interval(count: number) {
  if (!count) return '청소 중단';
  const seconds = Math.round(ROUND_MS / count / 1000);
  return `${Math.floor(seconds / 60)}분${seconds % 60 ? ' ' + (seconds % 60) + '초' : ''}마다 청소`;
}

function cleanerPlan(
  state: IceCreamState | undefined,
  connected: boolean,
  at: number,
  prepaid: boolean,
): StaffPlan {
  const count = cleanerCount(state?.cleaner);
  const litter = state?.litter ?? 0;
  const since = at - ROUND_MS;
  const recent = state?.litterEvents?.filter((time) => time > since && time <= at).length ?? 0;
  const observing = count > 0 && (state?.cleaner?.startedAt ?? -Infinity) > since;
  const busy = litter > 0 || (state?.lastVisitAt ?? -Infinity) > since || observing;
  // Each full group of ten items costs a point of comfort. Spread the
  // patrols so a typical interval sees fewer than ten newly dropped items.
  const recommended = connected && busy ? 1 + Math.floor(recent / LITTER_PER_PENALTY) : 0;
  const reason = !connected
    ? '관람길이 끊겨 손님이 가게에 올 수 없어요.'
    : !busy
      ? '최근 2시간 동안 가게 이용이 없고 주변이 깨끗해요.'
      : `최근 2시간 동안 쓰레기 ${recent}개가 생겼어요. ${LITTER_PER_PENALTY}개 쌓일 때마다 만족도가 1점 내려가요.`;
  const patrol = count || prepaid ? interval(count || 1) : '자동 청소 없음';
  const penalty = Math.floor(litter / LITTER_PER_PENALTY);
  return {
    count,
    recommended,
    reason,
    currentEffect: `${patrol} · 남은 쓰레기 ${litter}개${connected && penalty ? ' · 만족도 −' + penalty + '점' : ''}`,
    addEffect:
      connected && count < Math.max(1, recommended)
        ? `${!count && prepaid ? '선결제 종료 후에도 ' : ''}${interval(count + 1)} · 회당 최대 ${ICE_CREAM_CLEANER.litterPerRound}개`
        : null,
    removeEffect: count
      ? `${count === 1 && prepaid ? '선결제 종료 후 ' : ''}${interval(count - 1)}`
      : null,
    priority:
      count === recommended
        ? 0
        : count > recommended
          ? 25
          : Math.min(100, 35 + litter + 10 * (recommended - count - 1)),
  };
}

function readState(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const saved = value as IceCreamState;
  return typeof saved.buildingId === 'string' && Array.isArray(saved.stops)
    ? { ...saved, stops: [...saved.stops], ...(saved.cleaner && { cleaner: { ...saved.cleaner } }) }
    : undefined;
}

export function completedCleanerShift(value: unknown, now: number) {
  const shop = readState(value);
  return (
    !!shop &&
    ((!!shop.completedShiftAt && shop.completedShiftAt <= now) ||
      (!!shop.cleaner && shop.cleaner.startedAt + ICE_CREAM_CLEANER.hours * hour <= now))
  );
}

export class ParkIceCreamSettlement {
  private state?: IceCreamState;
  private changed = false;

  constructor(value: unknown) {
    this.state = readState(value);
  }

  private forShop(id: string) {
    if (this.state?.buildingId !== id) {
      this.changed = true;
      this.state = {
        buildingId: id,
        served: 0,
        missed: 0,
        litter: 0,
        litterCarry: 0,
        demandCarry: 0,
        stops: [],
        mainRoadStopSeconds: 0,
      };
    }
    return this.state;
  }

  assign(buildingId: string, at: number) {
    const state = this.forShop(buildingId);
    this.changed = true;
    const lastEnd = state.cleaner && state.cleaner.startedAt + ICE_CREAM_CLEANER.hours * hour;
    if (lastEnd && lastEnd <= at) state.completedShiftAt = lastEnd;
    state.cleanerRevision = Math.max(at, (state.cleanerRevision ?? 0) + 1);
    state.cleaner = {
      startedAt: at,
      rounds: 0,
      removed: state.cleaner?.removed ?? state.removedBefore ?? 0,
    };
  }

  legacyEnd() {
    const current = this.state?.cleaner;
    if (!current) return;
    return current.employed
      ? current.prepaidUntil
      : current.startedAt + ICE_CREAM_CLEANER.hours * hour;
  }

  setEmployed(buildingId: string, at: number, employed: boolean) {
    return this.setCount(buildingId, at, Number(employed));
  }

  setCount(buildingId: string, at: number, count: number) {
    const state = this.forShop(buildingId);
    if (cleanerCount(state.cleaner) === count) return;
    const employed = count > 0;
    this.advance(at);
    this.changed = true;
    const prepaidUntil = this.legacyEnd();
    const current = state.cleaner;
    state.cleanerRevision = Math.max(at, (state.cleanerRevision ?? current?.startedAt ?? 0) + 1);
    if (current && ((current.employed && employed) || (prepaidUntil && prepaidUntil > at))) {
      current.workedMs = workedMs(current, at);
      current.rosterChangedAt = at;
      current.employed = employed;
      current.count = count;
      if (prepaidUntil && prepaidUntil > at) current.prepaidUntil = prepaidUntil;
      return;
    }
    if (current) {
      state.removedBefore = current.removed;
      const completed = current.startedAt + ICE_CREAM_CLEANER.hours * hour;
      if (completed <= at) state.completedShiftAt = completed;
    }
    if (employed)
      state.cleaner = {
        startedAt: at,
        rounds: 0,
        removed: state.removedBefore ?? 0,
        employed: true,
        count,
      };
    else delete state.cleaner;
  }

  advance(at: number) {
    const state = this.state;
    const shift = state?.cleaner;
    if (!state || !shift) return;
    const rounds = Math.floor(workedMs(shift, at) / ROUND_MS);
    if (rounds <= shift.rounds) return;
    this.changed = true;
    const removed = Math.min(
      state.litter,
      (rounds - shift.rounds) * ICE_CREAM_CLEANER.litterPerRound,
    );
    state.litter -= removed;
    shift.removed += removed;
    shift.rounds = rounds;
  }

  offer(
    route: IceCreamRoute | undefined,
    at: number,
    availableGold: number,
    defer?: () => boolean,
  ) {
    if (!route?.bay) return 0;
    this.advance(at);
    const state = this.forShop(route.buildingId);
    this.changed = true;
    state.demandCarry += VISIT_SHARE * route.share;
    if (state.demandCarry < 1 - 1e-9) return 0;
    state.demandCarry = Math.max(0, state.demandCarry - 1);
    if (defer) {
      if (!defer()) state.missed++;
      return 0;
    }
    return this.serve(route, at, availableGold);
  }

  freeSeats(route: IceCreamRoute, at: number) {
    const slots = route.bay === 'side' ? 3 : route.bay === 'main' ? 1 : 0;
    const busy =
      this.state?.buildingId === route.buildingId
        ? this.state.stops.filter((stop) => stop > at + 0.001).length
        : 0;
    return Math.max(0, slots - busy);
  }

  serve(route: IceCreamRoute, at: number, availableGold: number) {
    if (!route.bay) return 0;
    this.advance(at);
    const state = this.forShop(route.buildingId);
    this.changed = true;
    state.stops = state.stops.filter((stop) => stop > at + 0.001);
    if (!this.freeSeats(route, at) || availableGold < SUPPLY_GOLD) {
      state.missed += 1;
      return 0;
    }
    state.stops.push(at + SERVICE_SECONDS * 1000);
    state.served += 1;
    state.lastVisitAt = at;
    state.litterCarry += 1;
    if (state.litterCarry === 10) {
      // Keep only actual litter events from one patrol period, even if
      // visible litter has already reached its cap or a patrol just passed.
      state.litterEvents = (state.litterEvents ?? []).filter((time) => time > at - ROUND_MS);
      state.litterEvents.push(at);
      state.litter = Math.min(100, state.litter + 1);
      state.litterCarry = 0;
    }
    if (route.bay === 'main') state.mainRoadStopSeconds += SERVICE_SECONDS;
    return SUPPLY_GOLD;
  }

  update() {
    return this.changed ? this.state : undefined;
  }

  summary(
    route: IceCreamRoute,
    at: number,
    park: { leaderId?: string | null; level?: number } = {},
  ): ParkIceCreamServiceResponse {
    const state = this.state?.buildingId === route.buildingId ? this.state : undefined;
    const until = state?.cleaner && this.legacyEnd();
    return {
      buildingId: route.buildingId,
      connected: !!route.bay,
      path: route.path,
      stop: route.path.at(-1) ?? null,
      bay: route.bay,
      currentGuests: route.bay ? (state?.stops.filter((stop) => stop > at).length ?? 0) : 0,
      served: state?.served ?? 0,
      missed: state?.missed ?? 0,
      litter: state?.litter ?? 0,
      supplyGold: (state?.served ?? 0) * SUPPLY_GOLD,
      mainRoadStopSeconds: state?.mainRoadStopSeconds ?? 0,
      cleaner: {
        staffing: cleanerPlan(state, !!route.bay, at, !!until && until > at),
        revision: state?.cleanerRevision ?? state?.cleaner?.startedAt ?? 0,
        employed: !!state?.cleaner?.employed,
        hourlyGold: staffHourlyGold(park, 'cleaner'),
        gold: shiftGold(park, 'cleaner', ICE_CREAM_CLEANER.gold),
        hours: ICE_CREAM_CLEANER.hours,
        activeUntil: until && at < until ? new Date(until).toISOString() : null,
        removed: state?.cleaner?.removed ?? state?.removedBefore ?? 0,
      },
    };
  }
}
