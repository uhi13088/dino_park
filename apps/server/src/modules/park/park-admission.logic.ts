import { employees, vetRelief, jobSaving, wages } from './staff-benefits';
import { type SupportWorld, teamOf, support } from '../great-figure/figure-support';
import { guestPlans, shareGallery } from './design-guest-runtime';
import type { ResearchId } from '@dino-park/game-data';
import { researchAt, effectOf, giantPermit } from '@dino-park/game-data';
import {
  GIANT_CARE_RESEARCH,
  GIANT_EXHIBITION_SPECIES,
  experimentalHybridHabitatRequirements,
  experimentalHybridEnvironmentForHabitat,
  hybridAffinityStress,
  readExperimentalHybridIdentity,
  getTechnology,
  giantPastureLevel,
  habitatMatchesSpecies,
} from '@dino-park/game-data';
import type { GuestFacilityStop } from './park-guest-facility-visits';
import type {
  Building,
  Dinosaur,
  FirstSynthesisJob,
  Park,
  ParkTechnologyResearch,
} from '@prisma/client';
import {
  ENTRANCE_RESEARCH,
  ENVIRONMENT_ADAPTATION_RESEARCH,
  HERBIVORE_FRIENDS_SPECIES,
  THEMED_EXHIBITION_RESEARCH,
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  aviaryShape,
  securityStats,
  exhibitFacilityPlan,
  SECURITY_CENTER_TYPE_ID,
  FEED_FACTORY_TYPE_ID,
  TECHNOLOGY_RESEARCH_POLICY,
  getBuildingById,
  getParkEntranceStats,
  hasEditableHabitatFence,
  resolveDinosaurSpecies,
  getViewingPlatformStats,
  getViewingPlatformUpgrade,
} from '@dino-park/game-data';
import {
  BuildingCategory,
  DinosaurCategory,
  DinosaurOrigin,
  HABITAT_ENRICHMENT_UNLOCK_LEVEL,
  HAPPINESS_DECAY_PER_HOUR,
  HUNGER_INCREASE_PER_HOUR,
  ICE_CREAM_STALL_ID,
  ICE_CREAM_STALL_UNLOCK_LEVEL,
  PARK_ADMISSION,
  PARK_BRANCH,
  branchRoundTripSeconds,
  PARK_DINOSAUR_RIDES,
  PARK_LEADER_BENEFITS,
  PARK_RESORT,
  getPathDiagonalShoulders,
  getParkLandEntranceSides,
  getSafariBarrierEdgeKey,
  getSafariBarrierTiles,
  getSafariCornerSeams,
  habitatCanExpand,
  habitatFootprintOffsets,
  ownsParkTile,
  isProtectedFirstSynthesisResult,
  readHabitatExpansionOffsets,
  type ExhibitViewingExperience,
  type ParkHabitatViewing,
  type ParkOperationsResponse,
  type ParkViewingRoute,
} from '@dino-park/shared';
import { dinosaurCompetitiveStats } from '../dinosaur/dinosaur-competitive-stats';
import { habitatFenceCuts, parkFenceCutTiles } from './park-fence-state';
import { readParkRoadTiles, roadTileKey } from './park-road-state';
import { walkingTime } from '@dino-park/shared';
import { parkPathDistance, shuttleSnapshot } from './park-shuttle.logic';
import { readSafariState, safariWalkBlockedTiles } from './park-safari-state';
import { harborSnapshot } from './park-harbor.logic';
import { keeperCount } from './park-keeper-staff';
import { staffHourlyGold as staffHourlyGoldFor } from './park-leader-effects';
import { readBranch, type BranchState } from './park-branch-state';
import { readRecoveryOpening } from './park-recovery.state';
import {
  activeExhibitViewing,
  localViewingCapacity,
  readExhibitViewing,
} from './park-exhibit-viewing.state';
import {
  measureHabitatEnrichment,
  openHabitatTiles,
  hasGiantSpace,
  readHabitatEnrichment,
  worldEnrichment,
} from './park-habitat-enrichment.logic';
import {
  chooseIceCreamRoute,
  iceCreamComfort,
  ParkIceCreamSettlement,
} from './park-ice-cream.logic';

const environmentResearch: Record<string, ResearchId> = {
  'habitat-pterosaur-dome': 'care-aerial',
  'habitat-marine-aquarium': 'care-marine',
  'habitat-desert': 'care-desert',
  'habitat-glacier': 'care-glacier',
  'habitat-volcanic': 'care-volcanic',
};
export function environmentCare(habitat: string | undefined, levels: ReadonlyMap<string, number>) {
  const id = habitat && environmentResearch[habitat];
  return id ? effectOf(levels, id) : 0;
}

export type Tile = { x: number; y: number };
type VisitorRouteNode = {
  tile: Tile;
  distance: number;
  parent: VisitorRouteNode | null;
};

function routeToTile(node: VisitorRouteNode) {
  const tiles: Tile[] = [];
  for (let current: VisitorRouteNode | null = node; current; current = current.parent)
    tiles.push(current.tile);
  return tiles.reverse();
}
export type AdmissionDinosaur = Omit<Dinosaur, 'hybridSpecies' | 'isRelief'> &
  Partial<Pick<Dinosaur, 'hybridSpecies' | 'isRelief'>>;
export type AdmissionWorld = SupportWorld &
  Pick<Park, 'gridSizeX' | 'gridSizeY' | 'isOpen' | 'admissionCareCompleted'> &
  Partial<
    Pick<Park, 'level' | 'shuttleService' | 'safariLayout' | 'leaderId' | 'leaderSelectedAt'>
  > & {
    growthJournal?: unknown;
    fenceLayout?: unknown;
    harborService?: unknown;
    roadLayout?: unknown;
    earlyParcel?: unknown;
    islandParcelIds?: string[];
    exhibitViewing?: unknown;
    iceCreamService?: unknown;
    recoveryOpening?: unknown;
    themedExhibition?: string | null;
    firstSynthesis?: Pick<
      FirstSynthesisJob,
      'claimedAt' | 'resultDinosaurId' | 'exhibitedAt'
    > | null;
    buildings: Building[];
    dinosaurs: AdmissionDinosaur[];
    technologyResearch?: Array<
      Pick<ParkTechnologyResearch, 'technologyId' | 'completesAt'> &
        Partial<Pick<ParkTechnologyResearch, 'level'>>
    >;
  };

export const careResearch = {
  where: { technologyId: { startsWith: 'care-' } },
  select: { technologyId: true, level: true, completesAt: true },
} as const;
export const firstExhibitionSelection = {
  select: { claimedAt: true, resultDinosaurId: true, exhibitedAt: true },
} as const;
const FACILITY_MAINTENANCE_RESEARCH = 'ops-maintenance';
export const admissionResearch = {
  where: {
    OR: [
      { technologyId: ENTRANCE_RESEARCH.technologyId },
      { technologyId: THEMED_EXHIBITION_RESEARCH },
      { technologyId: GIANT_CARE_RESEARCH },
      { technologyId: FACILITY_MAINTENANCE_RESEARCH },
      { technologyId: { startsWith: 'ops-' } },
      careResearch.where,
    ],
  },
  select: careResearch.select,
};

function completedAdmissionResearchLevel(
  world: Pick<AdmissionWorld, 'technologyResearch'>,
  technologyId: string,
  at: number,
) {
  return (world.technologyResearch ?? []).reduce(
    (level, research) =>
      research.technologyId === technologyId && research.completesAt.getTime() <= at
        ? Math.max(level, research.level ?? 1)
        : level,
    0,
  );
}
const key = roadTileKey;
const adjacent = ({ x, y }: Tile): Tile[] => [
  { x: x - 1, y },
  { x: x + 1, y },
  { x, y: y - 1 },
  { x, y: y + 1 },
];

// A diagonal step costs approximately sqrt(2) times a side-to-side step.
const roadStepLength = (from: Tile, to: Tile) => (from.x === to.x || from.y === to.y ? 10 : 14);

type RoadNode = { tile: Tile; distance: number };

function traceVisitorRoads<T extends RoadNode>(
  starts: T[],
  neighbors: (tile: Tile) => Tile[],
  visit: (parent: T, tile: Tile, distance: number) => T,
) {
  const reached = new Map<string, T>();
  const queue: T[][] = [starts];
  for (const start of starts)
    if (!reached.has(key(start.tile))) reached.set(key(start.tile), start);
  for (let distance = 0; distance < queue.length; distance++) {
    for (const current of queue[distance] ?? []) {
      if (reached.get(key(current.tile)) !== current) continue;
      for (const next of neighbors(current.tile)) {
        const nextKey = key(next);
        const nextDistance = distance + roadStepLength(current.tile, next);
        if ((reached.get(nextKey)?.distance ?? Infinity) <= nextDistance) continue;
        const node = visit(current, next, nextDistance);
        reached.set(nextKey, node);
        (queue[nextDistance] ??= []).push(node);
      }
    }
  }
  return reached;
}

export function buildingSize(building: Pick<Building, 'typeId'>) {
  return getBuildingById(building.typeId)?.size ?? { width: 1, height: 1 };
}
export function completionTime(
  building: Pick<Building, 'typeId' | 'status' | 'createdAt' | 'completesAt'>,
): number | null {
  if (building.status !== 'CONSTRUCTING' && building.status !== 'UPGRADING') return null;
  return (
    building.completesAt?.getTime() ??
    building.createdAt.getTime() + (getBuildingById(building.typeId)?.constructionTime ?? 60) * 1000
  );
}
export function activeAt(building: Building, at: number) {
  if (building.createdAt.getTime() > at) return false;
  // The previously completed level still operates during these expansions.
  if (
    building.status === 'UPGRADING' &&
    (building.typeId === PARK_ADMISSION.entranceTypeId ||
      building.typeId === PARK_ADMISSION.platformTypeId ||
      building.typeId === AVIARY_ID ||
      building.typeId === MARINE_AQUARIUM_TYPE_ID ||
      building.typeId === SECURITY_CENTER_TYPE_ID ||
      building.typeId === FEED_FACTORY_TYPE_ID)
  )
    return true;
  return building.status === 'ACTIVE' || (completionTime(building) ?? Infinity) <= at;
}

export function completedOperatingLevel(building: Building, at: number) {
  const extending = building.status === 'UPGRADING' && (completionTime(building) ?? Infinity) > at;
  return Math.max(1, building.level - Number(extending));
}

function operatingMaintenance(building: Building, at: number) {
  if (building.typeId === PARK_ADMISSION.entranceTypeId) {
    return getParkEntranceStats(completedOperatingLevel(building, at)).maintenanceCost;
  }
  if (building.typeId === PARK_ADMISSION.platformTypeId) {
    return getViewingPlatformStats(completedOperatingLevel(building, at)).maintenanceCost;
  }
  const special = exhibitFacilityPlan(building.typeId, completedOperatingLevel(building, at));
  return (
    special?.maintenanceCost ?? getBuildingById(building.typeId)?.baseStats.maintenanceCost ?? 0
  );
}

