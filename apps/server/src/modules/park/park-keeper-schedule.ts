import type { Building, Prisma } from '@prisma/client';
import type { HabitatKeeperReport } from '@dino-park/shared';
import type { KeeperVisit } from './park-keeper-meals';
import { keeperCount, keeperCoverage } from './park-keeper-staff';
import { keeperAppointment, tourMeadows } from './design-keeper';
import { contains, currentDinosaurState, type AdmissionWorld } from './park-admission.logic';
import {
  emptyHabitatEnrichment,
  keeperEndsAt,
  keeperRoundAt,
  readHabitatEnrichment,
  type HabitatEnrichmentState,
} from './park-habitat-enrichment.logic';

type Roster = HabitatEnrichmentState & { keeper: NonNullable<HabitatEnrichmentState['keeper']> };
type Job = {
  home: Building;
  state: Roster;
  next: ReturnType<typeof keeperAppointment>;
  assigned?: KeeperVisit;
  round?: { contract?: Job; remaining: number; report?: HabitatKeeperReport };
};
const inactive = { at: Infinity, priority: 0, urgent: false };

const pooled = (job: Job, at: number) =>
  !!job.state.keeper.employed && (job.state.keeper.prepaidUntil ?? 0) <= at;

// Distribute capacity by the hungriest individuals, not by the field that
// stores a contract. Keep their global order even if feed runs out mid-tour.
function distribute(world: AdmissionWorld, at: number, ready: Job[]) {
  const contracts = ready.filter((job) => pooled(job, at));
  if (!contracts.length) return ready;
  const meadows = tourMeadows(world, at);
  if (meadows.length === 1 && contracts.length === 1 && contracts[0].home.id === meadows[0].id)
    return ready;
  const count = contracts.reduce((n, job) => n + keeperCount(job.state.keeper), 0);
  const order = new Map(contracts.map((job, i) => [job.home.id, i]));
  const hungry = world.dinosaurs.flatMap((d) => {
    if (!d.isInPark || d.isRelief || d.createdAt.getTime() > at || d.lastFedAt.getTime() >= at)
      return [];
    const home = meadows.find((b) => contains(b, { x: d.positionX, y: d.positionY }));
    if (!home) return [];
    const { hunger } = currentDinosaurState(d, at, world);
    return hunger > 0 ? [{ ...d, hunger, home }] : [];
  });
  const selected = keeperCoverage(
    hungry,
    count,
    (a, b) =>
      (order.get(a.home.id) ?? contracts.length) - (order.get(b.home.id) ?? contracts.length),
  );
  const rounds = new Map<string, NonNullable<Job['round']>>();
  const visits: Job[] = [];
  function visit(home: Building) {
    const previous = visits.at(-1);
    if (previous?.home.id === home.id) return previous.assigned!;
    const contract = contracts.find((job) => job.home.id === home.id);
    const round = rounds.get(home.id) ?? { contract, remaining: 0 };
    rounds.set(home.id, round);
    const assigned: KeeperVisit = { ids: [], uncovered: [], returning: round.remaining > 0 };
    round.remaining++;
    visits.push({ ...(contract ?? contracts[0]), home, assigned, round });
    return assigned;
  }
  const covered = new Set<string>();
  for (const d of selected) {
    visit(d.home).ids.push(d.id);
    covered.add(d.id);
  }
  for (const d of hungry) {
    if (!covered.has(d.id)) visit(d.home).uncovered.push(d.id);
  }
  // Each clock must advance once, including an empty former exhibit.
  for (const job of contracts) if (!rounds.has(job.home.id)) visit(job.home);
  return ready.flatMap((job) => (job === contracts[0] ? visits : pooled(job, at) ? [] : [job]));
}

// Keep just one upcoming event per meadow. A future patrol must see the
// actual hunger, warehouse and production left by previous patrols.
export class KeeperSchedule {
  private readonly jobs: Job[] = [];
  private readonly changes = new Map<string, Building>();

  constructor(world: AdmissionWorld, from: number) {
    for (const home of world.buildings) {
      const state = readHabitatEnrichment(home);
      if (!state?.keeper || (state.keeper.report && !state.keeper.employed)) continue;
      if (!Number.isFinite(state.keeper.startedAt)) continue;
      const job = { home, state: { ...state, keeper: { ...state.keeper } }, next: inactive };
      this.schedule(job, world, from);
      this.jobs.push(job);
    }
  }

