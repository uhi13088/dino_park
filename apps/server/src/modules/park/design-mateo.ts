import { PARK_DINOSAUR_RIDES, type GuestRace } from '@dino-park/shared';
import type { ParkRideVenue } from '@prisma/client';
import { dinosaurCompetitiveStats } from '../dinosaur/dinosaur-competitive-stats';
import type { AdmissionWorld, AdmissionDinosaur } from './park-admission.logic';
import { guestPlans } from './design-guest-runtime';
import { policyPlan } from './policy-types';
import type { ParkRideSettlement } from './park-ride-settlement';

// One local, level course for everyone. No random rerolls or prize/money branch.
export function trialSeconds(d: AdmissionDinosaur) {
  const stats = dinosaurCompetitiveStats(d);
  // Natural species can improve a personal time through existing care and
  // experience even if they have no competition sheet.
  const practice = Math.min(2, Math.max(0, d.level - 1) / 10) + Math.min(2, d.intimacy / 200);
  return Math.round(40 - (stats?.speed ?? 50) * 0.12 - (stats?.stamina ?? 50) * 0.04 - practice);
}
export function mateoSchedule(world: AdmissionWorld, venues: ParkRideVenue[], now: number) {
  const entries: GuestRace[] = [];
  const observe = new Set<string>();
  if (world.leaderId !== 'mateo') return { entries, observe };
  const taken = new Set<string>();
  const manual = policyPlan(world.growthJournal).manual ?? [];
  for (const plan of guestPlans(world, now)) {
    const buildings = [plan.primary, ...(plan.entrants ?? [])].slice(
      0,
      plan.level >= 50 ? 5 : plan.level >= 35 ? 3 : 2,
    );
    for (const [index, id] of buildings.entries()) {
      if (entries.length >= (plan.level >= 50 ? 5 : plan.level >= 35 ? 3 : 2)) break;
      const v = venues.find((v) => v.buildingId === id);
      const d = world.dinosaurs.find((d) => d.id === v?.dinosaurId);
      if (!v || !d || taken.has(id) || !plan.mounts.includes(d.id) || manual.includes(id)) continue;
      taken.add(id);
      if (plan.mode === 'observe' && plan.level >= 30) observe.add(v.id);
      if (plan.mode !== 'trial') continue;
      const at = plan.since + 30000 + index * (plan.level >= 35 ? 45000 : 0);
      const finish = at + trialSeconds(d) * 1000;
      entries.push({
        building: id,
        dinosaur: d.id,
        at,
        finish,
        restUntil: finish + PARK_DINOSAUR_RIDES.restSeconds * 1000,
      });
    }
  }
  return { entries, observe };
}
export function runTrial(
  rides: ParkRideSettlement,
  entries: GuestRace[],
  history: GuestRace[],
  at: number,
) {
  for (const event of entries) {
    if (event.at !== at || history.some((h) => h.at === at && h.building === event.building))
      continue;
    const accepted = rides.reserveTrial(event.building, event.dinosaur, at, event.restUntil);
    rides.trials = rides.trials.filter((r) => r !== event);
    history.push(accepted ? event : { ...event, skipped: true });
  }
  if (history.length > 40) history.splice(0, history.length - 40);
}