// Duplicate buildings cannot stack protection. A job in progress retains its old coverage.
export function parkSecurity(buildings: readonly Building[], at: number) {
  const level = buildings.reduce(
    (best, b) =>
      b.typeId === SECURITY_CENTER_TYPE_ID && activeAt(b, at)
        ? Math.max(best, completedOperatingLevel(b, at))
        : best,
    0,
  );
  return securityStats(level);
}

export function aviaryLimits(building: Building, at: number) {
  if (building.typeId !== AVIARY_ID) return;
  const physical = aviaryShape(buildingExtraTiles(building));
  const plan = exhibitFacilityPlan(AVIARY_ID, completedOperatingLevel(building, at));
  if (!plan || !physical) return;
  return { ...physical, animalLimit: Math.min(physical.animalLimit, plan.capacity) };
}

const managedHerbivores = new Set(['stegoceratops', 'ankylodocus', 'parasaurolophus-lux']);

export function dinosaurExhibitRiskPoints(
  input: string | { speciesId: string; hybridSpecies?: unknown },
) {
  const species = resolveDinosaurSpecies(typeof input === 'string' ? { speciesId: input } : input);
  if (
    !species ||
    managedHerbivores.has(species.id) ||
    species.habitat.includes('hybrid-zone') ||
    species.category === DinosaurCategory.HERBIVORE
  )
    return 0;
  return species.origin === DinosaurOrigin.HYBRID || species.category === DinosaurCategory.HYBRID
    ? 3
    : 1;
}

function hasHazardousUpkeep(species: NonNullable<ReturnType<typeof resolveDinosaurSpecies>>) {
  return (
    !managedHerbivores.has(species.id) &&
    !species.habitat.includes('hybrid-zone') &&
    (species.category !== DinosaurCategory.HERBIVORE || species.origin === DinosaurOrigin.HYBRID)
  );
}

export function contains(building: Building, tile: Tile) {
  const { width, height } = buildingSize(building);
  const x = tile.x - building.positionX;
  const y = tile.y - building.positionY;
  return (
    (x >= 0 && x < width && y >= 0 && y < height) ||
    buildingExtraTiles(building).some((point) => point.x === x && point.y === y)
  );
}

type ExhibitOccupancy = Pick<AdmissionWorld, 'buildings' | 'dinosaurs' | 'safariLayout'>;

export function giantPastureIssue(
  world: Pick<AdmissionWorld, 'technologyResearch' | 'fenceLayout'>,
  species: ReturnType<typeof resolveDinosaurSpecies>,
  building: Building | undefined,
  at: number,
) {
  if (species?.unlockCondition.value === 'experimental-hybrid') {
    // A mixed lineage can use several facilities. Only the chosen one needs a permit.
    const requirement = experimentalHybridHabitatRequirements(species).find(
      ({ typeId }) => typeId === building?.typeId,
    );
    if (!building || !requirement || !activeAt(building, at))
      return '공룡에 맞는 완공된 서식지 안에 배치해주세요.';
    const { typeId, minimumLevel, care, giantCareLevel } = requirement;
    if (care && completedAdmissionResearchLevel(world, care.technologyId, at) < care.level)
      return `${getTechnology(care.technologyId)?.name ?? '사육'} Lv.${care.level} 연구를 먼저 완료하세요.`;
    if (!habitatMatchesSpecies(species, { typeId, level: completedOperatingLevel(building, at) }))
      return `${getBuildingById(typeId)?.nameKo ?? '서식지'} 시설 Lv.${minimumLevel} 이상이 필요해요.`;
    if (completedAdmissionResearchLevel(world, GIANT_CARE_RESEARCH, at) < giantCareLevel)
      return `거대종 사육 Lv.${giantCareLevel} 연구를 먼저 완료하세요.`;
    return null;
  }
  const permit = giantPermit(species);
  if (
    permit > 1 &&
    building &&
    habitatMatchesSpecies(species, building) &&
    completedAdmissionResearchLevel(world, GIANT_CARE_RESEARCH, at) < permit
  )
    return '거대종 사육 Lv.' + permit + ' 연구를 먼저 완료하세요.';
  const required = giantPastureLevel(species);
  if (!required) return null;
  if (completedAdmissionResearchLevel(world, GIANT_CARE_RESEARCH, at) < 1)
    return '거대종 사육 Lv.1 연구를 먼저 완료하세요.';
  if (
    !building ||
    building.typeId !== 'habitat-grassland' ||
    completedOperatingLevel(building, at) < required
  )
    return '초원 서식지 Lv.' + required + ' 이상이 필요해요.';
  const tiles = openHabitatTiles(
    localBuildingFootprint(building),
    readHabitatEnrichment(building)?.props ?? [],
  );
  if (!hasGiantSpace(tiles, habitatFenceCuts(world.fenceLayout, building.id)))
    return '초원을 넓히고 나무와 연못, 울타리를 피해 가로세로 네 칸씩 이어진 자리를 비워 주세요.';
  return null;
}

function compatibleHabitat(
  buildings: readonly Building[],
  dinosaur: AdmissionDinosaur,
  tile: Tile,
) {
  const species = resolveDinosaurSpecies(dinosaur);
  return buildings.find(
    (building) => habitatMatchesSpecies(species, building) && contains(building, tile),
  );
}

function occupiedHabitatRisk(
  buildings: readonly Building[],
  dinosaur: AdmissionDinosaur,
  tile: Tile,
  at: number,
) {
  const points = dinosaurExhibitRiskPoints(dinosaur);
  if (!points) return 0;
  const habitat = compatibleHabitat(buildings, dinosaur, tile);
  return habitat && activeAt(habitat, at) ? points : 0;
}

export function parkExhibitRiskPoints(world: ExhibitOccupancy, at: number) {
  const safari = world.safariLayout
    ? readSafariState(world.safariLayout).layout.zones.carnivore.dinosaurIds
    : [];
  const safariAssigned = new Set(safari);
  return world.dinosaurs.reduce((total, dinosaur) => {
    if (dinosaur.createdAt.getTime() > at) return total;
    if (!dinosaur.isInPark)
      return total + (safariAssigned.has(dinosaur.id) ? dinosaurExhibitRiskPoints(dinosaur) : 0);
    return (
      total +
      occupiedHabitatRisk(
        world.buildings,
        dinosaur,
        { x: dinosaur.positionX, y: dinosaur.positionY },
        at,
      )
    );
  }, 0);
}

export function safariExhibitSafetyIssue(
  world: ExhibitOccupancy,
  proposedCarnivores: readonly string[],
  at: number,
) {
  if (!proposedCarnivores.length) return null;
  const hasCenter = parkSecurity(world.buildings, at);
  if (!hasCenter) return '육식 우리에 공룡을 배치하려면 보안센터를 먼저 완공해주세요.';
  const proposed = new Set(proposedCarnivores);
  const existingRisk = parkExhibitRiskPoints(
    {
      ...world,
      safariLayout: null,
      dinosaurs: world.dinosaurs.filter(({ id }) => !proposed.has(id)),
    },
    at,
  );
  const safariRisk = world.dinosaurs.reduce(
    (sum, dinosaur) => sum + (proposed.has(dinosaur.id) ? dinosaurExhibitRiskPoints(dinosaur) : 0),
    0,
  );
  return existingRisk + safariRisk > hasCenter.riskCapacity
    ? '보안센터를 강화하거나 다른 위험 공룡을 배치 대기로 옮겨 보안 여유를 확보해주세요.'
    : null;
}

export function exhibitSafetyIssue(
  world: ExhibitOccupancy,
  dinosaur: AdmissionDinosaur,
  tile: Tile,
  at: number,
) {
  const required = dinosaurExhibitRiskPoints(dinosaur);
  if (!required) return null;
  const habitat = compatibleHabitat(world.buildings, dinosaur, tile);
  if (!habitat) return null;
  if (!activeAt(habitat, at)) return '공룡에 맞는 서식지를 먼저 완공해주세요.';
  // Occupied habitats use security even before a visitor path reaches them.
  if (
    dinosaur.isInPark &&
    occupiedHabitatRisk(
      world.buildings,
      dinosaur,
      { x: dinosaur.positionX, y: dinosaur.positionY },
      at,
    )
  )
    return null;

  const center = parkSecurity(world.buildings, at);
  if (!center) return '위험종을 배치하려면 보안센터를 먼저 완공해주세요.';
  return parkExhibitRiskPoints(world, at) + required > center.riskCapacity
    ? '보안센터를 강화하거나 다른 위험 공룡을 배치 대기로 옮겨 보안 여유를 확보해주세요.'
    : null;
}

export function buildingExtraTiles(
  building: Pick<Building, 'typeId'> & { habitatTiles?: unknown },
) {
  return habitatCanExpand(building.typeId)
    ? (readHabitatExpansionOffsets(building.habitatTiles) ?? [])
    : [];
}

export function localBuildingFootprint(building: Building): Tile[] {
  const { width, height } = buildingSize(building);
  return habitatFootprintOffsets(width, height, buildingExtraTiles(building));
}

export function footprint(building: Building): Tile[] {
  return localBuildingFootprint(building).map(({ x, y }) => ({
    x: building.positionX + x,
    y: building.positionY + y,
  }));
}

export function clippedHabitatTiles(building: Building, fenceLayout: unknown) {
  return new Set(
    habitatFenceCuts(fenceLayout, building.id).map(({ tile }) =>
      key({ x: building.positionX + tile.x, y: building.positionY + tile.y }),
    ),
  );
}

type ViewingWalk = { tiles: Tile[]; cornerIndex?: number };

function viewingWalk(
  arrival: Tile,
  joinsFrontage: (outside: Tile, inside: Tile) => boolean,
  isHabitatTile: (tile: Tile) => boolean,
  neighbors: ReadonlyMap<string, Tile[]>,
): ViewingWalk {
  const fence = adjacent(arrival).find((tile) => joinsFrontage(arrival, tile));
  if (!fence) return { tiles: [] };
  const inward = { x: fence.x - arrival.x, y: fence.y - arrival.y };
  const offset = (tile: Tile, step: Tile) => ({ x: tile.x + step.x, y: tile.y + step.y });
  const canStep = (from: Tile, to: Tile) =>
    neighbors.get(key(from))?.some(({ x, y }) => x === to.x && y === to.y);
  const followSide = (start: Tile, step: Tile, face: Tile) => {
    const tiles: Tile[] = [];
    let current = start;
    for (let i = 0; i < 2; i++) {
      const next = offset(current, step);
      if (!canStep(current, next) || !joinsFrontage(next, offset(next, face))) break;
      tiles.push(next);
      current = next;
    }
    return tiles;
  };
  const follow = (direction: number): ViewingWalk => {
    const along = { x: inward.y * direction, y: inward.x * direction };
    const first = [arrival, ...followSide(arrival, along, inward)];
    const end = first[first.length - 1];
    const corner = offset(end, along);
    if (isHabitatTile(offset(corner, inward)) || !canStep(end, corner)) return { tiles: first };
    const second = followSide(corner, inward, { x: -along.x, y: -along.y });
    return second.length
      ? { tiles: [...first, corner, ...second], cornerIndex: first.length }
      : { tiles: first };
  };
  const forward = follow(1);
  const backward = follow(-1);
  if ((forward.cornerIndex !== undefined) !== (backward.cornerIndex !== undefined))
    return forward.cornerIndex !== undefined ? forward : backward;
  return forward.tiles.length >= backward.tiles.length ? forward : backward;
}

