import {
  currentDinosaurState,
  type AdmissionDinosaur,
  type AdmissionWorld,
} from './park-admission.logic';
import type { HabitatEnrichmentState } from './park-habitat-enrichment.logic';
import { keeperCount, keeperCoverage } from './park-keeper-staff';

export type KeeperVisit = {
  ids: string[];
  uncovered: string[];
  /** Do not count returning to the same meadow as another scheduled patrol. */
  returning: boolean;
};

// Choose the actual recipients before consuming inventory. The policy forecast
// uses this exact ordering as well, including when there is only one meal left.
export function keeperMeals<T extends AdmissionDinosaur>(
  residents: readonly T[],
  keeper: NonNullable<HabitatEnrichmentState['keeper']>,
  at: number,
  park: AdmissionWorld,
  assigned?: KeeperVisit,
) {
  // A park-wide route may return to one meadow several times. Recompute
  // care only for the animals due on this leg, not every resident each time.
  const targets = assigned && new Set(assigned.ids);
  const hungry = residents.flatMap((dino) => {
    if (
      (targets && !targets.has(dino.id)) ||
      dino.isRelief ||
      !dino.isInPark ||
      dino.createdAt.getTime() > at ||
      dino.lastFedAt.getTime() >= at
    )
      return [];
    const care = currentDinosaurState(dino, at, park);
    return care.hunger > 0 ? [{ ...dino, ...care }] : [];
  });
  if (assigned) {
    const indexed = new Map(hungry.map((d) => [d.id, d]));
    return {
      selected: assigned.ids.flatMap((id) => indexed.get(id) ?? []),
      uncovered: assigned.uncovered,
    };
  }
  const limited = keeper.employed && (keeper.prepaidUntil ?? 0) <= at;
  const selected = limited
    ? keeperCoverage(hungry, keeperCount(keeper))
    : hungry.sort((a, b) => a.id.localeCompare(b.id));
  const picked = new Set(selected.map((d) => d.id));
  return { selected, uncovered: hungry.filter((d) => !picked.has(d.id)).map((d) => d.id) };
}
