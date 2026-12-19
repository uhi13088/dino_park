import {
  DANGER_HAPPINESS_THRESHOLD,
  DANGER_HUNGER_THRESHOLD,
  PARK_HARBOR,
} from '@dino-park/shared';
import type { Building } from '@prisma/client';
import {
  activeAt,
  contains,
  currentDinosaurState,
  dinosaurCareBoundaries,
  type AdmissionWorld,
} from './park-admission.logic';
import {
  KEEPER_SHIFT,
  keeperRoundAt,
  keeperEndsAt,
  readHabitatEnrichment,
} from './park-habitat-enrichment.logic';
import { harborSnapshot } from './park-harbor.logic';
import { guestPlans } from './design-guest-runtime';
import { policyPlan } from './policy-types';

export function tourMeadows(world: AdmissionWorld, at: number) {
  return world.buildings.filter((b) => {
    if (b.typeId !== 'habitat-grassland' || !activeAt(b, at)) return false;
    // Do not replace or duplicate a still-prepaid local patrol.
    const state = readHabitatEnrichment(b);
    if (!state?.keeper) return true;
    const paid = state.keeper.employed ? state.keeper.prepaidUntil : keeperEndsAt(state);
    return (paid ?? 0) <= at;
  });
}

export function keeperAppointment(
  world: AdmissionWorld,
  home: Building,
  from: number,
  scheduled: number,
  pooled = false,
) {
  if (!pooled || world.leaderId !== 'alex' || scheduled < from)
    return localAppointment(world, home, from, scheduled);

  // Alex can advance an existing park patrol for any meadow in the program,
  // even if the original contract was stored at a different exhibit.
  const programs = guestPlans(world, from);
  const priority = new Set(programs.map((p) => p.primary));
  const meadows = priority.size ? tourMeadows(world, from) : [];
  return (
    meadows
      .filter((b) => priority.has(b.id))
      .map((b) => localAppointment(world, b, from, scheduled))
      .sort((a, b) => a.at - b.at || a.priority - b.priority)[0] ?? {
      at: scheduled,
      urgent: false,
      priority: 0,
    }
  );
}

function localAppointment(world: AdmissionWorld, home: Building, from: number, scheduled: number) {
  const baseline = { at: scheduled, urgent: false, priority: 0 };
  if (world.leaderId !== 'alex' || scheduled < from) return baseline;
  const plan = guestPlans(world, from).find((p) => p.primary === home.id);
  if (!plan || !policyPlan(world.growthJournal).active.some((n) => [2, 37, 32, 48].includes(n)))
    return baseline;
  const residents = world.dinosaurs.filter(
    (d) =>
      d.isInPark &&
      !d.isRelief &&
      d.createdAt.getTime() <= from &&
      contains(home, { x: d.positionX, y: d.positionY }),
  );
  if (!residents.length) return baseline;
  const initial = Math.max(from, plan.since);
  let urgent = Infinity;
  for (const animal of residents) {
    const danger = (at: number) => {
      const care = currentDinosaurState(animal, at, world);
      return (
        care.hunger > 0 &&
        (care.hunger > DANGER_HUNGER_THRESHOLD || care.happiness < DANGER_HAPPINESS_THRESHOLD)
      );
    };
    if (!danger(scheduled)) continue;
    const time = [initial, ...dinosaurCareBoundaries(animal, world, initial, scheduled)]
      .sort((a, b) => a - b)
      .find(danger);
    urgent = Math.min(urgent, time === undefined ? scheduled : Math.ceil(time));
  }
  if (urgent <= scheduled) return { at: urgent, urgent: true, priority: -2 };
  const priority = plan.level >= 40 && plan.first ? -1 : 0;
  // A booking follows the harbor timetable, including an inbound ship on a resumed save.
  const saved = world.harborService as {
    gate?: { nextAt?: number; voyages?: { departAt: number; count: number }[] };
    firstSailingAt?: number;
  } | null;
  const next = saved?.gate?.nextAt ?? saved?.firstSailingAt;
  if (!world.isOpen || !next || !world.admissionCareCompleted) return { ...baseline, priority };
  const fleet = harborSnapshot(saved, world.level ?? 1, scheduled);
  const period = (fleet.roundTripSeconds * 1000) / fleet.shipCount;
  const first = next + PARK_HARBOR.landingMs;
  const landing = first + Math.floor((scheduled - first) / period) * period;
  const inbound =
    landing >= first ||
    saved?.gate?.voyages?.some(
      (v) => v.count > 0 && v.departAt + PARK_HARBOR.landingMs === landing,
    );
  const at = inbound && landing >= Math.max(initial, scheduled - 300000) ? landing : scheduled;
  return { at, urgent: false, priority };
}