function authoredViewingRoutes(
  habitat: Building,
  access: Tile[],
  walkable: ReadonlyMap<string, VisitorRouteNode>,
  neighbors: ReadonlyMap<string, Tile[]>,
): ParkViewingRoute[] {
  const stops = new Set(access.map(key));
  const traversable = new Set(stops);
  for (const tile of footprint(habitat)) {
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const corner = key({ x: tile.x + dx, y: tile.y + dy });
        const faces = neighbors.get(corner)?.filter((face) => stops.has(key(face)));
        if (faces?.length === 2) traversable.add(corner);
      }
    }
  }
  const seen = new Set<string>();
  const routes: ParkViewingRoute[] = [];
  for (const start of access) {
    if (seen.has(key(start))) continue;
    const viewingPath = [start];
    let lastStop = 0;
    const tour = (tile: Tile) => {
      const id = key(tile);
      seen.add(id);
      if (stops.has(id)) lastStop = viewingPath.length - 1;
      for (const next of neighbors.get(id) ?? []) {
        const nextId = key(next);
        if (!traversable.has(nextId) || seen.has(nextId)) continue;
        viewingPath.push(next);
        tour(next);
        viewingPath.push(tile);
      }
    };
    tour(start);
    viewingPath.length = lastStop + 1;
    const destination = viewingPath[lastStop];
    routes.push({
      arrivalPath: routeToTile(walkable.get(key(start))!),
      viewingPath,
      departurePath: routeToTile(walkable.get(key(destination))!).reverse(),
    });
  }
  return routes;
}

function entrancePlot(building: Building) {
  return { x: building.positionX, y: building.positionY, ...buildingSize(building) };
}

type EntranceWorld = Pick<
  AdmissionWorld,
  'gridSizeX' | 'gridSizeY' | 'earlyParcel' | 'islandParcelIds' | 'harborService'
>;
type BranchArea = Pick<BranchState, 'parcelIds' | 'gate'>;

export function inBranch(area: BranchArea, tile: Tile) {
  return ownsParkTile(0, 0, null, tile.x, tile.y, area.parcelIds);
}

export function sameParkArea(world: Pick<AdmissionWorld, 'harborService'>, tiles: readonly Tile[]) {
  const branch = readBranch(world.harborService);
  if (!branch || tiles.length < 2) return true;
  const first = inBranch(branch, tiles[0]);
  return tiles.every((tile) => inBranch(branch, tile) === first);
}

export function entranceSides(building: Building, world: EntranceWorld) {
  const branch = readBranch(world.harborService);
  return getParkLandEntranceSides(
    world.gridSizeX,
    world.gridSizeY,
    world.earlyParcel,
    entrancePlot(building),
    branch
      ? world.islandParcelIds?.filter((id) => !branch.parcelIds.includes(id))
      : world.islandParcelIds,
  );
}

export function onBoundary(building: Building, world: EntranceWorld) {
  return entranceSides(building, world).length > 0;
}

export function entranceSide(building: Building, world: EntranceWorld) {
  const sides = entranceSides(building, world);
  return sides.find((side) => side === building.entranceSide) ?? sides[0] ?? null;
}

export function entranceExit(building: Building, world: EntranceWorld): Tile | null {
  const { x, y, width, height } = entrancePlot(building);
  switch (entranceSide(building, world)) {
    case 'bottom':
      return { x: x + Math.floor(width / 2), y: y - 1 };
    case 'right':
      return { x: x - 1, y: y + Math.floor(height / 2) };
    case 'top':
      return { x: x + Math.floor(width / 2), y: y + height };
    case 'left':
      return { x: x + width, y: y + Math.floor(height / 2) };
    case null:
      return null;
  }
}

export type DinosaurCareWorld = Pick<
  AdmissionWorld,
  'buildings' | 'technologyResearch' | 'leaderId' | 'leaderSelectedAt' | 'firstSynthesis'
>;
type CareDinosaur = Pick<Dinosaur, 'lastFedAt' | 'happiness' | 'hunger'> &
  Partial<
    Pick<
      Dinosaur,
      | 'id'
      | 'careProgress'
      | 'speciesId'
      | 'positionX'
      | 'positionY'
      | 'isInPark'
      | 'hybridSpecies'
      | 'isRelief'
    >
  >;

const CARE_MS_PER_HOUR = 3_600_000;
const CARE_BOUNDARY_EPSILON_MS = 0.001;

function compatibleHabitatAvailableAt(dino: CareDinosaur, world: DinosaurCareWorld | undefined) {
  if (
    !dino.isInPark ||
    !dino.speciesId ||
    dino.positionX === undefined ||
    dino.positionY === undefined
  )
    return Infinity;
  const tile = { x: dino.positionX, y: dino.positionY };
  const species = resolveDinosaurSpecies({ ...dino, speciesId: dino.speciesId });
  let availableAt = Infinity;
  for (const building of world?.buildings ?? []) {
    if (!habitatMatchesSpecies(species, building) || !contains(building, tile)) continue;
    const createdAt = building.createdAt.getTime();
    const retainedLevel =
      building.status === 'UPGRADING' &&
      activeAt(building, createdAt) &&
      habitatMatchesSpecies(species, { typeId: building.typeId, level: building.level - 1 });
    const start =
      building.status === 'ACTIVE' || retainedLevel
        ? createdAt
        : (completionTime(building) ?? Infinity);
    availableAt = Math.min(availableAt, Math.max(createdAt, start));
  }
  return availableAt;
}

function dinosaurCareTimeline(dino: CareDinosaur, world: DinosaurCareWorld | undefined) {
  const checkpoint = dino.careProgress;
  const nurseryUntil =
    checkpoint &&
    typeof checkpoint === 'object' &&
    !Array.isArray(checkpoint) &&
    typeof checkpoint.nurseryUntil === 'number'
      ? checkpoint.nurseryUntil
      : 0;
  const fedAt = Math.max(dino.lastFedAt.getTime(), nurseryUntil);
  const validCheckpoint =
    checkpoint &&
    !Array.isArray(checkpoint) &&
    typeof checkpoint === 'object' &&
    typeof checkpoint.at === 'number' &&
    Number.isFinite(checkpoint.at) &&
    checkpoint.at >= fedAt &&
    typeof checkpoint.savedMs === 'number' &&
    Number.isFinite(checkpoint.savedMs);
  const checkpointAt = validCheckpoint ? (checkpoint.at as number) : fedAt;
  const savedMs = validCheckpoint
    ? Math.max(0, Math.min(checkpoint.savedMs as number, checkpointAt - fedAt))
    : 0;
  const adaptationSteps = (world?.technologyResearch ?? [])
    .filter(({ technologyId }) => technologyId === ENVIRONMENT_ADAPTATION_RESEARCH.technologyId)
    .sort((left, right) => left.completesAt.getTime() - right.completesAt.getTime());
  const alexStartsAt =
    world?.leaderId === 'alex' ? (world.leaderSelectedAt?.getTime() ?? Infinity) : Infinity;
  const protectionStartsAt = Math.min(
    alexStartsAt,
    adaptationSteps[0]?.completesAt.getTime() ?? Infinity,
  );
  const protectedFrom = Number.isFinite(protectionStartsAt)
    ? Math.max(checkpointAt, compatibleHabitatAvailableAt(dino, world))
    : Infinity;
  const phases: Array<{ from: number; saved: number; reduction: number }> = [];
  if (Number.isFinite(protectedFrom)) {
    const changes = adaptationSteps.map(({ level = 1, completesAt }) => ({
      from: Math.max(protectedFrom, completesAt.getTime()),
      research: (TECHNOLOGY_RESEARCH_POLICY.careAdaptationPercent[level - 1] ?? 0) / 100,
    }));
    if (Number.isFinite(alexStartsAt))
      changes.push({ from: Math.max(protectedFrom, alexStartsAt), research: 0 });
    changes.sort((a, b) => a.from - b.from);
    let research = 0;
    for (const change of changes) {
      const { from } = change;
      research = Math.max(research, change.research);
      const leader = from >= alexStartsAt ? PARK_LEADER_BENEFITS.alexCarePercent / 100 : 0;
      const reduction = leader + research * (1 - leader);
      const previous = phases[phases.length - 1];
      if (reduction <= (previous?.reduction ?? 0)) continue;
      const saved = previous
        ? previous.saved + (from - previous.from) * previous.reduction
        : savedMs;
      phases.push({ from, saved, reduction });
    }
  }
  const savedAt = (at: number) => {
    for (let index = phases.length - 1; index >= 0; index--) {
      const phase = phases[index];
      if (at >= phase.from) return phase.saved + (at - phase.from) * phase.reduction;
    }
    return savedMs;
  };
  return {
    protectionStartsAt,
    savedAt,
    elapsedAt: (at: number) => Math.max(0, at - fedAt - savedAt(at)),
    wallAt: (elapsed: number) => {
      let wall = fedAt + savedMs + elapsed;
      for (const { from, saved, reduction } of phases) {
        const elapsedBeforePhase = from - fedAt - saved;
        if (elapsed <= elapsedBeforePhase) break;
        wall = from + (elapsed - elapsedBeforePhase) / (1 - reduction);
      }
      return wall;
    },
  };
}

// Applied after normal decay and retained across moves. Feeding absorbs the
// gain into the new happiness baseline and clears this checkpoint.
function recoveredMood(dino: CareDinosaur) {
  const saved = dino.careProgress;
  return saved &&
    typeof saved === 'object' &&
    !Array.isArray(saved) &&
    typeof saved.recoveredMood === 'number'
    ? saved.recoveredMood
    : 0;
}

export function restoreAlexMood(dino: CareDinosaur, world: DinosaurCareWorld, at: number) {
  const { happiness } = currentDinosaurState(dino, at, world);
  const hours =
    (dinosaurCareTimeline(dino, world).elapsedAt(at) + CARE_BOUNDARY_EPSILON_MS) / CARE_MS_PER_HOUR;
  return {
    ...dinosaurCareCheckpoint(dino, world, at),
    recoveredMood:
      Math.min(100, happiness + 5) - dino.happiness + Math.floor(hours * HAPPINESS_DECAY_PER_HOUR),
  };
}

