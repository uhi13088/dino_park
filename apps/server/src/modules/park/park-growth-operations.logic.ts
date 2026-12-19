import { PARK_ADMISSION } from '@dino-park/shared';
import {
  admissionDiagnosis,
  buildingExtraTiles,
  type AdmissionWorld,
  type admissionSnapshot,
} from './park-admission.logic';

type Snapshot = ReturnType<typeof admissionSnapshot>;

// Keep the same admissions pace when research shortens visits. Never scale the guests themselves.
export function operationsVisitorTarget(baseVisitors: number, visitSeconds: number) {
  return Math.ceil((baseVisitors * visitSeconds) / PARK_ADMISSION.visitSeconds);
}

export const connectedExhibitsGrowthFlag = (amount: number) =>
  `park-growth-safe-connected-exhibits-${amount}-v1`;
export const viewingGrowthFlagPrefix = 'park-growth-viewing-improved:';
export const viewingImprovementGrowthFlag = (habitatId: string) =>
  `${viewingGrowthFlagPrefix}${habitatId}`;
export const EXPANDED_HABITAT_OBSERVATION_FLAG = 'park-growth-expanded-habitat-observation-v1';
export const growthExpandedExhibitPrefix = 'park-growth-paid-expansion:';
export const growthExpandedExhibitFlag = (id: string) => `${growthExpandedExhibitPrefix}${id}`;
export const growthPaidSpeciesPrefix = 'park-growth-paid-species:';
export const growthPaidSpeciesFlag = (id: string) => `${growthPaidSpeciesPrefix}${id}`;

export function exhibitUsesExpandedHabitat(
  world: Pick<AdmissionWorld, 'buildings' | 'dinosaurs'>,
  snapshot: Snapshot,
  exhibitId: string,
) {
  const building = world.buildings.find(({ id }) => id === exhibitId);
  const exhibit = snapshot.exhibits.get(exhibitId);
  if (!building || !exhibit) return false;
  const addedTiles = buildingExtraTiles(building);
  return (
    addedTiles.length > 0 &&
    world.dinosaurs.some(
      ({ id, positionX, positionY }) =>
        exhibit.dinosaurIds.includes(id) &&
        addedTiles.some(
          ({ x, y }) =>
            building.positionX + x === positionX && building.positionY + y === positionY,
        ),
    )
  );
}

export function viewingCrowdingByExhibit(snapshot: Snapshot, at: number, occupancy: number) {
  if (!snapshot.admittingVisitors || snapshot.isRecovery || occupancy <= 0)
    return new Map<string, number>();
  return new Map(
    admissionDiagnosis(snapshot, undefined, at, occupancy).exhibits.map(
      (exhibit) => [exhibit.id, exhibit.crowdingPercent] as const,
    ),
  );
}

export function activeViewingCrowdingImprovements(
  snapshot: Snapshot,
  at: number,
  occupancy: number,
) {
  if (!snapshot.localViewing.size) return [];
  const current = viewingCrowdingByExhibit(snapshot, at, occupancy);
  if (!current.size) return [];
  return [...snapshot.localViewing.keys()].filter((habitatId) => {
    const active = current.get(habitatId);
    if (active === undefined) return false;
    const localViewing = new Map(snapshot.localViewing);
    localViewing.delete(habitatId);
    const before = viewingCrowdingByExhibit({ ...snapshot, localViewing }, at, occupancy);
    return (before.get(habitatId) ?? 0) > active;
  });
}

/** Compare the same guests across the same open exhibits; moving a queue elsewhere earns nothing. */
export function redistributedCrowdingImprovements(
  before: Snapshot,
  after: Snapshot,
  at: number,
  occupancy: number,
) {
  if (
    !occupancy ||
    !before.admittingVisitors ||
    !after.admittingVisitors ||
    before.isRecovery ||
    after.isRecovery ||
    before.exhibits.size < 2 ||
    before.exhibits.size !== after.exhibits.size ||
    after.occupancyCapacity < before.occupancyCapacity ||
    after.exhibitedDinosaurIds.length < before.exhibitedDinosaurIds.length ||
    [...before.exhibits.keys()].some((id) => !after.exhibits.has(id))
  )
    return [];
  const overflow = (snapshot: Snapshot) => {
    const result = new Map<string, number>();
    for (const { id, visitors, viewingCapacity } of admissionDiagnosis(
      snapshot,
      undefined,
      at,
      occupancy,
    ).exhibits) {
      if (visitors === undefined || viewingCapacity === undefined) return undefined;
      result.set(id, Math.max(0, visitors - viewingCapacity));
    }
    return result;
  };
  const previous = overflow(before);
  const current = overflow(after);
  if (!previous || !current) return [];
  let reduction = 0;
  const improved: string[] = [];
  for (const [id, people] of previous) {
    const difference = people - current.get(id)!;
    reduction += difference;
    if (difference > 0) improved.push(id);
  }
  return reduction > 0 ? improved : [];
}