  private schedule(job: Job, world: AdmissionWorld, from: number) {
    const { state, home } = job;
    const { keeper } = state;
    if (keeper.report) {
      job.next = keeper.employed ? { ...inactive, at: keeperEndsAt(state)! } : inactive;
      return;
    }
    job.next = keeperAppointment(world, home, from, keeperRoundAt(state)!, pooled(job, from));
  }

  private save(job: Job) {
    job.home.habitatEnrichment = job.state as unknown as Prisma.JsonValue;
    this.changes.set(job.home.id, job.home);
  }

  nextAt() {
    return this.jobs.reduce((at, job) => Math.min(at, job.next.at), Infinity);
  }

  take(world: AdmissionWorld, at: number) {
    const ready: Job[] = [];
    for (const job of this.jobs) {
      if (job.next.at > at) continue;
      const { state, home } = job;
      if (state.keeper.report) {
        // Roll at the fixed boundary rather than the login time. No hire,
        // new growth credit, or second salary transaction occurs here.
        const startedAt = job.next.at;
        const hiredAt = state.keeper.hiredAt ?? state.keeper.startedAt;
        state.completedShiftAt = startedAt;
        if (!state.lastReport || state.lastReport.completedAt <= state.keeper.report.completedAt)
          state.lastReport = state.keeper.report;
        state.keeper = {
          startedAt,
          hiredAt,
          employed: true,
          count: keeperCount(state.keeper),
          usesSharedFeed: true,
          allowance: 0,
        };
        this.save(job);
        this.schedule(job, world, startedAt);
      }
      if (job.next.at > at) continue;
      if (
        world.leaderId === 'alex' &&
        (world.level ?? 1) >= 35 &&
        !state.keeper.deferred &&
        !job.next.urgent
      ) {
        const when = keeperRoundAt(state)!;
        const meadows = pooled(job, at) ? tourMeadows(world, when) : [home];
        const residents = world.dinosaurs.filter(
          (d) =>
            d.isInPark &&
            !d.isRelief &&
            d.createdAt.getTime() <= when &&
            meadows.some((b) => contains(b, { x: d.positionX, y: d.positionY })),
        );
        if (
          residents.length &&
          residents.every((d) => currentDinosaurState(d, when, world).hunger < 20)
        ) {
          state.keeper.deferred = true;
          this.save(job);
          this.schedule(job, world, at);
          if (job.next.at > at) continue;
        }
      }
      ready.push(job);
    }
    ready.sort(
      (a, b) =>
        a.next.priority - b.next.priority ||
        (a.state.keeper.priority ?? a.state.keeper.hiredAt ?? a.state.keeper.startedAt) -
          (b.state.keeper.priority ?? b.state.keeper.hiredAt ?? b.state.keeper.startedAt) ||
        a.home.id.localeCompare(b.home.id),
    );
    return distribute(world, at, ready);
  }

  complete(job: Job, report: HabitatKeeperReport): void {
    const round = job.round;
    if (round) {
      if (!round.report) round.report = { ...report };
      else {
        round.report.fed += report.fed;
        for (const key of [
          'feedSpent',
          'goldSpent',
          'factoryFeedSpent',
          'unfed',
          'uncovered',
        ] as const) {
          if (report[key]) round.report[key] = (round.report[key] ?? 0) + report[key];
        }
      }
      if (--round.remaining > 0) return;
      if (!round.contract) {
        // Record the work in the visited meadow without creating another
        // employee or advancing a different crew's clock.
        const state =
          this.jobs.find((j) => j.home.id === job.home.id)?.state ??
          readHabitatEnrichment(job.home) ??
          emptyHabitatEnrichment();
        // A tour is not a completed employment period for policy milestones.
        if (!state.lastReport) state.completedShiftAt ??= 0;
        state.lastReport = round.report;
        job.home.habitatEnrichment = state as unknown as Prisma.JsonValue;
        this.changes.set(job.home.id, job.home);
        return;
      }
      return this.complete(round.contract, round.report);
    }
    job.state.keeper.report = report;
    this.save(job);
    job.next = job.state.keeper.employed ? { ...inactive, at: keeperEndsAt(job.state)! } : inactive;
  }

  async flush(tx: Prisma.TransactionClient) {
    for (const [id, home] of this.changes)
      await tx.building.update({
        where: { id },
        data: {
          habitatEnrichment: home.habitatEnrichment as Prisma.InputJsonValue,
        },
      });
  }
}