// Forecast only. A completed round closes one work period, not a permanent job.
// Start a future period's emergency scan at its own boundary, never at the
// current clock, even if the animal already needs help.
function nextContract(
  world: AdmissionWorld,
  home: Building,
  now: number,
  state = readHabitatEnrichment(home),
) {
  const keeper = state?.keeper;
  if (!state || !keeper || !Number.isFinite(keeper.startedAt)) return null;
  const period = KEEPER_SHIFT.hours * 3_600_000;
  const elapsed = Math.max(keeper.report ? 1 : 0, Math.floor((now - keeper.startedAt) / period));
  if (elapsed && !keeper.employed) return null;
  const startedAt = keeper.startedAt + elapsed * period;
  const cycle = elapsed ? { ...keeper, startedAt, report: undefined, deferred: false } : keeper;
  const from = Math.max(now, startedAt);
  const scheduled = keeperRoundAt({ ...state, keeper: cycle })!;
  const pooled = !!keeper.employed && (keeper.prepaidUntil ?? 0) <= from;
  let appointment = keeperAppointment(world, home, from, scheduled, pooled);
  if (
    world.leaderId === 'alex' &&
    (world.level ?? 1) >= 35 &&
    !cycle.deferred &&
    !appointment.urgent
  ) {
    const meadows = pooled ? tourMeadows(world, scheduled) : [home];
    const residents = world.dinosaurs.filter(
      (d) =>
        d.isInPark &&
        !d.isRelief &&
        d.createdAt.getTime() <= scheduled &&
        meadows.some((b) => contains(b, { x: d.positionX, y: d.positionY })),
    );
    if (
      residents.length &&
      residents.every((d) => currentDinosaurState(d, scheduled, world).hunger < 20)
    ) {
      const later = keeperRoundAt({ ...state, keeper: { ...cycle, deferred: true } })!;
      appointment = keeperAppointment(world, home, from, later, pooled);
    }
  }
  return { ...appointment, startedAt };
}

// Budget checks pass an explicit contract so prepaid obligations stay local.
// Animal and exhibit views instead show the next eligible park patrol.
export function nextKeeperAppointment(
  world: AdmissionWorld,
  home: Building,
  now: number,
  contract?: ReturnType<typeof readHabitatEnrichment>,
) {
  if (contract !== undefined) return nextContract(world, home, now, contract);
  if (home.typeId !== 'habitat-grassland' || !activeAt(home, now)) return null;
  const state = readHabitatEnrichment(home);
  const paid = state?.keeper?.employed ? state.keeper.prepaidUntil : state && keeperEndsAt(state);
  if ((paid ?? 0) > now) return nextContract(world, home, now, state);
  let earliest: ReturnType<typeof nextContract> = null;
  for (const source of world.buildings) {
    if (source.typeId !== 'habitat-grassland') continue;
    const entry = readHabitatEnrichment(source);
    if (!entry?.keeper?.employed) continue;
    const next = nextContract(world, source, now, entry);
    if (!next || next.at < (entry.keeper.prepaidUntil ?? 0)) continue;
    if (!earliest || earliest.at > next.at) earliest = next;
  }
  return earliest;
}