/** Preserve the exact decay phase before moving a dinosaur or changing habitat eligibility. */
export function dinosaurCareCheckpoint(dino: CareDinosaur, world: DinosaurCareWorld, at: number) {
  if (dino.id && isProtectedFirstSynthesisResult(world.firstSynthesis, dino.id))
    return { at, savedMs: Math.max(0, at - dino.lastFedAt.getTime()) };
  const timeline = dinosaurCareTimeline(dino, world);
  if (timeline.protectionStartsAt > at) return undefined;
  const saved = dino.careProgress;
  return {
    at,
    savedMs: timeline.savedAt(at),
    ...(recoveredMood(dino) && { recoveredMood: recoveredMood(dino) }),
    ...(saved &&
    typeof saved === 'object' &&
    !Array.isArray(saved) &&
    typeof saved.nurseryUntil === 'number'
      ? { nurseryUntil: saved.nurseryUntil }
      : {}),
  };
}

export function dinosaurCareBoundaries(
  dino: CareDinosaur,
  world: DinosaurCareWorld,
  from: number,
  end: number,
) {
  if (dino.isRelief || (dino.id && isProtectedFirstSynthesisResult(world.firstSynthesis, dino.id)))
    return [];
  const timeline = dinosaurCareTimeline(dino, world);
  const elapsed = timeline.elapsedAt(from) + CARE_BOUNDARY_EPSILON_MS;
  const times: number[] = [];
  for (const [rate, remainingSteps] of [
    [HAPPINESS_DECAY_PER_HOUR, dino.happiness + recoveredMood(dino)],
    [HUNGER_INCREASE_PER_HOUR, 100 - dino.hunger],
  ]) {
    const period = CARE_MS_PER_HOUR / rate;
    for (let step = Math.floor(elapsed / period) + 1; step <= remainingSteps; step++) {
      const at = timeline.wallAt(step * period);
      if (at >= end) break;
      if (at > from) times.push(at);
    }
  }
  return times;
}

export function currentDinosaurState(dino: CareDinosaur, at: number, world?: DinosaurCareWorld) {
  if (dino.isRelief || (dino.id && isProtectedFirstSynthesisResult(world?.firstSynthesis, dino.id)))
    return { happiness: dino.happiness, hunger: dino.hunger };
  const elapsed = dinosaurCareTimeline(dino, world).elapsedAt(at) + CARE_BOUNDARY_EPSILON_MS;
  const hours = elapsed / CARE_MS_PER_HOUR;
  return {
    happiness: Math.max(
      0,
      dino.happiness + recoveredMood(dino) - Math.floor(hours * HAPPINESS_DECAY_PER_HOUR),
    ),
    hunger: Math.min(100, dino.hunger + Math.floor(hours * HUNGER_INCREASE_PER_HOUR)),
  };
}

// A missed meal affects the enclosure the guest visits, never all park tickets.
// Average over residents (not appeal or current visitors) so a less popular
// animal cannot hide its poor condition by attracting fewer visitors.
const MAX_CARE_POINTS = 20;
const MAX_CARE_SAVINGS_PER_HOUR = 20;
function viewingCareLoss(
  { hunger, happiness }: ReturnType<typeof currentDinosaurState>,
  relief = 0,
) {
  const hungry = Math.max(0, hunger - PARK_DINOSAUR_RIDES.maxHunger);
  const unhappy = Math.max(0, PARK_DINOSAUR_RIDES.minHappiness - happiness);
  return (
    (12 * hungry) / (100 - PARK_DINOSAUR_RIDES.maxHunger) +
    (8 * unhappy * (1 - relief)) / PARK_DINOSAUR_RIDES.minHappiness
  );
}

function parkWalkingMap(world: AdmissionWorld, at: number, destination?: BranchArea) {
  const branch = readBranch(world.harborService);
  const area = destination ?? branch;
  const inside = ({ x, y }: Tile) =>
    ownsParkTile(world.gridSizeX, world.gridSizeY, world.earlyParcel, x, y, world.islandParcelIds);
  // Both parks use the same editor. Only the walkable graph is split at their boundary.
  const sameSide = (from: Tile, to: Tile) => !area || inBranch(area, from) === inBranch(area, to);
  const gate = area && inside(area.gate) && inBranch(area, area.gate) ? area.gate : null;
  const reservedRoad = branch?.road.tiles.filter(inside) ?? [];
  const existingBuildings = world.buildings.filter(
    (building) => building.createdAt.getTime() <= at,
  );
  const placedDinosaurs = world.dinosaurs.filter((d) => d.isInPark && d.createdAt.getTime() <= at);
  const safari = world.safariLayout ? readSafariState(world.safariLayout) : null;
  const occupied = [
    ...existingBuildings.flatMap(footprint),
    ...reservedRoad,
    ...parkFenceCutTiles(world.fenceLayout),
    ...(safari ? safariWalkBlockedTiles(safari) : []),
    ...placedDinosaurs.map(({ positionX: x, positionY: y }) => ({ x, y })),
  ];
  const blocked = new Set(occupied.map(key));
  const roadBlockedTiles = [
    ...new Map(
      [...occupied, ...(safari ? getSafariBarrierTiles(safari.layout) : [])].map(
        (tile) => [key(tile), tile] as const,
      ),
    ).values(),
  ];
  const segments = safari?.layout.secondaryBarrier;
  const barriers = segments?.length ? new Set(segments.map(getSafariBarrierEdgeKey)) : undefined;
  const authoredTiles =
    readParkRoadTiles(world.roadLayout)?.filter(inside) ?? (destination ? [] : null);
  if (gate && authoredTiles && !authoredTiles.some((tile) => key(tile) === key(gate)))
    authoredTiles.push(gate);
  const roadSet = authoredTiles && new Set(authoredTiles.map(key));
  const canWalk = (tile: Tile) => inside(tile) && !blocked.has(key(tile));
  const onRoad = (tile: Tile) => canWalk(tile) && (!roadSet || roadSet.has(key(tile)));
  const steps = (from: Tile) => {
    if (!onRoad(from)) return [];
    const { x, y } = from;
    return [
      ...adjacent(from),
      { x: x - 1, y: y - 1 },
      { x: x + 1, y: y + 1 },
      { x: x - 1, y: y + 1 },
      { x: x + 1, y: y - 1 },
    ].filter(
      (to) =>
        onRoad(to) &&
        sameSide(from, to) &&
        getPathDiagonalShoulders(from, to).every(
          (tile) => canWalk(tile) && sameSide(from, tile) && !roadSet?.has(key(tile)),
        ) &&
        !(
          barriers &&
          getSafariCornerSeams(from, to).some((seam) => barriers.has(getSafariBarrierEdgeKey(seam)))
        ),
    );
  };
  return {
    gate,
    area,
    // A boarding stop may coincide with a public path. Reserve its footprint
    // for construction without treating it as a barrier for pedestrians.
    reservedRoad: branch ? [...reservedRoad, branch.road.start] : reservedRoad,
    authoredTiles,
    roadBlockedTiles,
    existingBuildings: area
      ? existingBuildings.filter((b) =>
          footprint(b).every((tile) => inBranch(area, tile) === !!destination),
        )
      : existingBuildings,
    placedDinosaurs,
    onRoad,
    barriers,
    steps,
  };
}

export function authoredRoadReservedTiles(world: AdmissionWorld, at = Date.now()) {
  if (
    (!Array.isArray(world.roadLayout) || !world.roadLayout.length) &&
    !readBranch(world.harborService)
  )
    return [];
  const { authoredTiles, steps, gate, reservedRoad } = parkWalkingMap(world, at);
  const reserved = (authoredTiles ?? []).flatMap((tile) => [
    tile,
    ...steps(tile).flatMap((to) => getPathDiagonalShoulders(tile, to)),
  ]);
  if (!authoredTiles && gate) reserved.push(gate);
  return reserved.concat(reservedRoad);
}

/** Construction and care previews follow the local ticket booth, never the other park's gate. */
export function admissionAtTile(
  world: AdmissionWorld,
  at: number,
  tile: Tile,
  viewingQuoteHabitatId?: string,
) {
  const branch = readBranch(world.harborService);
  return admissionSnapshot(
    world,
    at,
    viewingQuoteHabitatId,
    branch && inBranch(branch, tile) ? branch : undefined,
  );
}

