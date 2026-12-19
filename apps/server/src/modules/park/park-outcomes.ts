import {
  type Projects,
  type ProjectArea,
  startProjects,
  projectArrival,
  projectInterval,
  reviewTour,
  stopTour,
  weekEnd,
} from './park-projects';
import { getBuildingById, getDinosaurById } from '@dino-park/game-data';
import type { PolicySave } from './policy-types';
import type { TrafficLedger, Boarding } from './policy-traffic-ledger';
import type { Prisma } from '@prisma/client';
import { habitatPlacementWelfare } from '../dinosaur/dinosaur-welfare-placement.logic';
import { habitatFenceCuts } from './park-fence-state';
import {
  platformAssignments,
  admissionDiagnosis,
  exhibitArrivalSeconds,
  currentDinosaurState,
  buildingExtraTiles,
  type AdmissionWorld,
  type GuidedRoutes,
  type admissionSnapshot,
} from './park-admission.logic';
import { readHabitatEnrichment } from './park-habitat-enrichment.logic';
import { exhibitUsesExpandedHabitat } from './park-growth-operations.logic';
import type { FacilityUse } from './park-guest-facility-visits';

type Snapshot = ReturnType<typeof admissionSnapshot>;
type Visit = { id: string; ticket: number; at: number };
type Session = {
  level: number;
  id: string;
  since: number;
  ms: number;
  guests: number;
  comfortable?: number;
  comfortableMs?: number;
  reason: string;
};
type RecordRow = { id: string; crowd: number; overflow: number; capacity: number };
type Status = {
  id: string;
  name: string;
  reason: string;
  visits: number;
  comfortable?: boolean;
  cared?: boolean;
  feedId?: string;
  load?: number;
  projectedCrowding?: number;
  projectedSatisfaction?: number;
};
type Review = { signature: string; id: string; ms: number; guests: number; cause: string };
type Habitat = {
  signature: string;
  roster: string;
  size: number;
  since: number;
  visits: number;
  changed: number;
};
export type Journal = {
  staff?: import('./staff-benefits').Workforce;
  design?: import('@dino-park/shared').ParkDesign;
  policy?: PolicySave;
  legacyInitialized?: boolean;
  projects?: Projects;
  baseline: number;
  counts: Record<string, number>;
  earned: Record<string, number>;
  turns: { eligible: number; cursor: number };
  recoveryCare?: Record<string, { warned: boolean; comfortableMs: number; last?: number }>;
  guiding?: Record<string, { carry: number; cursor: number }>;
  walk: Visit[];
  areas: Record<string, Habitat>;
  display: Status[];
  stable?: Session;
  layout?: string;
  scores?: RecordRow[];
  occupancy?: number;
  record: Record<string, number>;
  review?: Review;
  last?: { level: number; label: string };
  highlight?: string;
};
export function journal(data: unknown, baseline = 0): Journal {
  return (
    (data as Journal | null) ?? {
      baseline,
      counts: {},
      earned: {},
      turns: { eligible: 0, cursor: 0 },
      walk: [],
      areas: {},
      display: [],
      record: {},
    }
  );
}
export function stableTarget(level: number) {
  if (level < 30) return { hours: 6, guests: 100, comfortableMinutes: 10, comfortable: 30 };
  if (level < 40) return { hours: 8, guests: 150, comfortableMinutes: 20, comfortable: 40 };
  if (level < 45) return { hours: 10, guests: 200, comfortableMinutes: 30, comfortable: 50 };
  return { hours: 12, guests: 250, comfortableMinutes: 60, comfortable: 60 };
}

export function advanceStable(
  s: Session,
  from: number,
  until: number,
  guests: number,
  comfortable: boolean,
) {
  const elapsed = Math.max(0, until - Math.max(from, s.since));
  if (s.reason || !elapsed || (!s.guests && !guests)) return;
  s.ms += elapsed;
  s.guests += guests;
  if (comfortable && (guests > 0 || s.comfortable)) {
    s.comfortable = (s.comfortable ?? 0) + guests;
    s.comfortableMs = (s.comfortableMs ?? 0) + elapsed;
  }
  const goal = stableTarget(s.level);
  const target = goal.comfortable;
  if ((s.comfortable ?? 0) >= target && (s.comfortableMs ?? 0) >= goal.comfortableMinutes * 60000)
    return '쾌적 관람 ' + target + '명';
  if (s.ms >= goal.hours * 3600000 && s.guests >= goal.guests)
    return '안정 운영 ' + goal.hours + '시간';
}

