import type { TrafficLedger } from './policy-traffic-ledger';
import { admissionDiagnosis } from './park-admission.logic';
import { safeConnectedExhibitIds } from '../story/story-scene-gates';
import {
  admissionSnapshot,
  exhibitArrivalSeconds,
  type AdmissionWorld,
} from './park-admission.logic';
import type { BranchState } from './park-branch-state';

/** A readiness check must also work before buying a vehicle or opening the branch. */
export function branchExhibits(
  park: AdmissionWorld,
  branch: Pick<BranchState, 'parcelIds' | 'gate'>,
  at: number,
  ledger?: TrafficLedger,
) {
  let snapshot = admissionSnapshot(park, at, undefined, branch);
  const safe = safeConnectedExhibitIds(park, snapshot, at);
  const exhibitIds = [...safe].sort();
  const speciesByExhibit: Record<string, string[]> = {};
  const walkSeconds: Record<string, number> = {};
  if (!safe.size)
    return { exhibitIds, capacity: 0, demandPerMinute: 0, speciesByExhibit, walkSeconds };

  // On a stale or damaged layout, an unsafe exhibit must not inflate the demand
  // or occupancy available to the remaining safe exhibits.
  if (safe.size !== snapshot.exhibits.size) {
    const visible = new Set(exhibitIds.flatMap((id) => snapshot.exhibits.get(id)!.dinosaurIds));
    snapshot = admissionSnapshot(
      { ...park, dinosaurs: park.dinosaurs.filter((d) => visible.has(d.id)) },
      at,
      undefined,
      branch,
    );
  }
  if (ledger)
    ledger.configure(
      park,
      snapshot,
      admissionDiagnosis(snapshot, undefined, at).exhibits,
      safe,
      at,
    );
  const species = new Map(park.dinosaurs.map((d) => [d.id, d.speciesId]));
  for (const id of exhibitIds) {
    const residents = snapshot.exhibits.get(id)!.dinosaurIds;
    speciesByExhibit[id] = [...new Set(residents.map((d) => species.get(d)!))].sort();
    walkSeconds[id] = exhibitArrivalSeconds(snapshot, id);
  }
  return {
    exhibitIds,
    capacity: snapshot.occupancyCapacity,
    demandPerMinute: snapshot.demand,
    speciesByExhibit,
    walkSeconds,
  };
}