export function admissionSnapshot(
  world: AdmissionWorld,
  at: number,
  _viewingQuoteHabitatId?: string,
  destination?: BranchArea,
) {
  const opening = destination ? null : readRecoveryOpening(world.recoveryOpening);
  const recovery = opening && opening.startedAt <= at ? opening : null;
  const team = recovery ? [] : teamOf(world);
  const fieldStaff = new Set<string>();
  const assignments = new Map<string, Set<string>>();
  // The founder is a record with no facility assignment.
  if (team.some((f) => f.figureId === 'gf-047' && f.level < 10)) fieldStaff.add('gf-047');
  const factor = (
    key: 'upkeep' | 'safety' | 'demand' | 'stress',
    target: Parameters<typeof support>[2],
    used = true,
  ) => {
    if (!team.length) return 0;
    const bonus = support(team, key, target);
    if (
      used &&
      bonus.figureId &&
      team.some(
        (f) =>
          f.figureId === bonus.figureId &&
          f.level < 10 &&
          world.buildings.some((b) => b.id === f.assignedBuildingId && activeAt(b, at)),
      )
    ) {
      fieldStaff.add(bonus.figureId);
      if (target?.habitatId) {
        const ids = assignments.get(bonus.figureId) ?? new Set<string>();
        ids.add(target.habitatId);
        assignments.set(bonus.figureId, ids);
      }
    }
    return bonus.percent;
  };
  const recoveryDinosaur = recovery
    ? world.dinosaurs.find(
        (dinosaur) => dinosaur.id === recovery.dinosaurId && dinosaur.createdAt.getTime() <= at,
      )
    : undefined;
  const entrances = destination
    ? []
    : world.buildings.filter((b) => b.typeId === PARK_ADMISSION.entranceTypeId);
  const entrance =
    entrances.find((b) => onBoundary(b, world) && activeAt(b, at)) ?? entrances[0] ?? null;
  const side = entrance && entranceSide(entrance, world);
  const {
    gate,
    area,
    reservedRoad,
    authoredTiles,
    roadBlockedTiles,
    existingBuildings,
    placedDinosaurs,
    onRoad,
    barriers,
    steps,
  } = parkWalkingMap(world, at, destination);
  const boundaryReady = destination
    ? !!gate && onRoad(gate)
    : !!entrance && !!side && activeAt(entrance, at);
  const neighborsByTile = new Map<string, Tile[]>();
  const routeNeighbors = (from: Tile) => {
    const tileKey = key(from);
    const known = neighborsByTile.get(tileKey);
    if (known) return known;
    const tiles = steps(from);
    neighborsByTile.set(key(from), tiles);
    return tiles;
  };
  const start = destination ? gate : boundaryReady ? entranceExit(entrance!, world) : null;
  const walkable = traceVisitorRoads<VisitorRouteNode>(
    start && onRoad(start) ? [{ tile: start, distance: 0, parent: null }] : [],
    routeNeighbors,
    (parent, tile, distance) => ({ tile, distance, parent }),
  );
  const paths = new Map<string, Tile>();
  if (gate && !authoredTiles) paths.set(key(gate), gate);
  const pathEdges = new Map<string, { from: Tile; to: Tile }>();
  if (authoredTiles) {
    for (const from of authoredTiles) {
      if (!onRoad(from)) continue;
      paths.set(key(from), from);
      for (const to of routeNeighbors(from)) {
        const edge = { from, to };
        const id = getSafariBarrierEdgeKey(edge);
        if (!pathEdges.has(id)) pathEdges.set(id, edge);
      }
    }
  }
  const access = new Map<string, Tile[]>();
  const visitorPaths = new Map<string, Tile[]>();
  const viewingEdges = (building: Building, authored: boolean) => {
    const clipped = clippedHabitatTiles(building, world.fenceLayout);
    return footprint(building)
      .filter((tile) => !clipped.has(key(tile)))
      .flatMap((from) =>
        adjacent(from).filter(
          (to) => !authored || !barriers?.has(getSafariBarrierEdgeKey({ from, to })),
        ),
      );
  };
  const connect = (building: Building) => {
    const candidates = viewingEdges(building, !!authoredTiles)
      .flatMap((tile) => walkable.get(key(tile)) ?? [])
      .sort((a, b) => a.distance - b.distance);
    const target = candidates[0];
    if (!target) return false;
    access.set(
      building.id,
      candidates.map(({ tile }) => tile),
    );
    const route: Tile[] = [];
    for (let current: VisitorRouteNode | null = target; current; current = current.parent) {
      if (!authoredTiles) paths.set(key(current.tile), current.tile);
      if (!authoredTiles && current.parent) {
        const edge = { from: current.parent.tile, to: current.tile };
        pathEdges.set(getSafariBarrierEdgeKey(edge), edge);
      }
      route.push(current.tile);
    }
    visitorPaths.set(building.id, route.reverse());
    return true;
  };
  const habitats = existingBuildings.filter(
    (b) =>
      getBuildingById(b.typeId)?.category === BuildingCategory.DINOSAUR &&
      activeAt(b, at) &&
      connect(b),
  );
  const platforms = existingBuildings.filter(
    (b) => b.typeId === PARK_ADMISSION.platformTypeId && activeAt(b, at) && connect(b),
  );
  const connectedRideVenueIds = existingBuildings
    .filter(
      (b) =>
        !recovery &&
        b.typeId === PARK_DINOSAUR_RIDES.buildingTypeId &&
        activeAt(b, at) &&
        connect(b),
    )
    .map(({ id }) => id);
  const resort = existingBuildings.find(
    (building) => building.typeId === PARK_RESORT.buildingTypeId,
  );
  const resortPath =
    !recovery && resort && activeAt(resort, at) && connect(resort)
      ? visitorPaths.get(resort.id)
      : undefined;
  type Exhibit = { id: string; dinosaurIds: string[]; interest: number };
  const exhibits = new Map<string, Exhibit>();
  const enrichment = new Map<string, ReturnType<typeof measureHabitatEnrichment>>();
  const careUnlocked = !recovery && (world.level ?? 1) >= HABITAT_ENRICHMENT_UNLOCK_LEVEL;
  const states = new Map<string, ReturnType<typeof currentDinosaurState>>();
  const stateAt = (dino: AdmissionDinosaur) => {
    const known = states.get(dino.id);
    if (known) return known;
    const state = currentDinosaurState(dino, at, world);
    states.set(dino.id, state);
    return state;
  };
  for (const habitat of habitats) {
    // Assigning a keeper creates an empty props record. It must not change
    // the environment or demand of an otherwise identical bare meadow.
    if (
      !(careUnlocked && habitat.typeId === 'habitat-grassland') &&
      !readHabitatEnrichment(habitat)
    )
      continue;
    const clipped = clippedHabitatTiles(habitat, world.fenceLayout);
    const residents = placedDinosaurs
      .filter((dino) => contains(habitat, { x: dino.positionX, y: dino.positionY }))
      .map((dino) => ({ ...dino, ...stateAt(dino) }));
    enrichment.set(
      habitat.id,
      measureHabitatEnrichment(
        footprint(habitat),
        worldEnrichment(habitat),
        residents,
        access.get(habitat.id) ?? [],
        clipped.size,
        factor('stress', { typeId: habitat.typeId, habitatId: habitat.id }, residents.length > 0),
      ),
    );
  }
  const visible: AdmissionDinosaur[] = [];
  const groups = new Map<
    string,
    Array<{ id: string; appeal: number; quality: number; exhibit: Exhibit }>
  >();
  const activeDinosaurs = recoveryDinosaur ? [recoveryDinosaur] : recovery ? [] : placedDinosaurs;
  for (const dinosaur of activeDinosaurs) {
    if (!recovery && dinosaur.isRelief) continue;
    const species = resolveDinosaurSpecies(dinosaur);
    if (!species) continue;
    const habitat =
      dinosaur.isInPark &&
      habitats.find(
        (building) =>
          (!recovery || building.id === recovery.habitatId) &&
          contains(building, { x: dinosaur.positionX, y: dinosaur.positionY }) &&
          habitatMatchesSpecies(species, building) &&
          // New aquatic and carnivore permits gate placement only. Preserve existing exhibits.
          (!giantPastureLevel(species) || !giantPastureIssue(world, species, building, at)),
      );
    const temporary = !habitat && dinosaur.isRelief && recovery;
    if (!habitat && !temporary) continue;
    const id = habitat ? habitat.id : `recovery-${dinosaur.id}`;
    if (temporary && start) {
      paths.set(key(start), start);
      visitorPaths.set(id, [start]);
    }
    const exhibit = exhibits.get(id) ?? { id, dinosaurIds: [], interest: 0 };
    exhibit.dinosaurIds.push(dinosaur.id);
    exhibits.set(id, exhibit);
    visible.push(dinosaur);

    const state = stateAt(dinosaur);
    const affinityStress =
      habitat && dinosaur.hybridSpecies
        ? hybridAffinityStress(
            readExperimentalHybridIdentity(dinosaur.hybridSpecies),
            experimentalHybridEnvironmentForHabitat(habitat.typeId),
          )
        : 0;
    const stress = Math.min(100, (enrichment.get(id)?.stress ?? 0) + affinityStress);
    const quality =
      (0.5 + (0.5 * state.happiness) / 100) * (state.hunger > 80 ? 0.5 : 1) * (1 - stress / 500);
    const appeal = dinosaurCompetitiveStats(dinosaur)?.appeal ?? species.stats.popularity;
    const group = groups.get(species.id) ?? [];
    group.push({ id: dinosaur.id, appeal, quality, exhibit });
    groups.set(species.id, group);
  }
  const viewingWalks = new Map<string, ViewingWalk>();
  const viewingRoutes = new Map<string, ParkViewingRoute[]>();
  for (const habitat of habitats) {
    if (!exhibits.has(habitat.id) || !hasEditableHabitatFence(habitat.typeId)) continue;
    if (authoredTiles) {
      const routes = authoredViewingRoutes(
        habitat,
        access.get(habitat.id) ?? [],
        walkable,
        neighborsByTile,
      );
      viewingRoutes.set(habitat.id, routes);
      if (routes[0]?.viewingPath.length > 1)
        viewingWalks.set(habitat.id, { tiles: routes[0].viewingPath });
      continue;
    }
    const arrival = visitorPaths.get(habitat.id)?.at(-1);
    if (!arrival) continue;
    const clipped = clippedHabitatTiles(habitat, world.fenceLayout);
    const walk = viewingWalk(
      arrival,
      (outside, inside) =>
        contains(habitat, inside) &&
        !clipped.has(key(inside)) &&
        !barriers?.has(getSafariBarrierEdgeKey({ from: outside, to: inside })),
      (tile) => contains(habitat, tile),
      neighborsByTile,
    );
    const route = walk.tiles;
    if (route.length < 2) continue;
    viewingWalks.set(habitat.id, walk);
    route.slice(1).forEach((to, index) => {
      paths.set(key(to), to);
      const edge = { from: route[index], to };
      const edgeKey = getSafariBarrierEdgeKey(edge);
      if (!pathEdges.has(edgeKey)) pathEdges.set(edgeKey, edge);
    });
  }
  let attraction = 0,
    weightedQuality = 0;
  for (const group of groups.values()) {
    group
      .sort(
        (a, b) =>
          b.appeal * b.quality - a.appeal * a.quality ||
          b.quality - a.quality ||
          a.id.localeCompare(b.id, 'en'),
      )
      .slice(0, 3)
      .forEach((dino, rank) => {
        const weight = dino.appeal * [1, 0.25, 0.1][rank];
        attraction += weight;
        weightedQuality += weight * dino.quality;
        dino.exhibit.interest += weight * dino.quality;
      });
  }
  const quality = attraction ? weightedQuality / attraction : 0;
  const stall =
    !recovery && (world.level ?? 0) >= ICE_CREAM_STALL_UNLOCK_LEVEL
      ? existingBuildings.find(
          (building) => building.typeId === ICE_CREAM_STALL_ID && activeAt(building, at),
        )
      : undefined;
  const stallRoute =
    stall &&
    chooseIceCreamRoute(
      stall.id,
      footprint(stall).flatMap((from) =>
        adjacent(from).flatMap((to) => {
          const node = walkable.get(key(to));
          if (!node || !paths.has(key(to)) || barriers?.has(getSafariBarrierEdgeKey({ from, to })))
            return [];
          return [routeToTile(node)];
        }),
      ),
      new Map(
        [...exhibits].map(([id, exhibit]) => [
          id,
          { interest: exhibit.interest, path: visitorPaths.get(id) ?? [] },
        ]),
      ),
    );
  const levels = researchAt(world.technologyResearch, at);
  const guestStops = new Map<string, GuestFacilityStop>();
  if (!recovery && world.isOpen && (world.level ?? 0) >= 20 && exhibits.size) {
    // Only a road on an actual exhibit itinerary can serve passing guests.
    const tourTiles = new Set<string>();
    for (const id of exhibits.keys()) {
      for (const tile of visitorPaths.get(id) ?? []) tourTiles.add(key(tile));
      for (const tile of viewingWalks.get(id)?.tiles ?? []) tourTiles.add(key(tile));
      for (const route of viewingRoutes.get(id) ?? [])
        for (const tile of [...route.arrivalPath, ...route.viewingPath, ...route.departurePath])
          tourTiles.add(key(tile));
    }
    // Multi-source walk distances respect actual road links and barriers. Older
    // exhibits win ties even when the database returns a different row order.
    const opened = new Map(existingBuildings.map((b) => [b.id, b.createdAt.getTime()]));
    const sources = [...exhibits.keys()]
      .sort((a, b) => (opened.get(a) ?? 0) - (opened.get(b) ?? 0) || a.localeCompare(b))
      .flatMap((id) =>
        (viewingWalks.get(id)?.tiles ?? visitorPaths.get(id)?.slice(-1) ?? [])
          .filter((tile) => walkable.has(key(tile)))
          .map((tile) => ({ tile, distance: 0, id })),
      );
    const districts = traceVisitorRoads(sources, routeNeighbors, (parent, tile, distance) => ({
      id: parent.id,
      tile,
      distance,
    }));
    for (const b of existingBuildings) {
      const definition = getBuildingById(b.typeId);
      if (
        definition?.category !== BuildingCategory.AMENITY ||
        b.typeId === ICE_CREAM_STALL_ID ||
        !activeAt(b, at)
      )
        continue;
      let nearest: VisitorRouteNode | undefined;
      for (const from of footprint(b))
        for (const to of adjacent(from)) {
          const node = walkable.get(key(to));
          if (
            node &&
            tourTiles.has(key(to)) &&
            !barriers?.has(getSafariBarrierEdgeKey({ from, to })) &&
            (!nearest || node.distance < nearest.distance)
          )
            nearest = node;
        }
      if (nearest) {
        const district = districts.get(key(nearest.tile))?.id;
        guestStops.set(b.id, {
          building: b.id,
          district,
          type: b.typeId,
          rank: completedOperatingLevel(b, at),
          tile: key(nearest.tile),
          distance: nearest.distance / 10, // Road distances are stored in tenths of a tile.
          seats: Math.ceil(
            (Math.max(1, definition.baseStats.capacity ?? 1) *
              (100 + effectOf(levels, 'ops-comfort'))) /
              100,
          ),
        });
      }
    }
  }
  const iceCream =
    stallRoute && new ParkIceCreamSettlement(world.iceCreamService).summary(stallRoute, at, world);
  const themeLevel = completedAdmissionResearchLevel(world, THEMED_EXHIBITION_RESEARCH, at);
  const themedUnlocked = themeLevel >= 1;
  const giant = world.themedExhibition === 'giant-footprints' && themeLevel >= 2;
  const themedEnabled = giant || world.themedExhibition === 'herbivore-friends';
  const giants = GIANT_EXHIBITION_SPECIES;
  const themedMissingSpecies = (giant ? giants : HERBIVORE_FRIENDS_SPECIES).filter(
    (id) => !groups.has(id),
  );
  const themedActive = !recovery && themedUnlocked && themedEnabled && !themedMissingSpecies.length;
  const demand =
    ((destination ? 0 : 8) + 4 * attraction + 4 * Math.max(0, groups.size - 1)) *
    quality *
    (1 + effectOf(levels, 'ops-marketing') / 100) *
    (1 +
      factor('demand', {
        theme: themedActive,
        landscaped: existingBuildings.some(
          (b) =>
            b.typeId.startsWith('decoration-') && b.typeId !== 'decoration-path' && activeAt(b, at),
        ),
      }) /
        100) *
    (themedActive
      ? 1 + (themeLevel >= 3 ? effectOf(levels, 'ops-exhibitions') : giant ? 6 : 3) / 100
      : 1);
  const entryResearchLevel = completedAdmissionResearchLevel(
    world,
    ENTRANCE_RESEARCH.technologyId,
    at,
  );
  const entryBonus = TECHNOLOGY_RESEARCH_POLICY.entryBonusPercent[entryResearchLevel - 1] ?? 0;
  const entranceLevel = entrance ? completedOperatingLevel(entrance, at) : null;
  // Temporary relief uses a gate-side reception even if an old save lacks a usable park gate.
  const reliefGate = !!recoveryDinosaur?.isRelief && visible.length > 0;
  const operatingEntranceLevel = recovery && (entranceLevel || reliefGate) ? 1 : entranceLevel;
  const branch = destination && readBranch(world.harborService);
  // The branch has a one-tile arrival point. Its transport limits the preview,
  // not the level or research bonuses of the main entrance.
  const entranceRate = branch?.vehicle
    ? (PARK_BRANCH.vehicles[branch.vehicle].seats * 60) / branchRoundTripSeconds(branch.road.length)
    : operatingEntranceLevel
      ? (getParkEntranceStats(operatingEntranceLevel).capacity *
          (100 + (recovery ? 0 : entryBonus))) /
        100
      : 0;
  const entranceConnected = (boundaryReady || reliefGate) && exhibits.size > 0;
  const gateCapacity = entranceConnected ? entranceRate : 0;
  const occupancyCapacity = exhibits.size
    ? PARK_ADMISSION.baseCapacity + (exhibits.size - 1) * PARK_ADMISSION.additionalExhibitCapacity
    : 0;
  const visitSeconds = effectOf(levels, 'ops-flow', PARK_ADMISSION.visitSeconds);
  const exhibitCapacity = (occupancyCapacity * 60) / visitSeconds;
  const harbor = harborSnapshot(world.harborService, world.level ?? 1, at);
  const capacity = Math.min(gateCapacity, exhibitCapacity, harbor.visitorsPerMinute);
  const admittingVisitors =
    (destination ? !!branch?.open : world.isOpen) && gateCapacity > 0 && visible.length > 0;
  const healthy = visible.some((d) => {
    const s = stateAt(d);
    return s.happiness >= 80 && s.hunger <= 20;
  });
  // Existing feed/interaction history survives hunger and happiness decay.
  const careCompleted =
    world.admissionCareCompleted || visible.some((d) => d.intimacy > 0) || healthy || !!recovery;
  const requirements: string[] = [];
  if (!reliefGate && !destination) {
    if (!entrance) requirements.push('입구 게이트를 준비해주세요.');
    else if (!boundaryReady) requirements.push('입구를 파크 테두리로 무료 이동해주세요.');
  }
  if (boundaryReady && !habitats.length && !visible.length)
    requirements.push('입구와 서식지 사이에 방문객 길이 필요해요.');
  if (!visible.length) requirements.push('길이 닿는 서식지에 공룡을 배치해주세요.');
  if (visible.length && !careCompleted)
    requirements.push('첫 공룡에게 먹이를 주고 돌봄을 마쳐주세요.');
  const security = parkSecurity(world.buildings, at);
  const exhibitsReceivingSecurity = security?.hazardousUpkeepReductionPercent
    ? new Set(visible.map(({ id }) => id))
    : new Set<string>();
  // Upkeep is charged once for the whole island. Trace the booth's own paths for
  // care discounts without adding branch stops to the main visitor itinerary.
  const upkeepHabitats = [...habitats];
  const onDuty = !recovery && (world.level ?? 1) >= 10;
  const crew = employees(onDuty ? world.growthJournal : null);
  const animals = onDuty ? placedDinosaurs.filter((d) => !d.isRelief) : [];
  const reliefByVet = vetRelief(animals.length, crew.vet);
  const carePenalty = new Map<string, number>();
  const careSavings = new Map<string, number>();
  const scoreCare = (id: string, residents: readonly string[]) => {
    if (!residents.length || recovery) return;
    const loss = residents.reduce(
      (sum, key) => sum + viewingCareLoss(states.get(key)!, reliefByVet),
      0,
    );
    carePenalty.set(id, Math.min(MAX_CARE_POINTS, Math.round(loss / residents.length)));
  };
  for (const exhibit of exhibits.values()) scoreCare(exhibit.id, exhibit.dinosaurIds);
  if (!destination && !recovery && area && gate && onRoad(gate)) {
    const reachable = traceVisitorRoads(
      [{ tile: gate, distance: 0 }],
      authoredTiles ? routeNeighbors : () => [],
      (_, tile, distance) => ({ tile, distance }),
    );
    for (const b of world.buildings) {
      if (
        getBuildingById(b.typeId)?.category !== BuildingCategory.DINOSAUR ||
        !activeAt(b, at) ||
        !footprint(b).every((tile) => inBranch(area, tile))
      )
        continue;
      if (!viewingEdges(b, true).some((tile) => reachable.has(key(tile)))) continue;
      upkeepHabitats.push(b);
      if (careUnlocked) {
        const residents = placedDinosaurs.filter((d) => {
          if (d.isRelief || !contains(b, { x: d.positionX, y: d.positionY })) return false;
          const species = resolveDinosaurSpecies(d);
          return (
            species &&
            habitatMatchesSpecies(species, b) &&
            (!giantPastureLevel(species) || !giantPastureIssue(world, species, b, at))
          );
        });
        for (const d of residents) stateAt(d);
        scoreCare(
          b.id,
          residents.map((d) => d.id),
        );
      }
    }
  }
  const operatingVisitorsPerMinute = Math.min(demand, capacity);
  const shuttle = shuttleSnapshot({
    now: at,
    shortWalk: world.leaderId === 'yujin' && (world.level ?? 0) >= 10,
    parkLevel: world.level ?? 0,
    shuttleService: world.shuttleService,
    buildings: world.buildings,
    exhibits,
    exhibitInterest: weightedQuality,
    visitorPaths,
    operatingVisitorsPerMinute,
    isOperating: !recovery && admittingVisitors && careCompleted,
  });
  const maintenanceRank = completedAdmissionResearchLevel(world, FACILITY_MAINTENANCE_RESEARCH, at);
  const maintenancePercent =
    TECHNOLOGY_RESEARCH_POLICY.facilityMaintenancePercent[maintenanceRank - 1] ?? 0;
  const reliefHabitat = recovery && habitats.find(({ id }) => exhibits.has(id));
  const reliefHabitatCost = reliefHabitat
    ? operatingMaintenance(reliefHabitat, at)
    : (getBuildingById('habitat-grassland')?.baseStats.maintenanceCost ?? 0);
  const recoverySecurity =
    recovery && visible.some((dinosaur) => dinosaurExhibitRiskPoints(dinosaur) > 0)
      ? world.buildings.find((b) => b.typeId === SECURITY_CENTER_TYPE_ID && activeAt(b, at))
      : undefined;
  let facilities = 0;
  const facilityMaintenance = recovery
    ? Number(boundaryReady || reliefGate) * getParkEntranceStats(1).maintenanceCost +
      reliefHabitatCost +
      (recoverySecurity ? operatingMaintenance(recoverySecurity, at) : 0)
    : world.buildings
        .filter((b) => activeAt(b, at))
        .reduce((sum, b) => {
          const cost = operatingMaintenance(b, at);
          const discounted = cost * (1 - factor('upkeep', { typeId: b.typeId }, cost > 0) / 100);
          if (discounted > 0) facilities++;
          const loss = carePenalty.get(b.id);
          if (careUnlocked && loss !== undefined) {
            // Only reduce this habitat's remaining upkeep, never issue gold.
            const net = discounted * (1 - maintenancePercent / 100);
            const saving = Math.min(
              MAX_CARE_SAVINGS_PER_HOUR,
              (net * (MAX_CARE_POINTS - loss)) / 100,
            );
            if (saving > 0) careSavings.set(b.id, saving);
          }
          return sum + discounted;
        }, 0);
  // Staff pay shares the normal cash ledger, fractional carry and offline rate.
  // It is neither a facility purchase nor eligible for facility discounts.
  const cleaner = iceCream?.cleaner;
  const cleaners = cleaner?.staffing?.count ?? (cleaner?.employed ? 1 : 0);
  // A prepaid shift covers one person, never a whole team.
  const paidCleaners = Math.max(0, cleaners - (cleaner?.activeUntil ? 1 : 0));
  const paidKeepers =
    recovery || destination
      ? 0
      : world.buildings.reduce((sum, building) => {
          if (building.typeId !== 'habitat-grassland' || building.createdAt.getTime() > at)
            return sum;
          const keeper = readHabitatEnrichment(building)?.keeper;
          if (!keeper?.employed || (keeper.hiredAt ?? keeper.startedAt) > at) return sum;
          return sum + Math.max(0, keeperCount(keeper) - ((keeper.prepaidUntil ?? 0) > at ? 1 : 0));
        }, 0);
  const staffHourlyGold =
    recovery || destination
      ? 0
      : paidKeepers * staffHourlyGoldFor(world, 'keeper') +
        paidCleaners * staffHourlyGoldFor(world, 'cleaner') +
        crew.maintenance * wages.maintenance +
        crew.vet * wages.vet +
        crew.security * wages.security;
  const safariRisk = new Set(
    onDuty && world.safariLayout
      ? readSafariState(world.safariLayout).layout.zones.carnivore.dinosaurIds
      : [],
  );
  let hazardousGold = 0;
  const animalGold = (recovery ? visible : world.dinosaurs)
    .filter((d) => d.createdAt.getTime() <= at && (recovery || !d.isRelief))
    .reduce((sum, dinosaur) => {
      const species = resolveDinosaurSpecies(dinosaur);
      if (!species) return sum;
      const habitat = dinosaur.isInPark
        ? upkeepHabitats.find((h) => contains(h, { x: dinosaur.positionX, y: dinosaur.positionY }))
        : undefined;
      const branchResident =
        !destination &&
        area &&
        habitat &&
        !habitats.includes(habitat) &&
        habitatMatchesSpecies(species, habitat) &&
        (!giantPastureLevel(species) || !giantPastureIssue(world, species, habitat, at));
      const reduction =
        (exhibitsReceivingSecurity.has(dinosaur.id) || branchResident) &&
        hasHazardousUpkeep(species)
          ? (security?.hazardousUpkeepReductionPercent ?? 0) / 100
          : 0;
      const risk = hasHazardousUpkeep(species) ? effectOf(levels, 'care-isolation') : 0;
      const environment = environmentCare(habitat?.typeId, levels);
      const actual =
        species.stats.maintenanceCost *
        (habitat && (hasHazardousUpkeep(species) || habitat.typeId === 'habitat-pterosaur-dome')
          ? 1 - factor('safety', { typeId: habitat.typeId, habitatId: habitat.id }) / 100
          : 1) *
        (1 - reduction) *
        (1 - risk / 100) *
        (1 - effectOf(levels, 'care-upkeep') / 100) *
        (1 - environment / 100);
      if (
        onDuty &&
        dinosaurExhibitRiskPoints(dinosaur) > 0 &&
        (dinosaur.isInPark || safariRisk.has(dinosaur.id))
      )
        hazardousGold += actual;
      return sum + actual;
    }, 0);
  const facilityGold =
    (facilityMaintenance * (100 - maintenancePercent)) / 100 -
    [...careSavings.values()].reduce((sum, saving) => sum + saving, 0);
  const staffWork = {
    facilities,
    facilityGold,
    animals: animals.length,
    unhappy: animals.filter((d) => stateAt(d).happiness < PARK_DINOSAUR_RIDES.minHappiness).length,
    risk: onDuty ? parkExhibitRiskPoints(world, at) : 0,
    hazardousGold,
  };
  const staffBenefits = {
    maintenance: jobSaving('maintenance', staffWork, crew.maintenance),
    security: jobSaving('security', staffWork, crew.security),
    vetRelief: reliefByVet,
  };
  const hourlyMaintenance =
    animalGold +
    facilityGold +
    staffHourlyGold +
    (recovery ? 0 : shuttle.hourlyGold) -
    (destination ? 0 : staffBenefits.maintenance + staffBenefits.security);
  const routeLeader = world.leaderId === 'sora' && !recovery;
  const extraSeats = new Set<string>();
  const priority = new Set<string>();
  if (routeLeader) {
    const first = habitats
      .filter((h) => exhibits.has(h.id))
      .sort(
        (a, b) =>
          (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
      )[0];
    if (first) extraSeats.add(first.id);
    if ((world.level ?? 1) >= 20) {
      const history = world.growthJournal as {
        counts?: Record<string, number>;
        earned?: Record<string, number>;
      } | null;
      const novel = new Set(
        visible
          .filter((d) => {
            const mark = 'species:' + d.speciesId;
            return history?.earned?.[mark] === undefined && (history?.counts?.[mark] ?? 0) < 30;
          })
          .map((d) => d.id),
      );
      for (const exhibit of exhibits.values())
        if (exhibit.dinosaurIds.some((id) => novel.has(id))) priority.add(exhibit.id);
    }
  }
  const dualFrontage = routeLeader && (world.level ?? 1) >= 10;
  const savedViewing = readExhibitViewing(world.exhibitViewing);
  const viewingFrontages = new Map<string, Array<{ tile: Tile; face: number }>>();
  const localViewing = new Map<string, ParkHabitatViewing>();
  for (const habitat of habitats) {
    const level = savedViewing.get(habitat.id);
    if (!exhibits.has(habitat.id) || !hasEditableHabitatFence(habitat.typeId)) continue;
    const clipped = clippedHabitatTiles(habitat, world.fenceLayout);
    const publicStops = new Map(
      (access.get(habitat.id) ?? [])
        .filter((tile) => paths.has(key(tile)))
        .map((tile) => [key(tile), tile]),
    );
    const edges = new Map<string, { tile: Tile; face: number }>();
    for (const inside of footprint(habitat)) {
      if (clipped.has(key(inside))) continue;
      adjacent(inside).forEach((outside, face) => {
        const stop = publicStops.get(key(outside));
        if (!stop || barriers?.has(getSafariBarrierEdgeKey({ from: inside, to: stop }))) return;
        edges.set(`${key(stop)}:${face}`, { tile: stop, face });
      });
    }
    const frontage = [...edges.values()];
    if (dualFrontage && new Set(frontage.map((edge) => edge.face)).size >= 2)
      extraSeats.add(habitat.id);
    viewingFrontages.set(habitat.id, frontage);
    const improvement = level && activeExhibitViewing(frontage, level);
    if (improvement) localViewing.set(habitat.id, improvement);
  }
  return {
    isBranch: !!destination,
    branchVisitors: destination
      ? (branch?.guests.filter((guest) => guest.paid && guest.leavesAt > at).length ?? 0)
      : undefined,
    entrance,
    entranceLevel,
    entranceRate,
    entranceConnected,
    entranceSide: side,
    boundaryReady,
    reservedRoad,
    pathTiles: [...paths.values()],
    connectedRoadTiles: [...walkable.values()].map(({ tile }) => tile),
    pathEdges: [...pathEdges.values()],
    roadsAuthored: authoredTiles !== null,
    roadBlockedTiles,
    connectedHabitatIds: habitats.map((habitat) => habitat.id),
    connectedPlatformIds: platforms.map((platform) => platform.id),
    guestStops,
    connectedRideVenueIds,
    resortPath,
    exhibitedDinosaurIds: visible.map((dinosaur) => dinosaur.id),
    themedExhibition: {
      unlocked: themedUnlocked,
      enabled: themedEnabled,
      active: themedActive,
      missingSpecies: [...themedMissingSpecies],
      ...(themeLevel >= 2 && {
        giants: { selected: giant, missing: giants.filter((id) => !groups.has(id)) },
      }),
    },
    requirements,
    canOpen: requirements.length === 0,
    demand,
    visitSeconds,
    offlineBoost: effectOf(levels, 'ops-offline'),
    capacity,
    occupancyCapacity,
    gateCapacity,
    exhibitCapacity,
    exhibits,
    exhibitInterest: weightedQuality,
    enrichment,
    carePenalty,
    careSavings,
    stallRoute,
    iceCream,
    routeLeader,
    extraSeats,
    priority,
    viewingFrontages,
    galleries: !recovery && world.leaderId === 'mira' ? guestPlans(world, at) : [],
    localViewing,
    platforms,
    neighborsByTile,
    access,
    visitorPaths,
    viewingWalks,
    viewingRoutes,
    entranceResearchCompleted: entryResearchLevel > 0,
    admittingVisitors,
    visitorsPerMinute: admittingVisitors ? operatingVisitorsPerMinute : 0,
    fieldStaff: [...fieldStaff]
      .filter(
        (id) => !assignments.has(id) || [...assignments.get(id)!].some((h) => exhibits.has(h)),
      )
      .sort(),
    hourlyMaintenance,
    staffHourlyGold,
    staffWork,
    staffBenefits,
    isRecovery: !!recovery,
    harbor,
    shuttle,
  };
}

type AdmissionSnapshot = ReturnType<typeof admissionSnapshot>;

export function exhibitArrivalSeconds(snapshot: AdmissionSnapshot, exhibitId: string) {
  const path = snapshot.visitorPaths.get(exhibitId);
  if (!path?.length) return Infinity;
  const short = snapshot.shuttle.state.destinations.some(
    (d) => d.exhibitId === exhibitId && d.shortWalk,
  );
  return walkingTime(parkPathDistance(path), short);
}

/** Route each platform to the closest active exhibit using accessible perimeter tiles. */
export function platformAssignments(snapshot: AdmissionSnapshot) {
  const starts = [...snapshot.exhibits.keys()]
    .sort((a, b) => a.localeCompare(b, 'en'))
    .flatMap((exhibitId) =>
      (snapshot.access.get(exhibitId) ?? []).map((tile) => ({ tile, exhibitId, distance: 0 })),
    );
  const nearest = traceVisitorRoads(
    starts,
    (tile) => snapshot.neighborsByTile.get(key(tile)) ?? [],
    ({ exhibitId }, tile, distance) => ({ tile, exhibitId, distance }),
  );
  const assigned = new Map<string, string>();
  for (const platform of snapshot.platforms) {
    const routes = (snapshot.access.get(platform.id) ?? [])
      .flatMap((tile) => nearest.get(key(tile)) ?? [])
      .sort((a, b) => a.distance - b.distance || a.exhibitId.localeCompare(b.exhibitId, 'en'));
    if (routes[0]) assigned.set(platform.id, routes[0].exhibitId);
  }
  return assigned;
}

function exhibitViewingCapacity(deckLevel: number, localCapacity = 0, bonus = 0) {
  const deckCapacity = deckLevel
    ? getViewingPlatformStats(deckLevel).capacity
    : PARK_ADMISSION.baseExhibitViewingCapacity;
  return Math.max(deckCapacity, localCapacity) + bonus;
}

function viewingExperience(
  visitors: number,
  deckLevel: number,
  travelPenalty = 0,
  localCapacity = 0,
  bonus = 0,
): ExhibitViewingExperience {
  const viewingCapacity = exhibitViewingCapacity(deckLevel, localCapacity, bonus);
  const crowdingPercent = visitors
    ? Math.round(100 * Math.max(0, 1 - viewingCapacity / visitors))
    : 0;
  const satisfactionPercent = Math.max(
    0,
    Math.min(100, Math.round(75 + 5 * deckLevel - 0.3 * crowdingPercent) - travelPenalty),
  );
  return { crowdingPercent, satisfactionPercent };
}

type ViewingAllocation = { id: string; visitors: number; viewingCapacity: number };

export type GuidedRoutes = Map<string, { visitors: number; transfers: string[] }>;

export function redirectExhibitVisitors(
  allocations: readonly ViewingAllocation[],
  priority?: ReadonlySet<string>,
  specialTour = false,
  routes?: GuidedRoutes,
) {
  // A special tour already redirects one ticket in ten. Reserve that share first.
  const cap = PARK_LEADER_BENEFITS.soraRedistributionPercent - (specialTour ? 10 : 0);
  const counts = new Map(allocations.map(({ id, visitors }) => [id, visitors]));
  const spare = allocations
    .filter(({ visitors, viewingCapacity }) => visitors < viewingCapacity)
    .map(({ id, visitors, viewingCapacity }) => ({ id, seats: viewingCapacity - visitors }))
    .sort(
      (a, b) =>
        Number(!!priority?.has(b.id)) - Number(!!priority?.has(a.id)) ||
        b.seats - a.seats ||
        a.id.localeCompare(b.id, 'en'),
    );
  const crowded = allocations
    .filter(({ visitors, viewingCapacity }) => visitors > viewingCapacity)
    .sort(
      (a, b) =>
        b.visitors - b.viewingCapacity - (a.visitors - a.viewingCapacity) ||
        a.id.localeCompare(b.id, 'en'),
    );
  let redirectedVisitors = 0;
  for (const { id, visitors, viewingCapacity } of crowded) {
    let quota = Math.min(visitors - viewingCapacity, Math.floor((visitors * cap) / 100));
    for (const receiver of spare) {
      if (!quota) break;
      const moved = Math.min(quota, receiver.seats);
      if (routes && moved) {
        const route = routes.get(id) ?? { visitors, transfers: [] as string[] };
        for (let i = 0; i < moved; i++) route.transfers.push(receiver.id);
        routes.set(id, route);
      }
      counts.set(receiver.id, (counts.get(receiver.id) ?? 0) + moved);
      counts.set(id, (counts.get(id) ?? 0) - moved);
      receiver.seats -= moved;
      quota -= moved;
      redirectedVisitors += moved;
    }
  }
  return { counts, redirectedVisitors };
}

export function admissionDiagnosis(
  snapshot: AdmissionSnapshot,
  platform: Building | undefined,
  at: number,
  occupancy = 0,
  tourId?: string,
  routes?: GuidedRoutes,
): NonNullable<ParkOperationsResponse['admission']> {
  const seatBonus = (id: string) => (snapshot.routeLeader && snapshot.extraSeats.has(id) ? 2 : 0);
  const viewingPenalty = (id: string) => {
    const environment = snapshot.enrichment.get(id);
    const obstruction = environment?.totalSpots
      ? Math.round(20 * (1 - environment.visibleSpots / environment.totalSpots))
      : 0;
    const rest =
      snapshot.iceCream?.connected && snapshot.stallRoute?.exhibitIds.includes(id)
        ? iceCreamComfort(snapshot.iceCream)
        : 0;
    return (
      (snapshot.shuttle.penaltyByExhibit.get(id) ?? 0) +
      obstruction -
      rest +
      (snapshot.carePenalty.get(id) ?? 0)
    );
  };
  const factors = [
    ['demand', snapshot.demand],
    ['entrance', snapshot.gateCapacity],
    ['exhibit', snapshot.exhibitCapacity],
    ['harbor', snapshot.harbor.visitorsPerMinute],
  ] as const;
  const bottlenecks = snapshot.admittingVisitors
    ? factors
        .filter(([, rate]) => Math.abs(rate - snapshot.visitorsPerMinute) < 1e-9)
        .map(([id]) => id)
    : [];
  const assigned = snapshot.platforms.length
    ? platformAssignments(snapshot)
    : new Map<string, string>();
  const bestDeck = new Map<string, number>();
  for (const deck of snapshot.platforms) {
    const exhibitId = assigned.get(deck.id);
    if (!exhibitId) continue;
    const level = completedOperatingLevel(deck, at);
    bestDeck.set(exhibitId, Math.max(bestDeck.get(exhibitId) ?? 0, level));
  }
  const redirect = tourId && snapshot.exhibits.has(tourId);
  const visitorShare = (interest: number, id: string) => {
    const normal = snapshot.exhibitInterest
      ? interest / snapshot.exhibitInterest
      : 1 / snapshot.exhibits.size;
    return redirect ? normal * 0.9 + (id === tourId ? 0.1 : 0) : normal;
  };
  const countsAt = (attendance: number) => {
    const shares = [...snapshot.exhibits.values()].map(({ id, interest }) => {
      const estimated = attendance * visitorShare(interest, id);
      const visitors = Math.floor(estimated);
      return { id, visitors, remainder: estimated - visitors };
    });
    // Distribute fractional people without changing the number already inside the park.
    const remainder = attendance - shares.reduce((sum, { visitors }) => sum + visitors, 0);
    shares.sort((a, b) => b.remainder - a.remainder || a.id.localeCompare(b.id, 'en'));
    return new Map(shares.map(({ id, visitors }, i) => [id, visitors + Number(i < remainder)]));
  };
  const visitorCounts = countsAt(occupancy);
  const allocations = [...snapshot.exhibits.values()].map(({ id, dinosaurIds, interest }) => {
    const estimated = occupancy * visitorShare(interest, id);
    const visitors = visitorCounts.get(id) ?? 0;
    const deckLevel = bestDeck.get(id) ?? 0;
    const viewing = snapshot.viewingWalks.get(id);
    const local = snapshot.localViewing.get(id);
    const extraCapacity = localViewingCapacity(local);
    const carePenaltyPercent = snapshot.carePenalty.get(id);
    const careSavingsPerHour = Math.round((snapshot.careSavings.get(id) ?? 0) * 10) / 10;
    return {
      id,
      dinosaurIds,
      ...(carePenaltyPercent && { carePenaltyPercent }),
      ...(careSavingsPerHour && { careSavingsPerHour }),
      visitorPath: snapshot.visitorPaths.get(id),
      viewingPath: viewing?.tiles,
      viewingCornerIndex: viewing?.cornerIndex,
      viewingTiles: snapshot.viewingRoutes.has(id) ? snapshot.access.get(id) : undefined,
      viewingRoutes: snapshot.viewingRoutes.get(id),
      visitors,
      ...(local && { localViewing: local }),
      ...(seatBonus(id) && { guideSeats: seatBonus(id) }),
      viewingCapacity: exhibitViewingCapacity(deckLevel, extraCapacity, seatBonus(id)),
      ...viewingExperience(estimated, deckLevel, viewingPenalty(id), extraCapacity, seatBonus(id)),
    };
  });
  const exhibits = allocations;
  if (snapshot.galleries?.length) shareGallery(snapshot.galleries, exhibits, snapshot.access);
  const redirected =
    snapshot.routeLeader && exhibits.length > 1
      ? redirectExhibitVisitors(exhibits, snapshot.priority, !!redirect, routes)
      : undefined;
  if (redirected?.redirectedVisitors) {
    for (const exhibit of exhibits) {
      const visitors = redirected.counts.get(exhibit.id) ?? exhibit.visitors;
      exhibit.visitors = visitors;
      Object.assign(
        exhibit,
        viewingExperience(
          visitors,
          bestDeck.get(exhibit.id) ?? 0,
          viewingPenalty(exhibit.id),
          localViewingCapacity(snapshot.localViewing.get(exhibit.id)),
          seatBonus(exhibit.id),
        ),
      );
    }
  }
  let platformImpact: NonNullable<ParkOperationsResponse['admission']>['platformImpact'] = null;
  if (platform && (platform.status === 'ACTIVE' || platform.status === 'UPGRADING')) {
    const fromLevel = completedOperatingLevel(platform, at);
    const toLevel = platform.status === 'UPGRADING' ? platform.level : fromLevel + 1;
    const upgrade = toLevel > fromLevel ? getViewingPlatformUpgrade(toLevel) : undefined;
    if (upgrade) {
      const exhibitId = assigned.get(platform.id) ?? null;
      const exhibit = exhibitId ? snapshot.exhibits.get(exhibitId) : undefined;
      const typicalVisitors = exhibit
        ? (Math.min(snapshot.demand, snapshot.capacity) *
            snapshot.visitSeconds *
            visitorShare(exhibit.interest, exhibit.id)) /
          60
        : 0;
      const effectiveLevel = exhibit ? (bestDeck.get(exhibit.id) ?? 0) : 0;
      const travelPenalty = exhibit ? viewingPenalty(exhibit.id) : 0;
      const extraCapacity = exhibit
        ? localViewingCapacity(snapshot.localViewing.get(exhibit.id))
        : 0;
      const improvedLevel = Math.max(effectiveLevel, upgrade.targetLevel);
      const visitorsAtLevel = (nextDeckLevel: number) => {
        if (!snapshot.routeLeader || !exhibit) return typicalVisitors;
        const expected = Math.round(
          (Math.min(snapshot.demand, snapshot.capacity) * snapshot.visitSeconds) / 60,
        );
        const counts = countsAt(expected);
        const redirected = redirectExhibitVisitors(
          exhibits.map(({ id, viewingCapacity }) => ({
            id,
            visitors: counts.get(id) ?? 0,
            viewingCapacity:
              id === exhibit.id
                ? exhibitViewingCapacity(nextDeckLevel, extraCapacity, seatBonus(exhibit.id))
                : viewingCapacity,
          })),
          snapshot.priority,
          !!redirect,
        );
        return redirected.counts.get(exhibit.id) ?? typicalVisitors;
      };
      platformImpact = {
        buildingId: platform.id,
        fromLevel,
        toLevel: upgrade.targetLevel,
        exhibitId,
        before: exhibit
          ? viewingExperience(
              visitorsAtLevel(effectiveLevel),
              effectiveLevel,
              travelPenalty,
              extraCapacity,
              seatBonus(exhibit.id),
            )
          : null,
        after: exhibit
          ? viewingExperience(
              visitorsAtLevel(improvedLevel),
              improvedLevel,
              travelPenalty,
              extraCapacity,
              seatBonus(exhibit.id),
            )
          : null,
      };
    }
  }
  return {
    gatePerMinute: snapshot.gateCapacity,
    exhibitPerMinute: snapshot.exhibitCapacity,
    harborPerMinute: snapshot.harbor.visitorsPerMinute,
    exhibitCount: snapshot.exhibits.size,
    ...(redirected?.redirectedVisitors
      ? { redirectedVisitors: redirected.redirectedVisitors }
      : {}),
    bottlenecks,
    entranceResearchCompleted: snapshot.entranceResearchCompleted,
    exhibitedDinosaurIds: snapshot.exhibitedDinosaurIds,
    exhibits,
    platformImpact,
  };
}
