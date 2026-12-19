import type { GuestPlan, GuestProgram, ParkDesign } from '@dino-park/shared';
import type { AdmissionWorld } from './park-admission.logic';
import { policyPlan } from './policy-types';

export type ActiveGuest = GuestPlan & {
  leader: GuestProgram['kind'];
  since: number;
  zone: string;
  level: number;
  herd: string[];
  mounts: string[];
};
export function guestPlans(world: AdmissionWorld, at: number, design?: ParkDesign): ActiveGuest[] {
  const level = world.level ?? 0;
  const root = design ?? (world.growthJournal as { design?: ParkDesign } | null)?.design;
  if (level < 25 || !root?.zones?.length || world.recoveryOpening) return [];
  const policy = policyPlan(world.growthJournal);
  if (policy.paused) return [];
  const available = new Set(
    world.buildings.filter((b) => !policy.manual?.includes(b.id)).map((b) => b.id),
  );
  return root.zones
    .flatMap<ActiveGuest>((z) => {
      const p = z.program as GuestProgram | undefined;
      if (
        !p ||
        p.kind !== world.leaderId ||
        !p.since ||
        at < p.since ||
        (p.slot !== 0 && level < 45)
      )
        return [];
      const plan = p.plans?.[p.slot];
      if (!plan || !z.buildings.includes(plan.primary) || !available.has(plan.primary)) return [];
      const usable = (id?: string) =>
        id &&
        available.has(id) &&
        (z.buildings.includes(id) ||
          (level >= 40 &&
            root.link?.includes(z.id) &&
            root.zones.some((zone) => root.link?.includes(zone.id) && zone.buildings.includes(id))))
          ? id
          : undefined;
      // Losing a linked gallery must not turn a former closure on a second
      // exhibit into an unexpected closure at the primary exhibit.
      if (p.kind === 'mira' && plan.secondary && !usable(plan.secondary)) return [];
      return [
        {
          ...plan,
          leader: p.kind,
          zone: z.id,
          since: p.since,
          level,
          secondary: usable(plan.secondary),
          third: usable(plan.third),
          entrants: plan.entrants?.filter((id) => usable(id)),
          herd: p.herd ?? [],
          mounts: p.mounts ?? [],
        },
      ];
    })
    .slice(0, level >= 50 ? 4 : level >= 35 ? 2 : 1);
}

type Seats = {
  id: string;
  viewingCapacity: number;
  visitors: number;
  crowdingPercent: number;
  satisfactionPercent: number;
};
type Stops = Map<string, { x: number; y: number }[]>;
export function adjacent(a: string, b: string, stops: Stops) {
  return (
    a !== b &&
    !!stops
      .get(a)
      ?.some((p) => stops.get(b)?.some((q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) <= 2))
  );
}
export function shareGallery(plans: ActiveGuest[], rows: Seats[], stops: Stops) {
  const occupied = new Set<string>();
  for (const p of plans) {
    const a = rows.find((r) => r.id === p.primary),
      b = rows.find((r) => r.id === p.secondary);
    if (!a || occupied.has(a.id) || !stops.get(a.id)?.length) continue;
    if (p.secondary && (!b || occupied.has(b.id) || !adjacent(a.id, b.id, stops))) continue;
    const share = Math.max(30, Math.min(70, p.share ?? 50));
    const total = a.viewingCapacity + (b?.viewingCapacity ?? 0);
    const left = Math.round((total * share) / 100);
    const update = (r: Seats, n: number) => {
      const previous = r.crowdingPercent;
      r.viewingCapacity = n;
      r.crowdingPercent = r.visitors ? Math.round(100 * Math.max(0, 1 - n / r.visitors)) : 0;
      r.satisfactionPercent = Math.max(
        0,
        Math.min(100, r.satisfactionPercent + Math.round(0.3 * (previous - r.crowdingPercent))),
      );
      occupied.add(r.id);
    };
    if (b) {
      update(a, p.closed === 'left' ? 0 : left);
      update(b, p.closed === 'right' ? 0 : total - left);
    } else if (p.closed && (stops.get(a.id)?.length ?? 0) > 1) {
      update(a, p.closed === 'left' ? total - left : left);
    }
  }
}
