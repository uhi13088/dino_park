import { createHash } from 'node:crypto';
import {
  experimentalHybridEnvironment,
  getDinosaurById,
  habitatMatchesSpecies,
} from '@dino-park/game-data';
import type { DinosaurWelfareOccupant } from '@dino-park/shared';
import type { Building, Prisma } from '@prisma/client';
import { habitatAt, habitatPlacementWelfare } from '../dinosaur/dinosaur-welfare-placement.logic';
import { policyPlan } from './policy-types';
import { guestPlans } from './design-guest-runtime';
import type { Traffic } from './policy-traffic-ledger';
import {
  activeAt,
  admissionAtTile,
  clippedHabitatTiles,
  contains,
  footprint,
  type AdmissionDinosaur,
  type AdmissionWorld,
  type Tile,
} from './park-admission.logic';
import { habitatFenceCuts } from './park-fence-state';
import { canSeeResident, tileId, worldEnrichment } from './park-habitat-enrichment.logic';

export const mealEvidence = 'policy:feed-and-view';
export const mealRecord = 'policy:feeding:';
export function warning(o: DinosaurWelfareOccupant, environment = 0) {
  return (
    Math.max(o.targetStress, environment) >=
    (o.sensitivity === 'sensitive' ? 10 : o.sensitivity === 'adaptive' ? 20 : 15)
  );
}
export const position = (d: AdmissionDinosaur) => ({ x: d.positionX, y: d.positionY });
export function residentsOf(world: AdmissionWorld, home: Building, at: number) {
  return world.dinosaurs.filter(
    (d) => !d.isRelief && d.isInPark && d.createdAt.getTime() <= at && contains(home, position(d)),
  );
}

const around = ({ x, y }: Tile) => [
  { x: x - 1, y },
  { x: x + 1, y },
  { x, y: y - 1 },
  { x, y: y + 1 },
];
const distance = (a: Tile, b: Tile) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
type Bowl = Tile & { walk: number; visible: number; clearance: number; near: number };

// Feeding points are portable bowls on accessible perimeter tiles, not new buildings.
// The animal's permanent placement does not change. Occupied cells cannot be crossed.
export function mealSites(
  world: AdmissionWorld,
  home: Building,
  animal: AdmissionDinosaur,
  at: number,
  stops: Tile[],
  start: Tile = position(animal),
) {
  const props = worldEnrichment(home);
  const blocked = new Set([...props.map(tileId), ...clippedHabitatTiles(home, world.fenceLayout)]);
  const opaque = new Set(props.filter((p) => p.kind !== 'pond').map(tileId));
  const resting = residentsOf(world, home, at)
    .filter((d) => d.id !== animal.id)
    .map(position);
  resting.forEach((p) => blocked.add(tileId(p)));
  const tiles = new Set(footprint(home).map(tileId));
  if (!tiles.has(tileId(start)) || blocked.has(tileId(start))) return [];
  const visited = new Set([tileId(start)]);
  const queue = [{ ...start, walk: 0 }];
  const choices: Bowl[] = [];
  for (let index = 0; index < queue.length; index++) {
    const p = queue[index];
    const neighbors = around(p);
    if (neighbors.some((n) => !tiles.has(tileId(n)))) {
      const visible = stops.filter((s) => canSeeResident(s, p, opaque)).length;
      const clearance = stops.length ? Math.min(...stops.map((s) => distance(s, p))) : 0;
      choices.push({
        ...p,
        visible,
        clearance,
        near: resting.filter((s) => distance(s, p) === 1).length,
      });
    }
    for (const n of neighbors) {
      const key = tileId(n);
      if (!tiles.has(key) || blocked.has(key) || visited.has(key)) continue;
      visited.add(key);
      queue.push({ ...n, walk: p.walk + 1 });
    }
  }
  return choices;
}
export function pickMeal(sites: Bowl[], publicView: boolean, separate = false) {
  if (sites.length < 2) return;
  return [...sites].sort(
    (a, b) =>
      (publicView ? b.visible - a.visible : 0) ||
      (separate ? a.near - b.near : 0) ||
      (publicView ? 0 : b.clearance - a.clearance) ||
      a.walk - b.walk ||
      a.y - b.y ||
      a.x - b.x,
  )[0];
}

