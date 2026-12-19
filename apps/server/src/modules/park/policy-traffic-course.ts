import { createHash } from 'node:crypto';
import { getSynthesisRecipe, readExperimentalHybridIdentity } from '@dino-park/game-data';
import { PARK_DINOSAUR_RIDES, PARK_SHUTTLE, walkingTime } from '@dino-park/shared';
import {
  type AdmissionWorld,
  type Tile,
  type admissionSnapshot,
  type admissionDiagnosis,
  exhibitArrivalSeconds,
  parkSecurity,
} from './park-admission.logic';
import { canSeeResident, tileId, worldEnrichment } from './park-habitat-enrichment.logic';
import { parkPathDistance } from './park-shuttle.logic';
import { journey } from './design-journey';
import { policyPlan } from './policy-types';

type Snapshot = ReturnType<typeof admissionSnapshot>;
export type DisplayRow = ReturnType<typeof admissionDiagnosis>['exhibits'][number];
export const viewingMs = 3000;
export const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 20);

// The route graph already excludes water, clipped walls, occupied land,
// illegal diagonal corners and roads owned by the other site.
export function walkingGraph(snap: Snapshot) {
  const graph = new Map<string, Map<string, number>>();
  for (const { from, to } of snap.pathEdges) {
    const a = tileId(from),
      b = tileId(to);
    const length = Math.hypot(from.x - to.x, from.y - to.y);
    if (!graph.has(a)) graph.set(a, new Map());
    if (!graph.has(b)) graph.set(b, new Map());
    graph.get(a)!.set(b, length);
    graph.get(b)!.set(a, length);
  }
  const cache = new Map<string, Map<string, number>>();
  return (from: string, to: string) => {
    let distances = cache.get(from);
    if (!distances) {
      distances = new Map([[from, 0]]);
      const queue = [from];
      for (let i = 0; i < queue.length; i++) {
        const point = queue[i],
          d = distances.get(point)!;
        for (const [next, cost] of graph.get(point) ?? []) {
          const through = d + cost;
          if (through >= (distances.get(next) ?? Infinity)) continue;
          distances.set(next, through);
          queue.push(next);
        }
      }
      cache.set(from, distances);
    }
    return walkingTime(Math.round(distances.get(to) ?? Infinity)) * 1000;
  };
}

// Same estimate in the ride drawer and the leader's design report. Actual
// admission also requires a free viewing seat, a healthy mount and a time slot.
export function rideWalkingEstimate(
  snap: Snapshot,
  rows: DisplayRow[],
  graph: ReturnType<typeof walkingGraph>,
  buildingId: string,
  manual?: readonly string[],
) {
  const path = snap.visitorPaths.get(buildingId);
  if (!path?.length || manual?.includes(buildingId)) return;
  const booth = tileId(path.at(-1)!);
  const back = graph(booth, tileId(path[0]));
  const seconds = rows.flatMap(({ id, viewingCapacity }) => {
    const front = snap.visitorPaths.get(id)?.at(-1);
    if (!front || !viewingCapacity || manual?.includes(id)) return [];
    const trip =
      exhibitArrivalSeconds(snap, id) +
      15 +
      (graph(tileId(front), booth) + back) / 1000 +
      PARK_DINOSAUR_RIDES.rideSeconds;
    return Number.isFinite(trip) ? [Math.ceil(trip)] : [];
  });
  return {
    shortest: seconds.length ? Math.min(...seconds) : null,
    visit: snap.visitSeconds,
    feasible: seconds.filter((t) => t <= snap.visitSeconds).length,
    total: seconds.length,
  };
}