export function progressOf(data: unknown, level: number) {
  const j = journal(data);
  const current = j.stable?.level === level ? j.stable : undefined;
  return {
    areas: j.display,
    stable: current && {
      id: current.id,
      minutes: Math.floor(current.ms / 60000),
      guests: current.guests,
      comfortable: current.comfortable ?? 0,
      comfortableMinutes: Math.floor((current.comfortableMs ?? 0) / 60000),
      reason: current.reason,
    },
    target: stableTarget(level),
    result: j.last?.level === level ? j.last.label : undefined,
    service: j.highlight,
  };
}

function scores(snap: Snapshot, at: number, n: number) {
  return admissionDiagnosis(snap, undefined, at, n).exhibits.map((e) => ({
    id: e.id,
    crowd: e.crowdingPercent,
    overflow: Math.max(0, (e.visitors ?? 0) - (e.viewingCapacity ?? 0)),
    capacity: e.viewingCapacity ?? 0,
  }));
}
export function improvement(
  before: RecordRow[],
  after: RecordRow[],
  record: Record<string, number>,
) {
  if (
    !after.length ||
    before.length !== after.length ||
    !before.every((e) => after.some((a) => a.id === e.id))
  )
    return;
  const total = (rows: RecordRow[]) => rows.reduce((n, x) => n + x.overflow, 0);
  const peak = (rows: RecordRow[]) => Math.max(...rows.map((x) => x.crowd));
  const saved = total(before) - total(after);
  if (saved <= 0 || peak(after) > peak(before)) return;
  for (const a of after) {
    const b = before.find((e) => e.id === a.id)!;
    if (
      a.crowd >= Math.min(record[a.id] ?? 101, b.crowd) ||
      (a.crowd !== 0 && b.crowd - a.crowd < 10)
    )
      continue;
    if (a.capacity <= b.capacity && saved < 3) continue;
    return {
      id: a.id,
      cause: '혼잡 ' + b.crowd + '% → ' + a.crowd + '% · 초과 ' + saved + '명 감소',
    };
  }
}