// One receipt per actual feed, including feeds with no choice of bowl. Old saves
// only have the last bowl; don't reconstruct a history from an estimate.
type MealSample = {
  at: number;
  animal: string;
  choice: 'none' | 'unknown' | 'protected' | 'public' | 'quiet';
  observable: boolean;
};
type MealHistory = {
  home: string;
  layout: string;
  samples: MealSample[];
  residents?: string[];
  quietUntil?: number;
};
const week = 7 * 24 * 3600000;

export function mealLayout(
  world: AdmissionWorld,
  home: Building,
  residents: AdmissionDinosaur[],
  stops: Tile[],
) {
  // Layout, not hunger, keeper shifts, traffic, or DB result order, defines a comparable exhibit.
  const shape = [
    home.typeId,
    home.level,
    footprint(home).map(tileId).sort(),
    [...clippedHabitatTiles(home, world.fenceLayout)].sort(),
    worldEnrichment(home)
      .map((p) => [p.kind, tileId(p)])
      .sort(),
    residents.map((d) => [d.id, d.speciesId, tileId(position(d))]).sort(),
    stops.map(tileId).sort(),
  ];
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex').slice(0, 24);
}

export function reviewMeals(history: MealHistory, now: number) {
  let total = 0,
    comparable = 0,
    protectedCount = 0,
    unknown = 0,
    observable = 0;
  let advisory = false,
    clear = 0;
  for (const sample of history.samples) {
    if (sample.at <= now - week || sample.at > now) continue;
    total++;
    if (sample.observable) observable++;
    if (sample.choice === 'none' || sample.choice === 'quiet') continue;
    comparable++;
    if (sample.choice === 'unknown') {
      unknown++;
      clear = 0;
      continue;
    }
    if (sample.choice === 'protected') {
      protectedCount++;
      clear = 0;
    } else clear++;
    // Keep one ongoing recommendation rather than dispatching one per animal.
    if (clear >= 3) advisory = false;
    else if (comparable >= 3 && protectedCount * 2 >= comparable) advisory = true;
  }
  return { total, comparable, protectedCount, unknown, observable, advisory };
}

