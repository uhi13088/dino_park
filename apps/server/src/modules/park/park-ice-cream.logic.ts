import type { ParkIceCreamServiceResponse } from '@dino-park/shared';

type Tile = { x: number; y: number };
const hour = 3_600_000;
export const ICE_CREAM_CLEANER = { gold: 1200, hours: 12, roundHours: 2, litterPerRound: 100 };
const SERVICE_SECONDS = 25;
const SUPPLY_GOLD = 1;
const VISIT_SHARE = 0.2;

export interface IceCreamRoute {
  buildingId: string;
  path: Tile[];
  bay: 'main' | 'side' | null;
  exhibitIds: string[];
  share: number;
}

interface CleanerShift {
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
  demandCarry: number;
  stops: number[];
  mainRoadStopSeconds: number;
  cleaner?: CleanerShift;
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
  return restBenefit - roadCrowding - Math.floor(state.litter / 10);
}

function readState(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const saved = value as IceCreamState;
  return typeof saved.buildingId === 'string' && Array.isArray(saved.stops)
    ? { ...saved, stops: [...saved.stops], ...(saved.cleaner && { cleaner: { ...saved.cleaner } }) }
    : undefined;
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
    state.cleaner = { startedAt: at, rounds: 0, removed: state.cleaner?.removed ?? 0 };
  }

  advance(at: number) {
    const state = this.state;
    const shift = state?.cleaner;
    if (!state || !shift) return;
    const elapsed = Math.floor((at - shift.startedAt) / (ICE_CREAM_CLEANER.roundHours * hour));
    const rounds = Math.min(ICE_CREAM_CLEANER.hours / ICE_CREAM_CLEANER.roundHours, elapsed);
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

  offer(route: IceCreamRoute | undefined, at: number, availableGold: number) {
    if (!route?.bay) return 0;
    this.advance(at);
    const state = this.forShop(route.buildingId);
    this.changed = true;
    state.demandCarry += VISIT_SHARE * route.share;
    if (state.demandCarry < 1 - 1e-9) return 0;
    state.demandCarry = Math.max(0, state.demandCarry - 1);
    state.stops = state.stops.filter((stop) => stop > at + 0.001);
    const slots = route.bay === 'side' ? 3 : 1;
    if (state.stops.length >= slots || availableGold < SUPPLY_GOLD) {
      state.missed += 1;
      return 0;
    }
    state.stops.push(at + SERVICE_SECONDS * 1000);
    state.served += 1;
    state.litterCarry += 1;
    if (state.litterCarry === 10) {
      state.litter = Math.min(100, state.litter + 1);
      state.litterCarry = 0;
    }
    if (route.bay === 'main') state.mainRoadStopSeconds += SERVICE_SECONDS;
    return SUPPLY_GOLD;
  }

  update() {
    return this.changed ? this.state : undefined;
  }

  summary(route: IceCreamRoute, at: number): ParkIceCreamServiceResponse {
    const state = this.state?.buildingId === route.buildingId ? this.state : undefined;
    const until = state?.cleaner && state.cleaner.startedAt + ICE_CREAM_CLEANER.hours * hour;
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
        revision: state?.cleaner?.startedAt ?? 0,
        gold: ICE_CREAM_CLEANER.gold,
        hours: ICE_CREAM_CLEANER.hours,
        activeUntil: until && at < until ? new Date(until).toISOString() : null,
        removed: state?.cleaner?.removed ?? 0,
      },
    };
  }
}
