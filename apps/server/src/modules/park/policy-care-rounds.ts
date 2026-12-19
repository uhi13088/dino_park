import { effectOf, researchAt } from '@dino-park/game-data';
import { FEEDING_GOLD_COST, FEEDING_HAPPINESS_GAIN, MAX_HAPPINESS } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { keeperMeals } from './park-keeper-meals';
import type { AdmissionDinosaur } from './park-admission.logic';
import type { KeeperFactories } from './keeper-feed';
import { duties, dutyOrder } from './park-duty';
import { KEEPER_SHIFT, keeperEndsAt, readHabitatEnrichment } from './park-habitat-enrichment.logic';
import { KeeperSchedule } from './park-keeper-schedule';
import type { Homes } from './policy-care-housing';
import type { PolicyContext } from './policy-types';

type Bookings = Awaited<ReturnType<typeof duties>>;

export function careBookings(ctx: PolicyContext) {
  const legacy = ctx.park.buildings.some((b) => {
    const keeper = readHabitatEnrichment(b)?.keeper;
    return keeper && !keeper.employed;
  });
  return legacy && !ctx.park.recoveryOpening ? duties(ctx.tx, ctx.park.userId) : [];
}

// Use the live roster on private copies. The next 12 hours can contain two
// visits to one home (a late round followed by an early one). Every visit
// sees the food and the animals' actual projected hunger left by earlier ones.
export function forecastKeeperRounds(
  ctx: PolicyContext,
  groups: Homes,
  factories: KeeperFactories,
  stock: number,
  bookings: Bookings,
) {
  const until = ctx.now + KEEPER_SHIFT.hours * 3_600_000;
  const homes = new Map(groups.filter((g) => g.residents.length).map((g) => [g.b.id, g]));
  const park = {
    ...ctx.park,
    buildings: ctx.park.buildings.map((b) => ({ ...b })),
    dinosaurs: ctx.park.dinosaurs.map((d) => ({ ...d })),
  };
  const animals = new Map(park.dinosaurs.map((d) => [d.id, d]));
  const meals = new Map<string, AdmissionDinosaur[]>();
  const misses = new Map<string, Set<string>>();
  const unstaffed = new Map<string, Set<string>>();
  const pending = bookings
    .filter(
      (b) =>
        b.status === 'pending' &&
        b.office === '사육사' &&
        homes.has(b.id) &&
        b.due >= ctx.now &&
        b.due < until,
    )
    .sort(dutyOrder);
  let budget = Math.max(0, ctx.gold - (ctx.reserve ?? 0));
  let rounds = 0,
    factorySpent = 0,
    covered = 0,
    shortage = 0;
  let roster = new KeeperSchedule(park, ctx.now);
  const nextAt = () => Math.min(roster.nextAt(), pending[0]?.due ?? Infinity);
  for (let at = nextAt(); at >= ctx.now && at < until; at = nextAt()) {
    for (const job of roster.take(park, at)) {
      const { keeper } = job.state;
      const home = homes.get(job.home.id);
      const floor = keeper.goal?.gold ?? 0;
      let fed = 0;
      if (home && !job.assigned?.returning) rounds++;
      // Only pre-existing fixed-term contracts can pay for a missing meal.
      let allowance = keeper.employed ? 0 : (keeper.allowance ?? Infinity);
      const { selected, uncovered } = keeperMeals(
        home?.residents.map((d) => animals.get(d.id)!) ?? [],
        keeper,
        at,
        park,
        job.assigned,
      );
      if (uncovered.length) {
        const skipped = unstaffed.get(job.home.id) ?? new Set<string>();
        for (const id of uncovered) skipped.add(id);
        unstaffed.set(job.home.id, skipped);
      }
      for (const care of selected) {
        const id = care.id;
        const d = animals.get(id)!;
        if (keeper.employed || keeper.usesSharedFeed) {
          if (stock > 0) stock--;
          else if (factories.take(at, 1).length) factorySpent++;
          else if (allowance >= FEEDING_GOLD_COST && budget >= FEEDING_GOLD_COST + floor) {
            allowance -= FEEDING_GOLD_COST;
            budget -= FEEDING_GOLD_COST;
          } else {
            const hungry = misses.get(job.home.id) ?? new Set<string>();
            misses.set(job.home.id, hungry.add(id));
            shortage++;
            continue;
          }
        }
        fed++;
        covered++;
        d.hunger = 0;
        d.happiness = Math.min(
          MAX_HAPPINESS,
          care.happiness +
            FEEDING_HAPPINESS_GAIN +
            effectOf(researchAt(park.technologyResearch, at), 'care-nutrition'),
        );
        d.lastFedAt = new Date(at);
        d.careProgress = null;
        meals.set(id, [...(meals.get(id) ?? []), { ...d }]);
      }
      roster.complete(job, { fed, completedAt: new Date(at).toISOString() });
    }
    // Honor a previously booked, still unpaid extension just once. A
    // permanent assignment supersedes that reservation without a charge.
    while (pending[0]?.due === at) {
      const booking = pending.shift()!;
      const home = park.buildings.find((b) => b.id === booking.id)!;
      const state = readHabitatEnrichment(home);
      if (
        !state?.keeper ||
        state.keeper.employed ||
        keeperEndsAt(state) !== at ||
        budget < booking.cost + booking.goal.gold
      )
        continue;
      budget -= booking.cost;
      home.habitatEnrichment = {
        ...state,
        keeper: {
          startedAt: at,
          usesSharedFeed: true,
          allowance: booking.allowance,
          goal: booking.goal,
          priority: booking.requested,
        },
      } as unknown as Prisma.JsonValue;
      roster = new KeeperSchedule(park, at);
    }
  }
  return { stock, factorySpent, rounds, covered, shortage, meals, misses, unstaffed };
}