export type MealRecord = {
  at: number;
  animal: string;
  id: number;
  candidates: number;
  visible?: number;
  walk?: number;
  sheltered: boolean;
  bowl?: Tile;
  witnesses: number | null;
  nearby?: number;
  clearance?: number;
  history?: MealHistory[];
  home?: string;
  via?: string[];
  adapting?: boolean;
};
export async function recordPolicyFeeding(
  tx: Prisma.TransactionClient,
  world: AdmissionWorld & { userId: string },
  animal: AdmissionDinosaur,
  now: Date,
) {
  if (!animal.isInPark || animal.isRelief || !world.dinosaurs?.length) return;
  const home = habitatAt(world.buildings, position(animal));
  const at = now.getTime();
  if (!home || !activeAt(home, at)) return;
  const occupants = residentsOf(world, home, at);
  const types = new Set(
    occupants.flatMap((d) => {
      const species = getDinosaurById(d.speciesId);
      return species &&
        experimentalHybridEnvironment(species) &&
        habitatMatchesSpecies(species, home)
        ? [species.id]
        : [];
    }),
  );
  const { userId } = world;
  if (types.size >= 2) {
    const key = { userId, flagId: mealEvidence };
    await tx.storyFlag.createMany({
      skipDuplicates: true,
      data: [{ ...key, value: { at, home: home.id, species: [...types] } }],
    });
  }
  const plan = policyPlan(world.growthJournal);
  if (plan.manual?.includes(home.id)) return;
  const id = plan.active.find((n) => n === 2 || n === 37);
  if (!id) return;
  const snap = admissionAtTile(world, at, position(animal));
  const stops = snap.access.get(home.id) ?? [];
  const sites = mealSites(world, home, animal, at, stops);
  const w = habitatPlacementWelfare(
    home,
    occupants,
    animal,
    at,
    habitatFenceCuts(world.fenceLayout, home.id),
  );
  const program =
    world.leaderId === 'alex'
      ? guestPlans(world, at).find((p) => p.primary === home.id)
      : undefined;
  const key = { userId, flagId: mealRecord + id };
  const previous =
    id === 37
      ? await tx.storyFlag.findUnique({
          where: { userId_flagId: key },
          select: { value: true },
        })
      : null;
  const old = previous?.value as unknown as MealRecord | undefined;
  const prior = old?.history?.find((h) => h.home === home.id);
  const newArrival =
    program &&
    program.level >= 45 &&
    occupants.some((d) => !(prior?.residents ?? program.herd).includes(d.id));
  const quietUntil = newArrival ? at + 86400000 : (prior?.quietUntil ?? 0);
  const adapting =
    !!program &&
    program.level >= 45 &&
    (quietUntil > at || occupants.some((d) => d.createdAt.getTime() > at - 86400000));
  const protection =
    !w ||
    w.status === 'blocked' ||
    w.occupants.some((o) => warning(o, snap.enrichment.get(home.id)?.stress));
  const sheltered = protection || adapting || (program?.mode === 'quiet' && program.level >= 30);
  const publicView = id === 37 && !sheltered;
  let bowl = pickMeal(sites, publicView, world.leaderId === 'alex');
  let via: string[] = [];
  if (bowl && program && program.level >= 30 && !protection && !adapting) {
    const chosen = sites.find((b) => tileId(b) === program.bowl);
    if (chosen && (publicView ? chosen.visible > 0 : chosen.clearance >= bowl.clearance))
      bowl = chosen;
    if (program.level >= 35 && program.via?.length) {
      let from = position(animal),
        walk = 0;
      const passage = [...program.via.slice(0, 3).filter((t) => t !== tileId(bowl!)), tileId(bowl)];
      for (const step of passage) {
        const next = mealSites(world, home, animal, at, stops, from).find(
          (b) => tileId(b) === step,
        );
        if (!next) {
          via = [];
          break;
        }
        walk += next.walk;
        via.push(step);
        from = next;
      }
      if (via.length) {
        bowl = { ...bowl, walk };
        via.pop();
      }
    }
  }
  if (!bowl && id !== 37) return;
  const guests = (world.harborService as { traffic?: Traffic } | null)?.traffic?.current;
  const opaque = new Set(
    worldEnrichment(home)
      .filter((p) => p.kind !== 'pond')
      .map(tileId),
  );
  const visible = new Set(stops.filter((s) => bowl && canSeeResident(s, bowl, opaque)).map(tileId));
  const visits = guests?.filter(
    (g) =>
      g.id === home.id &&
      g.arrived &&
      !g.interrupted &&
      g.at <= at &&
      at < g.leave &&
      visible.has(g.point) &&
      g.seen?.includes(animal.speciesId),
  );
  const report: MealRecord = {
    at,
    animal: animal.id,
    home: home.id,
    ...(via.length && { via }),
    ...(adapting && { adapting }),
    id,
    candidates: sites.length,
    sheltered,
    ...(bowl && {
      visible: bowl.visible,
      walk: bowl.walk,
      bowl: { x: bowl.x, y: bowl.y },
      nearby: bowl.near,
      clearance: bowl.clearance,
    }),
    witnesses: bowl && visits && !snap.isBranch ? new Set(visits.map((v) => v.ticket)).size : null,
  };
  if (id === 37) {
    const history = (old?.history ?? [])
      .map((h) => ({ ...h, samples: h.samples.filter((s) => s.at > at - week) }))
      .filter((h) => h.samples.length);
    const layout = mealLayout(world, home, occupants, stops);
    const exhibit = history.find((h) => h.home === home.id && h.layout === layout) ?? {
      home: home.id,
      layout,
      samples: [],
    };
    // Different animals fed on a single keeper round share the timestamp.
    if (exhibit.samples.some((s) => s.at === at && s.animal === animal.id)) return;
    if (program && program.level >= 45) {
      exhibit.residents = occupants.map((d) => d.id);
      exhibit.quietUntil = quietUntil;
    }
    exhibit.samples.push({
      at,
      animal: animal.id,
      choice: !bowl
        ? 'none'
        : !w
          ? 'unknown'
          : protection || adapting
            ? 'protected'
            : sheltered
              ? 'quiet'
              : 'public',
      observable: report.witnesses !== null,
    });
    exhibit.samples.sort((a, b) => a.at - b.at);
    report.history = [exhibit, ...history.filter((h) => h.home !== home.id)];
  }
  await tx.storyFlag.upsert({
    where: { userId_flagId: key },
    update: { value: report },
    create: { ...key, value: report },
  });
}