export function exhibitCourses(
  world: AdmissionWorld,
  snap: Snapshot,
  rows: DisplayRow[],
  safe: Set<string>,
  at: number,
) {
  const secured = !!parkSecurity(world.buildings, at);
  const booked = world.leaderId === 'yujin' ? journey(world.shuttleService, at) : undefined;
  const policy = policyPlan(world.growthJournal);
  const b = new Map(world.buildings.map((home) => [home.id, home]));
  const animals = new Map(world.dinosaurs.map((animal) => [animal.id, animal]));
  const list = rows
    .flatMap((row) => {
      const { id } = row;
      const home = b.get(id);
      const path = snap.visitorPaths.get(id),
        arrival = path?.at(-1);
      if (!safe.has(id) || !home || !path || !arrival) return [];
      const residents = row.dinosaurIds.flatMap((i) => animals.get(i) ?? []);
      const species = [...new Set(residents.map((d) => d.speciesId))];
      const obstructions = new Set(
        worldEnrichment(home)
          .filter((p) => p.kind !== 'pond')
          .map(tileId),
      );
      const parents = new Set(
        residents
          .filter((d) => canSeeResident(arrival, { x: d.positionX, y: d.positionY }, obstructions))
          .flatMap(
            (d) =>
              readExperimentalHybridIdentity(d.hybridSpecies)?.parentSpeciesIds ??
              getSynthesisRecipe(d.speciesId)?.parentSpeciesIds ??
              [],
          ),
      );
      const visible = (p: Tile) => [
        ...new Set(
          residents
            .filter((d) => canSeeResident(p, { x: d.positionX, y: d.positionY }, obstructions))
            .map((d) => d.speciesId),
        ),
      ];
      const faces = snap.viewingFrontages.get(id) ?? [];
      const point = tileId(arrival);
      const face = faces.find((f) => tileId(f.tile) === point)?.face;
      const stops = faces.map((f) => ({
        key: tileId(f.tile),
        face: f.face,
        seen: visible(f.tile),
      }));
      const seats = row.viewingCapacity ?? 0;
      const route = snap.shuttle.state.destinations.find((d) => d.exhibitId === id)?.route;
      const estimate = route?.status === 'running' ? route.estimate : null;
      const shuttle = estimate && {
        run: estimate.ridingSeconds * 1000,
        interval: estimate.departureIntervalSeconds * 1000,
        busPreferred: estimate.ridersPerMinute > 0,
      };
      const interest = snap.exhibits.get(id)!.interest;
      const walk = exhibitArrivalSeconds(snap, id) * 1000;
      const extra =
        !policy.paused &&
        !policy.manual?.includes(id) &&
        snap.shuttle.state.unlocked &&
        !snap.isRecovery
          ? booked?.trips.find(
              (t) => t.id === id && t.depart >= at && t.distance === parkPathDistance(path),
            )
          : undefined;
      const seen = visible(arrival);
      const multi = new Set(faces.map((f) => f.face)).size > 1;
      // Adding another viewing side does not invalidate a paid walk to the original one.
      const version = hash([path.map(tileId), row.dinosaurIds, seen, walk, shuttle]);
      return [
        {
          id,
          version,
          interest,
          walk,
          seen,
          point,
          stops,
          face,
          shuttle,
          ...(extra && { extra }),
          parents,
          species,
          seats,
          multi,
          carnivore: secured && home.typeId === 'habitat-carnivore',
        },
      ];
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  const sum = list.reduce((n, x) => n + x.interest, 0);
  return list.map((x) => ({ ...x, weight: sum ? x.interest / sum : 1 / list.length }));
}
export type Course = ReturnType<typeof exhibitCourses>[number];

export function findFamily(first: Course, other: Course) {
  return (
    first.seen.some((s) => other.parents.has(s)) || other.seen.some((s) => first.parents.has(s))
  );
}

export function step(
  course: Course,
  now: number,
  until: number,
  active: number[],
  reserved: (at: number) => number,
) {
  const route = course.shuttle;
  const walk = now + course.walk;
  const extra = course.extra;
  const regular = route ? Math.ceil(now / route.interval) * route.interval : Infinity;
  if (extra && extra.depart >= now) {
    const at = extra.depart + extra.distance * PARK_SHUTTLE.secondsPerBusTile * 1000;
    if (
      at < walk &&
      at < until &&
      reserved(extra.depart) < PARK_SHUTTLE.seats &&
      !(active.includes(6) && walk - at <= 10000 && until - walk >= 30000) &&
      (!route || at < regular + route.run || reserved(regular) >= PARK_SHUTTLE.seats)
    )
      return { at, bus: extra.depart };
  }
  if (route && (route.busPreferred || active.includes(6) || active.includes(25))) {
    const departure = Math.ceil(now / route.interval) * route.interval;
    const arrives = departure + route.run;
    if (
      arrives < walk &&
      reserved(departure) < PARK_SHUTTLE.seats &&
      !(active.includes(6) && walk - arrives <= 10000 && until - walk >= 30000)
    )
      return { at: arrives, bus: departure };
  }
  return { at: walk };
}

export function resortWalk(snap: Snapshot) {
  const path = snap.resortPath;
  return path?.length ? walkingTime(parkPathDistance(path)) * 1000 : undefined;
}
