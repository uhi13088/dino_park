import { KEEPER_SHIFT } from './park-leader-effects';
import type { Building } from '@prisma/client';
import {
  dinosaurWelfareProfile,
  getDinosaurWelfareSpace,
  readExperimentalHybridIdentity,
  resolveDinosaurSpecies,
} from '@dino-park/game-data';
import type {
  BoundaryCornerCut,
  HabitatEnrichmentKind,
  HabitatEnrichmentMetrics,
  HabitatEnrichmentPlacement,
  HabitatKeeperReport,
} from '@dino-park/shared';

type Tile = { x: number; y: number };
type Habitat = Pick<Building, 'positionX' | 'positionY'> & { habitatEnrichment?: unknown };
type Resident = Parameters<typeof resolveDinosaurSpecies>[0] & {
  positionX: number;
  positionY: number;
  hunger: number;
};

export const ENRICHMENT_PRICES = {
  tree: { gold: 600, materials: { wood: 15, stone: 0 } },
  rock: { gold: 450, materials: { wood: 0, stone: 10 } },
  pond: { gold: 1200, materials: { wood: 0, stone: 20 } },
} as const;
export { KEEPER_SHIFT };
const hour = 3_600_000;

export interface HabitatEnrichmentState {
  revision: number;
  props: HabitatEnrichmentPlacement[];
  owned: HabitatEnrichmentKind[];
  keeper?: {
    /** Start of the current patrol period, independent of the original hire. */
    startedAt: number;
    employed?: boolean;
    /** Earlier permanent assignments had no count and cover one employee. */
    count?: number;
    hiredAt?: number;
    prepaidUntil?: number;
    usesSharedFeed?: boolean;
    deferred?: boolean;
    allowance?: number;
    priority?: number;
    goal?: import('./investment-goals').ProtectedCost;
    report?: HabitatKeeperReport;
  };
  lastReport?: HabitatKeeperReport;
  /** 0 means a new hire has not finished a full period yet. */
  completedShiftAt?: number;
}

export function emptyHabitatEnrichment(): HabitatEnrichmentState {
  return { revision: 0, props: [], owned: [] };
}

export const tileId = ({ x, y }: Tile) => `${x},${y}`;
const isKind = (value: unknown): value is HabitatEnrichmentKind =>
  typeof value === 'string' && Object.hasOwn(ENRICHMENT_PRICES, value);

export function readHabitatEnrichment(habitat?: { habitatEnrichment?: unknown }) {
  const raw = habitat?.habitatEnrichment;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const state = raw as HabitatEnrichmentState;
  if (
    !Number.isSafeInteger(state.revision) ||
    !Array.isArray(state.props) ||
    !Array.isArray(state.owned)
  )
    return null;
  return {
    ...state,
    props: state.props.filter(
      (prop) =>
        prop && isKind(prop.kind) && Number.isSafeInteger(prop.x) && Number.isSafeInteger(prop.y),
    ),
    owned: state.owned.filter(isKind),
  };
}

export function worldEnrichment(habitat: Habitat, state = readHabitatEnrichment(habitat)) {
  return (state?.props ?? []).map(({ kind, x, y }) => ({
    kind,
    x: habitat.positionX + x,
    y: habitat.positionY + y,
  }));
}

export function keeperRoundAt(state: HabitatEnrichmentState) {
  return state.keeper
    ? state.keeper.startedAt + (state.keeper.deferred ? 9 : KEEPER_SHIFT.feedAfterHours) * hour
    : null;
}

export function keeperEndsAt(state: Pick<HabitatEnrichmentState, 'keeper'>) {
  return state.keeper ? state.keeper.startedAt + KEEPER_SHIFT.hours * hour : null;
}

export function openHabitatTiles(tiles: Tile[], props: readonly HabitatEnrichmentPlacement[]) {
  // A tree's canopy provides shade. Ponds and boulders take up walking space.
  const occupied = new Set(props.filter(({ kind }) => kind !== 'tree').map(tileId));
  return tiles.filter((tile) => !occupied.has(tileId(tile)));
}

export function canSeeResident(from: Tile, to: Tile, obstructions: ReadonlySet<string>) {
  const steps = 4 * Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let step = 1; step < steps; step++) {
    const x = Math.round(from.x + ((to.x - from.x) * step) / steps);
    const y = Math.round(from.y + ((to.y - from.y) * step) / steps);
    if (obstructions.has(tileId({ x, y }))) return false;
  }
  return true;
}

export function measureHabitatEnrichment(
  tiles: Tile[],
  props: readonly HabitatEnrichmentPlacement[],
  residents: readonly Resident[],
  stops: readonly Tile[],
  clippedTiles = 0,
  supportPercent = 0,
): HabitatEnrichmentMetrics {
  const usableTiles = openHabitatTiles(tiles, props).length - clippedTiles / 2;
  const population = residents.flatMap((resident) => {
    const species = resolveDinosaurSpecies(resident);
    return species
      ? [
          {
            ...resident,
            profile: dinosaurWelfareProfile(
              species,
              readExperimentalHybridIdentity(resident.hybridSpecies),
            ),
          },
        ]
      : [];
  });
  const adequateTiles = population.reduce(
    (sum, { profile }) => sum + getDinosaurWelfareSpace(profile.size, 'land').adequate,
    0,
  );
  const spaceStress = adequateTiles
    ? Math.ceil((60 * Math.max(0, adequateTiles - usableTiles)) / adequateTiles)
    : 0;
  const stress = population.length
    ? Math.round(
        population.reduce((sum, { hunger, profile, positionX, positionY }) => {
          const companions =
            population.filter((item) => item.profile.speciesId === profile.speciesId).length - 1;
          const missing = Math.max(0, profile.companions - companions);
          const hungerStress = Math.ceil(Math.max(0, hunger - 20) / 4);
          const nearby = (kind: HabitatEnrichmentKind, distance: number) =>
            props.some(
              (prop) =>
                prop.kind === kind &&
                Math.abs(prop.x - positionX) + Math.abs(prop.y - positionY) <= distance,
            );
          const shelterStress =
            (nearby('tree', 2) ? 0 : 8) + (nearby('rock', 2) ? 0 : 6) + (nearby('pond', 3) ? 0 : 4);
          return (
            sum +
            Math.min(100, spaceStress + Math.min(30, missing * 15) + shelterStress + hungerStress)
          );
        }, 0) / population.length,
      )
    : 0;
  const uniqueStops = [...new Map(stops.map((point) => [tileId(point), point])).values()];
  const obstructions = new Set(props.filter(({ kind }) => kind !== 'pond').map(tileId));
  const visibleSpots = uniqueStops.filter((point) =>
    residents.some(({ positionX: x, positionY: y }) =>
      canSeeResident(point, { x, y }, obstructions),
    ),
  ).length;
  return {
    usableTiles,
    adequateTiles,
    stress: Math.round(stress * (1 - supportPercent / 100)),
    visibleSpots,
    totalSpots: uniqueStops.length,
  };
}

export function hasGiantSpace(tiles: readonly Tile[], cuts: readonly BoundaryCornerCut[]) {
  if (tiles.length < 16) return false;
  const usable = new Set(tiles.map(({ x, y }) => `${x},${y}`));
  for (const { tile } of cuts) usable.delete(`${tile.x},${tile.y}`);
  return tiles.some(({ x, y }) => {
    for (let dy = 0; dy < 4; dy++)
      for (let dx = 0; dx < 4; dx++) if (!usable.has(`${x + dx},${y + dy}`)) return false;
    return true;
  });
}
