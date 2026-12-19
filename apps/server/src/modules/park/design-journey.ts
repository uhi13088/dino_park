import { BadRequestException } from '@nestjs/common';
import { PARK_SHUTTLE, type FieldChoice, type ParkDesign } from '@dino-park/shared';
import { policyPlan } from './policy-types';
export type Trip = NonNullable<Extract<FieldChoice, { kind: 'yujin' }>['trips']>[number];
export type Journey = { revision: number; zone: string; trips: Trip[] };
export function journey(value: unknown, now: number) {
  const v = (value as { journey?: Journey } | null)?.journey;
  if (v && Array.isArray(v.trips) && v.trips.some((t) => t.end > now)) return v;
}
export function linkedStops(d: ParkDesign, id: string, connected = true) {
  const links = connected && d.link?.includes(id) ? d.link : [];
  return new Set(
    d.zones.filter((z) => z.id === id || links.includes(z.id)).flatMap((z) => z.buildings),
  );
}
export function journeyStops(data: unknown, id: string, full: boolean) {
  const d = (data as { design?: ParkDesign } | null)?.design;
  const local = d?.zones.find((z) => z.id === id);
  const p = local?.program;
  const plan = policyPlan(data);
  if (!d || !local || p?.kind !== 'yujin' || p.travel === 'walk' || plan.paused) return [];
  // A saved plan can outlive a zone edit. Recheck even the normal stop when
  // the full-park alternative would replace it before spending the fare.
  const allowed = linkedStops(d, id);
  if (
    !local.buildings.includes(p.stops[0]) ||
    !p.stops.every((s) => allowed.has(s)) ||
    (p.full && !allowed.has(p.full))
  )
    return [];
  const stops = [...p.stops];
  if (full && p.full) stops[0] = p.full;
  if (
    !stops.length ||
    new Set(stops).size !== stops.length ||
    stops.some((s) => plan.manual?.includes(s))
  )
    return [];
  return stops;
}
// A single standby bus returns to the gate before the following leg. Each trip
// reserves its return seats, even when outward demand does not fill the vehicle.
export function timeJourneys(stops: string[], distances: Map<string, number>, now: number) {
  let depart = now + 30000;
  return stops.map((id) => {
    const distance = distances.get(id);
    if (!distance || distance < PARK_SHUTTLE.minimumDistance)
      throw new BadRequestException('현재 관람길로 이어진 먼 전시만 배차할 수 있어요.');
    const end =
      depart +
      2 *
        (PARK_SHUTTLE.terminalTurnaroundSeconds + distance * PARK_SHUTTLE.secondsPerBusTile) *
        1000;
    const trip = { id, depart, end, distance };
    depart = end + 30000;
    return trip;
  });
}