// One deterministic itinerary per ticket. A sale or a snapshot of occupancy is not an arrival.
export class OutcomeLedger {
  readonly actions: { kind: 'outcome'; at: number; label: string; facility?: FacilityUse }[] = [];
  readonly visits = new Map<string, number>();
  readonly intervalArrivals = new Set<string>();
  private assigned = new Map<string, string>();
  private stations = new Map<string, string>();
  private arrivals = new Map<string, number>();
  private resting = new Set<string>();
  private guided: GuidedRoutes = new Map();
  private destinations: { id: string; weight: number; delay: number }[] = [];
  private status = new Map<string, string>();
  private openings = new Map<string, number>();
  private eligible = new Set<string>();
  readonly projectAreas: ProjectArea[] = [];
  monitorDoctor = false;
  openUntil = 0;
  readonly healthyExhibits = new Set<string>();
  readonly doctorArrivals = new Map<string, number[]>();
  private arrivalsAt = new Map<string, number[]>();
  private start = 0;
  private comfortable = false;
  constructor(
    readonly data: Journal,
    readonly level: number,
    readonly entry: number,
    readonly traffic?: TrafficLedger,
  ) {
    if (level === 50) data.projects ??= startProjects(entry);
  }
  pause(at: number) {
    this.data.walk = [];
    if (this.data.projects) stopTour(this.data.projects, at, '영업 또는 입장 정지');
  }
  private award(key: string, at: number, label: string, facility?: FacilityUse) {
    if (this.data.earned[key] !== undefined || at < this.entry) return;
    this.data.earned[key] = this.level;
    if (this.level === 50) return;
    if (this.data.last?.level !== this.level) this.data.last = { level: this.level, label };
    this.actions.push({ kind: 'outcome', at, label, facility });
  }
  private count(key: string, target: number, at: number, label: string, facility?: FacilityUse) {
    if (this.data.earned[key] !== undefined) return;
    const n = (this.data.counts[key] = (this.data.counts[key] ?? 0) + 1);
    if (n === target) this.award(key, at, label, facility);
    return n;
  }
  recordExhibitArrival(id: string, species: string[], at: number) {
    const j = this.data;
    const keys = ['exhibit:' + id, ...species.map((s) => 'species:' + s)];
    let granted = false;
    for (const key of keys) {
      if (j.earned[key] !== undefined) continue;
      const n = (j.counts[key] = (j.counts[key] ?? 0) + 1);
      if (n === 30) {
        if (!granted) this.award(key, at, '새 전시·공룡 관람 30명');
        else j.earned[key] = -1;
        granted = true;
      }
    }
  }
  service(use: FacilityUse) {
    const district = this.stations.get(use.building);
    if (!district) return;
    const name = getBuildingById(use.type)?.nameKo ?? '편의시설';
    if (this.data.earned['service:' + district + ':' + use.type] !== undefined) {
      if (!this.data.highlight) this.data.highlight = name + ' · 이 전시에서 이미 달성';
      return;
    }
    const n = this.count(
      'service:' + district + ':' + use.type,
      30,
      use.at,
      name + ' 30명 이용',
      use,
    );
    if (n) this.data.highlight = name + ' ' + n + '/30명';
  }
  ride(species: string, at: number) {
    this.count('ride:' + species, 30, at, '체험관 탑승·결제 30명');
  }
  begin(
    world: AdmissionWorld,
    snap: Snapshot,
    at: number,
    occupancy: number,
    safe: Set<string>,
    room: boolean,
    preview = false,
  ) {
    this.intervalArrivals.clear();
    this.projectAreas.length = 0;
    this.arrivalsAt.clear();
    this.healthyExhibits.clear();
    this.resting.clear();
    this.doctorArrivals.clear();
    this.start = at;
    this.comfortable = false;
    this.assigned = snap.platforms.length ? platformAssignments(snap) : new Map();
    this.stations.clear();
    this.eligible.clear();
    this.status.clear();
    this.arrivals.clear();
    const exhibits = [...snap.exhibits.values()]
      .filter((e) => safe.has(e.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    const sum = exhibits.reduce((n, x) => n + x.interest, 0);
    this.destinations = exhibits.map((e) => ({
      id: e.id,
      weight: sum ? e.interest / sum : 1 / exhibits.length,
      delay: exhibitArrivalSeconds(snap, e.id) * 1000,
    }));
    const open = room && snap.admittingVisitors && !snap.isRecovery;
    if (!open) {
      if (!snap.admittingVisitors || snap.isRecovery || this.data.projects) this.data.walk = [];
      this.destinations = [];
    }
    const j = this.data;
    const rows = admissionDiagnosis(snap, undefined, at, Math.max(occupancy, 1)).exhibits;
    this.traffic?.configure(world, snap, rows, safe, at);
    if (this.traffic && j.walk.length) {
      const interrupted = new Set(
        this.traffic.data.current.filter((g) => g.interrupted).map((g) => g.ticket),
      );
      if (interrupted.size) j.walk = j.walk.filter((w) => !interrupted.has(w.ticket));
    }
    // Don't qualify an otherwise crowded exhibit just because the park has just reopened.
    const normalLoad = Math.min(
      snap.occupancyCapacity,
      Math.ceil((snap.visitorsPerMinute * snap.visitSeconds) / 60),
    );
    const tour = j.projects?.tour;
    const tourId = tour && at >= tour.start && at < tour.end ? tour.id : undefined;
    this.guided.clear();
    const busy =
      snap.routeLeader || normalLoad > occupancy
        ? admissionDiagnosis(
            snap,
            undefined,
            at,
            Math.max(occupancy, normalLoad),
            tourId,
            this.guided,
          ).exhibits
        : rows;
    const layout = JSON.stringify(
      rows.map((e) => [
        e.id,
        [...e.dinosaurIds].sort(),
        e.viewingCapacity,
        e.visitorPath,
        e.viewingPath,
      ]),
    );
    if (j.layout !== layout) {
      delete j.review;
      if (j.layout && open && j.occupancy && occupancy > 0) {
        for (const prior of j.scores ?? [])
          j.record[prior.id] = Math.min(j.record[prior.id] ?? 101, prior.crowd);
        const next = scores(snap, at, j.occupancy);
        const match =
          improvement(j.scores ?? [], next, j.record) ??
          (snap.routeLeader
            ? improvement(scores({ ...snap, routeLeader: false }, at, j.occupancy), next, j.record)
            : undefined);
        if (match) j.review = { ...match, ms: 0, guests: 0, signature: layout };
      }
      j.layout = layout;
    }
    if (open && occupancy) {
      j.scores = scores(snap, at, occupancy);
      j.occupancy = occupancy;
    }
    j.display = [];
    for (const row of rows) {
      const id = row.id;
      const b = world.buildings.find((b) => b.id === id);
      if (!b || !safe.has(id)) continue;
      this.eligible.add(id);
      const dinos = world.dinosaurs.filter((d) => row.dinosaurIds.includes(d.id));
      const welfare = dinos.length
        ? habitatPlacementWelfare(
            b,
            world.dinosaurs,
            dinos[0],
            at,
            habitatFenceCuts(world.fenceLayout, id),
          )
        : undefined;
      const stress = snap.enrichment.get(id)?.stress ?? 0;
      const warning =
        !welfare ||
        welfare.status === 'blocked' ||
        welfare.occupants.some(
          (o) =>
            Math.max(stress, o.targetStress) >=
            (o.sensitivity === 'adaptive' ? 20 : o.sensitivity === 'sensitive' ? 10 : 15),
        );
      if (world.leaderId === 'alex' && this.level >= 20 && !preview && open && welfare) {
        const recovery = (j.recoveryCare ??= {});
        for (const d of dinos) {
          if (d.isRelief) continue;
          const resident = welfare.occupants.find((o) =>
            o.dinosaurId ? o.dinosaurId === d.id : o.speciesId === d.speciesId,
          );
          if (!resident || welfare.status === 'blocked') continue;
          const load = Math.max(stress, resident.targetStress);
          const limit =
            resident.sensitivity === 'adaptive'
              ? 20
              : resident.sensitivity === 'sensitive'
                ? 10
                : 15;
          if (load >= limit) {
            recovery[d.id] = { ...recovery[d.id], warned: true, comfortableMs: 0 };
          } else if (!load && recovery[d.id]?.warned) {
            this.resting.add(d.id);
          }
        }
      }
      if (
        this.monitorDoctor &&
        open &&
        !warning &&
        dinos.length &&
        dinos.every((d) => currentDinosaurState(d, at, world).happiness > 50)
      )
        this.healthyExhibits.add(id);
      const reason = !room
        ? '금고 가득 참'
        : !open
          ? '정상 개장 필요'
          : warning
            ? '사육 스트레스 주의'
            : row.crowdingPercent > 10
              ? '혼잡 10% 초과'
              : row.satisfactionPercent < 70
                ? '만족도 70점 미만'
                : '';
      const identity = dinos[0]?.hybridSpecies as { species?: { nameKo?: string } } | null;
      const roster = [...new Set(dinos.map((d) => d.speciesId))].sort().join(',');
      const slots = buildingExtraTiles(b).length;
      const signature = JSON.stringify([
        roster,
        dinos.length,
        slots,
        readHabitatEnrichment(b)?.props,
      ]);
      const old = j.areas[id];
      if (!old || signature !== old.signature)
        j.areas[id] = {
          signature,
          roster,
          size: old?.size ?? (j.earned['legacyExpansion:' + id] !== undefined ? slots : 0),
          since: 0,
          visits: 0,
          changed: old ? at : 0,
        };
      const area = j.areas[id];
      if (reason) {
        area.since = 0;
        area.visits = 0;
      }
      this.status.set(id, reason);
      const stable = j.stable;
      const keeper = readHabitatEnrichment(b)?.keeper;
      const cared =
        dinos.some((d) => d.lastFedAt.getTime() > this.entry) ||
        (keeper && (keeper.hiredAt ?? keeper.startedAt) > this.entry) ||
        (area.changed > this.entry && area.changed > 0);
      const typical = busy.find((e) => e.id === id) ?? row;
      const comfortable =
        !reason &&
        typical.crowdingPercent === 0 &&
        typical.satisfactionPercent >= 75 &&
        row.crowdingPercent === 0 &&
        row.satisfactionPercent >= 75;
      const feedId =
        preview && (this.level === 50 || !cared)
          ? dinos.find((d) => currentDinosaurState(d, at, world).hunger > 0)?.id
          : undefined;
      if (stable?.level === this.level && stable.id === id) {
        this.comfortable = comfortable;
        stable.reason = reason || (!cared ? '이번 레벨의 급식이나 사육 관리 필요' : '');
      }
      if (exhibitUsesExpandedHabitat(world, snap, id) && slots > area.size)
        this.openings.set(id, slots);
      else this.openings.delete(id);
      if (j.projects) {
        const expected = Math.ceil((typical.visitors ?? 0) * 0.9 + normalLoad * 0.1);
        const crowd = expected
          ? Math.round(100 * Math.max(0, 1 - (typical.viewingCapacity ?? 0) / expected))
          : 0;
        this.projectAreas.push({
          id,
          type: b.typeId,
          name:
            identity?.species?.nameKo ||
            getDinosaurById(dinos[0]?.speciesId ?? '')?.nameKo ||
            getBuildingById(b.typeId)?.nameKo ||
            b.typeId,
          caredAt: Math.max(
            area.changed,
            keeper?.hiredAt ?? keeper?.startedAt ?? 0,
            ...dinos.filter((d) => d.lastFedAt > d.createdAt).map((d) => d.lastFedAt.getTime()),
          ),
          reason,
          comfortable,
          crowd: typical.crowdingPercent,
          satisfaction: typical.satisfactionPercent,
          tourBlock: reason || (crowd > 10 ? '유도 후 예상 혼잡 10% 초과' : ''),
        });
      }
      j.display.push({
        id,
        name:
          getDinosaurById(dinos[0]?.speciesId ?? '')?.nameKo ||
          getBuildingById(b.typeId)?.nameKo ||
          b.typeId,
        comfortable,
        cared: !!cared,
        ...(feedId && { feedId }),
        load: typical.visitors ?? 0,
        ...(preview && {
          projectedCrowding: typical.crowdingPercent,
          projectedSatisfaction: typical.satisfactionPercent,
        }),
        reason,
        visits: area.visits,
      });
    }
    if (j.projects) {
      reviewTour(j.projects, this.projectAreas, at);
      const tour = j.projects.tour;
      if (tour && tour.end > at) {
        const adjusted = admissionDiagnosis(snap, undefined, at, normalLoad, tour.id).exhibits;
        for (const a of this.projectAreas) {
          const projected = adjusted.find((row) => row.id === a.id);
          if (!projected) continue;
          const { crowdingPercent: crowd, satisfactionPercent: satisfaction } = projected;
          a.crowd = crowd;
          a.satisfaction = satisfaction;
          a.comfortable = a.comfortable && crowd === 0 && satisfaction >= 75;
          if (tour.after[a.id]) Object.assign(tour.after[a.id], { crowd, satisfaction });
        }
      }
    }
    j.display.sort(
      (a, b) =>
        Number(!!a.reason) - Number(!!b.reason) ||
        Number(b.cared) - Number(a.cared) ||
        Number(!!b.feedId) - Number(!!a.feedId) ||
        Number(b.comfortable) - Number(a.comfortable) ||
        (b.load ?? 0) - (a.load ?? 0) ||
        a.id.localeCompare(b.id),
    );
    for (const s of snap.guestStops.values())
      if (s.district) {
        this.stations.set(s.building, s.district);
        const key = 'legacyService:' + s.building;
        if (j.earned[key] !== undefined) {
          j.earned['service:' + s.district + ':' + s.type] = -1;
          delete j.earned[key];
        }
      }
    if (snap.stallRoute?.exhibitIds.length)
      this.stations.set(snap.stallRoute.buildingId, snap.stallRoute.exhibitIds[0]);
  }
  recoveredResidents() {
    const recovered: string[] = [];
    for (const [id, row] of Object.entries(this.data.recoveryCare ?? {})) {
      if (!row.warned) continue;
      // Do not count standby, disconnected habitats or another stressful placement.
      if (!this.resting.has(id)) {
        row.comfortableMs = 0;
        continue;
      }
      row.comfortableMs += Math.max(0, this.openUntil - this.start);
      if (row.comfortableMs < 3_600_000) continue;
      row.warned = false;
      const earned = this.openUntil - (row.comfortableMs - 3_600_000);
      if (row.last !== undefined && earned - row.last < 86_400_000) continue;
      row.last = earned;
      recovered.push(id);
    }
    return recovered;
  }
  offer(ticket: number, at: number, lifetime: number, boarding?: Boarding) {
    if (!this.destinations.length)
      return boarding && this.traffic?.offer(ticket, at, lifetime, '', '', true, boarding);
    let pick = (ticket * 0.6180339887498949) % 1;
    for (const dest of this.destinations) {
      pick -= dest.weight;
      if (pick > 0) continue;
      let choice = dest;
      const t = this.data.projects?.tour;
      const manual = this.traffic?.manual;
      if (
        t &&
        !manual?.has(dest.id) &&
        !manual?.has(t.id) &&
        at >= t.start &&
        at < t.end &&
        ++t.candidates % 10 === 0 &&
        t.id !== dest.id
      ) {
        const next = this.destinations.find((d) => d.id === t.id);
        if (next && dest.delay < lifetime * 1000 && next.delay < lifetime * 1000) {
          choice = next;
          t.moved++;
        }
      }
      // A given ticket can change destination only once. Preserve fractional
      // quotas between settlements so reopening the UI cannot trigger a boost.
      const route = this.guided.get(dest.id);
      if (route && !manual?.has(dest.id) && choice === dest && dest.delay < lifetime * 1000) {
        const counters = (this.data.guiding ??= {});
        const counter = (counters[dest.id] ??= { carry: 0, cursor: 0 });
        counter.carry += route.transfers.length / route.visitors;
        if (counter.carry >= 1 - 1e-9) {
          counter.carry = Math.max(0, counter.carry - 1);
          const id = route.transfers[counter.cursor++ % route.transfers.length];
          const next = this.destinations.find((d) => d.id === id);
          if (next && !manual?.has(id) && next.delay < lifetime * 1000) choice = next;
        }
      }
      if (this.traffic && boarding) {
        const guest = this.traffic.offer(
          ticket,
          at,
          lifetime,
          dest.id,
          choice.id,
          !!(t && at >= t.start && at < t.end),
          boarding,
        );
        if (guest.id) this.data.walk.push({ id: guest.id, ticket, at: guest.at });
        return guest;
      }
      if (choice.delay < lifetime * 1000)
        this.data.walk.push({ id: choice.id, ticket, at: at + choice.delay });
      return;
    }
  }
  end(at: number, openUntil: number) {
    this.openUntil = openUntil;
    this.traffic?.advance(at);
    const j = this.data;
    j.walk = j.walk.filter((v) => {
      if (!this.eligible.has(v.id)) return false;
      if (v.at > at || (j.projects && v.at === at && weekEnd(j.projects, this.start) === at))
        return true;
      const id = v.id,
        area = j.areas[id];
      if (this.healthyExhibits.has(id)) {
        const arrivals = this.doctorArrivals.get(id) ?? [];
        arrivals.push(v.at);
        this.doctorArrivals.set(id, arrivals);
      }
      this.visits.set(id, v.at);
      this.intervalArrivals.add(id);
      for (const [platform, target] of this.assigned)
        if (id === target) this.visits.set(platform, v.at);
      this.arrivals.set(id, (this.arrivals.get(id) ?? 0) + 1);
      if (j.projects) {
        projectArrival(j.projects, id, area.roster.split(','), v.at, this.eligible.size);
        const list = this.arrivalsAt.get(id) ?? [];
        list.push(v.at);
        this.arrivalsAt.set(id, list);
      }
      this.recordExhibitArrival(id, area.roster.split(','), v.at);
      const expanded = this.openings.get(id);
      if (
        expanded &&
        expanded > area.size &&
        this.count('expand:' + id + ':' + expanded, 100, v.at, '확장 관람 100명') === 100
      )
        area.size = expanded;
      return false;
    });
    if (j.projects) {
      if (openUntil < at) this.pause(openUntil);
      for (const times of this.arrivalsAt.values()) times.sort((a, b) => a - b);
      projectInterval(
        j.projects,
        this.destinations.length ? this.projectAreas : [],
        this.start,
        openUntil,
        this.arrivalsAt,
        (id) => j.areas[id].roster.split(','),
        j.review,
      );
    }
    const elapsed = Math.max(0, openUntil - this.start);
    for (const [id, reason] of this.status) {
      const n = this.arrivals.get(id) ?? 0;
      const area = j.areas[id];
      if (j.review?.id === id && elapsed) {
        const rev = j.review;
        rev.ms += elapsed;
        rev.guests += n;
        if (rev.ms >= 600000 && rev.guests >= 10) {
          this.award('flow:' + id + ':' + rev.signature, at, rev.cause);
          j.record[id] = j.scores?.find((e) => e.id === id)?.crowd ?? 0;
          delete j.review;
        }
      }
      if (reason || !elapsed) continue;
      if (area.changed && !(j.stable?.id === id && j.stable.level === this.level)) {
        area.since += elapsed;
        area.visits += n;
        if (area.since >= 1800000 && area.visits >= 30)
          this.award('care:' + id + ':' + area.roster, at, '합사·환경 안정 30분');
      }
      const s = j.stable;
      if (s?.level === this.level && s.id === id && !s.reason) {
        const label = advanceStable(
          s,
          Math.max(this.entry, this.start),
          openUntil,
          n,
          this.comfortable,
        );
        if (label) this.award('stable:' + this.level, at, label);
      }
    }
  }
}
export const asJournalJson = (v: Journal) => v as unknown as Prisma.InputJsonValue;
