import { closeViewing, startViewLayout, viewingRecord, type SightEvidence } from './policy-viewing';
import type { IceCreamRoute, ParkIceCreamSettlement } from './park-ice-cream.logic';
import { PARK_RESORT } from '@dino-park/shared';
import type { ParkRideSettlement } from './park-ride-settlement';
import type { AdmissionWorld, admissionSnapshot } from './park-admission.logic';
import type { GuestFacilityStop } from './park-guest-facility-visits';
import { tileId } from './park-habitat-enrichment.logic';
import { policyPlan, type PolicyPlan } from './policy-types';
import type { GuestRace, ParkDesign } from '@dino-park/shared';
import { guestPlans, type ActiveGuest } from './design-guest-runtime';
import {
  exhibitCourses,
  findFamily,
  hash,
  step,
  viewingMs,
  walkingGraph,
  type Course,
  type DisplayRow,
} from './policy-traffic-course';
import {
  featuredId,
  firstChoice,
  newWindow,
  ratio,
  resetExpired,
  type ChoiceWindow,
} from './policy-traffic-windows';

type Snapshot = ReturnType<typeof admissionSnapshot>;
type Ferry = { departAt: number; gateAt: number; seat: number };
export type Boarding = {
  ferry?: Ferry;
  price: number;
  online: boolean;
  room?: number;
  ride?: { id: string; finish: number };
};
type Voyage = {
  departure: number;
  paid: number;
  closed: number;
  gate: number;
  shop: number;
  ride: number;
  resort: number;
  pending: number;
};
type Extra = {
  id: string;
  version: string;
  at: number;
  point: string;
  done?: boolean;
  family: boolean;
};
type Guest = {
  tourZone?: string;
  program?: { id: string; species?: string; departure: number; version: string };
  lastStop?: Extra;
  ticket: number;
  id: string;
  at: number;
  leave: number;
  seen: string[];
  start: number;
  end: number;
  version: string;
  layout: string;
  point: string;
  departAt: number;
  seat?: number;
  option?: number;
  base: string;
  bus?: number;
  room?: number;
  arrived?: boolean;
  sight?: boolean;
  interrupted?: boolean;
  extra?: Extra;
  followed?: boolean;
  active?: boolean;
  missed?: boolean;
  checkIn?: number;
  probabilities?: number[];
  weights?: number[];
  online: boolean;
  snack?: number;
  stall?: string;
  afterRide?: boolean;
  familyRequested?: boolean;
  evidence?: SightEvidence;
};
type Earnings = { departure: number; ticket: number; due: number; venue?: string };
type Flow = { tickets: number; arrived: number; missed: number; settled: number };
function emptyFlow(): Flow {
  return { tickets: 0, arrived: 0, missed: 0, settled: 0 };
}
// The same site can have a very quiet zone beside a busy one. Filter before
// capping the sample. A membership hash keeps names and display order cosmetic.
type TourWindow = { online: [number, number, number][]; offline: [number, number, number][] };
export const tourZoneKey = (ids: readonly string[]) => hash([...ids].sort());
function createTraffic() {
  return {
    races: [] as GuestRace[],
    shows: {
      version: '',
      departure: -1,
      wave: 0,
      misses: [] as string[],
      retry: [] as string[],
      seen: {} as Record<string, number>,
      closed: {} as Record<string, number>,
    },
    schema: 1,
    // Finished tickets only. Keep separate windows so a long absence cannot displace a live visit.
    tourOnline: [] as [number, string, number, number][],
    tourZones: {} as Record<string, TourWindow>,
    tourOffline: [] as [number, string, number, number][],
    viewing: viewingRecord(),
    layout: '',
    autonomy: {} as Record<string, number>,
    current: [] as Guest[],
    arrivalsByExhibit: {} as Record<string, number>,
    sightings: {} as Record<string, number>,
    obscured: {} as Record<string, number>,
    windows: {} as Record<string, ChoiceWindow>,
    offlineWindows: {} as Record<string, ChoiceWindow>,
    multiSide: false,
    secured: false,
    online: emptyFlow(),
    offline: emptyFlow(),
    boardings: 0,
    walks: 0,
    bookedBus: 0,
    first: [] as number[],
    gate: [] as number[],
    blocked: 0,
    routed: 0,
    featured: 0,
    restrained: 0,
    extra: 0,
    pairs: 0,
    paired: 0,
    overnight: 0,
    checkedIn: 0,
    skips: 0,
    snackServed: 0,
    snackMissed: 0,
    rideRequests: 0,
    rideBookings: 0,
    lastDeparture: -1,
    currentFeature: '',
    voyages: [] as Voyage[],
    rooms: [] as Earnings[],
    rides: [] as Earnings[],
    walk: [] as { id: string; at: number; ticket: number }[],
  };
}
export type Traffic = ReturnType<typeof createTraffic>;
export function readTraffic(saved: unknown): Traffic {
  const t = (saved as { traffic?: Traffic } | null)?.traffic;
  const defaults = createTraffic();
  if (t?.schema !== 1 || !Array.isArray(t.current)) return defaults;
  // In-progress v1 saves may precede a counter. Persisted null also occurs
  // for a missing field incremented before migration (JSON turns NaN to null).
  const result = { ...defaults, ...t };
  for (const key of Object.keys(defaults) as (keyof Traffic)[]) {
    if (result[key] == null || (typeof defaults[key] === 'number' && !Number.isFinite(result[key])))
      Object.assign(result, { [key]: defaults[key] });
  }
  return result;
}
function observe(series: number[], ms: number) {
  series.push(Math.max(0, Math.round(ms / 1000)));
  if (series.length > 100) series.shift();
}
function add(values: Record<string, number>, id: string) {
  values[id] = (values[id] ?? 0) + 1;
}
export function totalVisits(saved: Traffic) {
  return Object.values(saved.arrivalsByExhibit).reduce((n, v) => n + v, 0);
}

// A ticket exists from the gate receipt through its timed exit. The active list
// is bounded by occupancy. No action here grants gold, XP, GP or opens a venue.
export class TrafficLedger {
  readonly data: Traffic;
  readonly plan: PolicyPlan;
  readonly manual: Set<string>;
  rideSchedule?: ParkRideSettlement;
  private list: Course[] = [];
  private tourZone = new Map<string, string>();
  private courses = new Map<string, Course>();
  private graph: ReturnType<typeof walkingGraph> = () => Infinity;
  private resort?: string;
  private venues = new Map<string, string>();
  private gate?: string;
  private sora = false;
  private programs: ActiveGuest[] = [];
  private rideProgram = new Map<string, ActiveGuest>();

  private nextEvent = Infinity;
  private age = 0;
  private byExhibit = new Map<string, Guest[]>();
  private index(g: Guest) {
    if (!g.id || g.interrupted || g.missed) return;
    const add = (id: string) => {
      const old = this.byExhibit.get(id);
      if (old) old.push(g);
      else this.byExhibit.set(id, [g]);
    };
    add(g.id);
    if (g.lastStop && g.lastStop.id !== g.id && g.lastStop.id !== g.extra?.id) add(g.lastStop.id);
    if (g.extra && g.extra.id !== g.id) add(g.extra.id);
  }
  constructor(
    saved: unknown,
    journal: unknown,
    readonly onlineUntil: number,
  ) {
    this.data = structuredClone(readTraffic(saved));
    this.data.autonomy ??= {};
    // On interrupted branch runs the transit ledger has no journal. In-flight
    // tickets already carry the membership under which they were admitted.
    const design = (journal as { design?: ParkDesign } | null)?.design;
    if (Array.isArray(design?.zones)) {
      const zones: Record<string, TourWindow> = {};
      for (const { buildings } of design.zones.slice(0, 4)) {
        if (!buildings.length) continue;
        const key = tourZoneKey(buildings);
        const membership = new Set(buildings);
        for (const id of membership) this.tourZone.set(id, key);
        // Migrate only actual completed tickets that remain in an older save.
        const seed = (rows: Traffic['tourOnline']) =>
          rows
            .filter(([, id]) => membership.has(id))
            .slice(-100)
            .map(([at, , seconds, seen]): [number, number, number] => [at, seconds, seen]);
        zones[key] = this.data.tourZones[key] ?? {
          online: seed(this.data.tourOnline),
          offline: seed(this.data.tourOffline),
        };
      }
      this.data.tourZones = zones;
    }
    this.plan = policyPlan(journal);
    this.manual = new Set(this.plan.manual);
    for (const guest of this.data.current) {
      this.nextEvent = Math.min(this.nextEvent, guest.at, guest.end);
      this.index(guest);
    }
  }
  configure(
    world: AdmissionWorld,
    snap: Snapshot,
    rows: DisplayRow[],
    safe: Set<string>,
    at: number,
  ) {
    this.list = exhibitCourses(world, snap, rows, safe, at);
    this.courses = new Map(this.list.map((d) => [d.id, d]));
    this.graph = walkingGraph(snap);
    this.sora = snap.routeLeader;
    this.programs = snap.isRecovery || snap.isBranch ? [] : guestPlans(world, at);
    this.rideProgram.clear();
    const shows = this.data.shows;
    const version = hash([
      this.programs.map((p) => [p.since, p.zone]),
      this.plan.active,
      this.plan.target,
    ]);
    if (shows.version !== version) this.data.shows = { ...createTraffic().shows, version };
    for (const v of (
      world as AdmissionWorld & {
        rideVenues?: { id: string; buildingId: string; dinosaurId: string | null }[];
      }
    ).rideVenues ?? []) {
      const p = this.programs.find(
        (p) =>
          p.leader === 'mateo' &&
          p.level >= 40 &&
          p.primary === v.buildingId &&
          v.dinosaurId &&
          p.mounts.includes(v.dinosaurId),
      );
      if (p) this.rideProgram.set(v.id, p);
    }
    this.venues.clear();
    for (const id of snap.connectedRideVenueIds) {
      const tile = snap.visitorPaths.get(id)?.at(-1);
      if (tile) this.venues.set(id, tileId(tile));
    }

    this.resort = snap.resortPath?.length ? tileId(snap.resortPath.at(-1)!) : undefined;
    this.gate = this.list.length ? tileId(snap.visitorPaths.get(this.list[0].id)![0]) : undefined;
    const layout = hash([
      this.list.map((d) => [d.version, d.stops, d.seats]),
      snap.visitSeconds,
      ...[...this.manual].sort(),
      this.plan.active.filter((n) => [5, 6, 12, 25, 39, 44].includes(n)),
      this.plan.active.includes(12) ? this.plan.target : null,
    ]);
    const d = this.data;
    // The natural first-choice sample for 13 has independent reset rules.
    startViewLayout(
      d.viewing,
      hash([layout, this.plan.active.filter((id) => [13, 36, 38].includes(id)), this.sora]),
    );
    if (layout !== d.layout) {
      d.windows = {};
      d.offlineWindows = {};
      d.autonomy = {};
      d.layout = layout;
      d.lastDeparture = -1;
      d.currentFeature = '';
      d.obscured = {};
    }
    for (const x of this.list) {
      resetExpired((d.windows[x.id] ??= newWindow(at)), at);
      resetExpired((d.offlineWindows[x.id] ??= newWindow(at)), at);
    }
    // Cancel only unfinished steps that rely on changed routes. Do not
    // retrospectively award a visit to the new residents of this exhibit.
    for (const guest of d.current) {
      if (guest.id && this.courses.get(guest.id)?.version !== guest.version) {
        if (!guest.arrived) guest.missed = true;
        guest.interrupted = true;
        delete guest.checkIn;
        guest.leave = Math.min(at, guest.leave);
        guest.seen = [];
      }
      if (
        guest.extra &&
        !guest.extra.done &&
        this.courses.get(guest.extra.id)?.version !== guest.extra.version
      )
        delete guest.extra;
      if (
        guest.lastStop &&
        (!guest.extra || this.courses.get(guest.lastStop.id)?.version !== guest.lastStop.version)
      )
        delete guest.lastStop;
    }
    this.advance(at);
  }
  // A deterministic, low-discrepancy draw from the local pre-policy interests.
  // Polling the game more frequently must never resample an existing ticket.
  branchDestination(ticket: number, ids: string[]) {
    let draw = (ticket * 0.6180339887498949) % 1;
    for (const c of this.list) {
      draw -= c.weight;
      if (draw < 0) return c.id;
    }
    return this.list.at(-1)?.id ?? ids[(ticket - 1) % ids.length];
  }
  private voyage(departure: number) {
    return this.data.voyages.find((v) => v.departure === departure);
  }
  private newTicket(ticket: number, at: number, life: number, info: Boarding) {
    const d = this.data;
    const departAt = info.ferry?.departAt ?? -1;
    const voyage = this.voyage(departAt) ?? {
      departure: departAt,
      paid: 0,
      closed: 0,
      gate: 0,
      shop: 0,
      ride: 0,
      resort: 0,
      pending: 0,
    };
    if (!voyage.paid) d.voyages.push(voyage);
    voyage.paid++;
    voyage.gate += info.price;
    if (info.room !== undefined) {
      voyage.pending++;
      d.rooms.push({ departure: departAt, ticket, due: info.room });
      d.overnight++;
    }
    if (info.ride) {
      voyage.pending++;
      d.rides.push({ departure: departAt, ticket, due: info.ride.finish, venue: info.ride.id });
    }
    if (info.ferry) observe(d.gate, at - info.ferry.gateAt);
    if (d.voyages.length > 24) {
      const i = d.voyages.findIndex((v) => v.closed === v.paid && !v.pending);
      if (i >= 0) d.voyages.splice(i, 1);
    }
    const end = at + life * 1000;
    const g: Guest = {
      ticket,
      departAt,
      seat: info.ferry?.seat,
      start: at,
      end,
      at: end,
      leave: end,
      point: '',
      id: '',
      version: '',
      layout: d.layout,
      seen: [],
      base: '',
      room: info.room,
      online: info.online,
    };
    d[info.online ? 'online' : 'offline'].tickets++;
    d.current.push(g);
    this.nextEvent = Math.min(this.nextEvent, end);
    return g;
  }
  payRide(venue: string, due: number, gold: number) {
    const i = this.data.rides.findIndex((r) => r.venue === venue && r.due === due);
    if (i < 0) return;
    const [row] = this.data.rides.splice(i, 1);
    const voyage = this.voyage(row.departure);
    if (voyage) {
      voyage.ride += gold;
      voyage.pending--;
    }
  }
  payRoom(due: number) {
    const i = this.data.rooms.findIndex((r) => r.due === due);
    if (i < 0) return;
    const [row] = this.data.rooms.splice(i, 1);
    const voyage = this.voyage(row.departure);
    if (voyage) {
      voyage.resort += PARK_RESORT.ticketGold;
      voyage.pending--;
    }
  }
  private close(g: Guest) {
    const d = this.data;
    const f = d[g.online ? 'online' : 'offline'];
    f.settled++;
    closeViewing(d.viewing, g);
    const history = g.online ? d.tourOnline : d.tourOffline;
    history.push([
      g.start,
      g.id || g.base,
      g.arrived ? Math.round((g.at - g.start) / 1000) : -1,
      Number(!!(g.seen.length || g.evidence?.laterVisible)),
    ]);
    if (history.length > 100) history.shift();
    const key = g.tourZone ?? this.tourZone.get(g.id || g.base);
    const zone = key && d.tourZones[key];
    if (zone) {
      const samples = g.online ? zone.online : zone.offline;
      const [at, , seconds, seen] = history[history.length - 1];
      samples.push([at, seconds, seen]);
      if (samples.length > 100) samples.shift();
    }
    if (g.program && g.program.version === d.shows.version) {
      const p = g.program;
      add(d.shows.closed, p.id);
      if (
        g.arrived &&
        !g.interrupted &&
        g.id === p.id &&
        (p.species ? g.seen.includes(p.species) : g.seen.length)
      ) {
        add(d.shows.seen, p.id);
      } else if (p.departure === d.shows.departure && !d.shows.misses.includes(p.id))
        d.shows.misses.push(p.id);
    }
    if (g.familyRequested) {
      d.pairs++;
      if (g.extra?.family && g.extra.done) d.paired++;
    }
    if (!g.arrived) f.missed++;
    else f.arrived++;
    const voyage = this.voyage(g.departAt);
    if (voyage) voyage.closed++;
    if (g.layout !== d.layout || !g.weights || !g.probabilities) return;
    const comparisons = g.probabilities.filter((n) => n > 0).length >= 2;
    this.list.forEach((x, i) => {
      if (this.manual.has(x.id)) return;
      firstChoice(
        (g.online ? d.windows : d.offlineWindows)[x.id],
        g.end,
        g.weights![i],
        g.probabilities![i] > 0,
        comparisons ? g.probabilities![i] : undefined,
        g.id === x.id,
        !g.arrived,
        !!g.active,
      );
    });
  }
  advance(now: number) {
    if (now < this.nextEvent) return;
    const d = this.data;
    let due = Infinity;
    this.byExhibit.clear();
    d.current = d.current.filter((g) => {
      const x = this.courses.get(g.id);
      if (!g.interrupted && x && g.id && !g.missed) {
        if (!g.arrived && g.at <= now) {
          g.arrived = true;
          add(d.arrivalsByExhibit, g.id);
          if (x.multi) d.multiSide = true;
          if (x.carnivore) d.secured = true;
          if (g.bus !== undefined) d.boardings++;
          else d.walks++;
          observe(d.first, g.at - g.start);
        }
        if (!g.arrived) due = Math.min(due, g.at);
        if (!g.sight && g.at + viewingMs <= now) {
          g.sight = true;
          g.seen =
            g.point === x.point ? x.seen : (x.stops.find((s) => s.key === g.point)?.seen ?? []);
          for (const species of g.seen) add(d.sightings, species);
          if (!g.seen.length) add(d.obscured, g.id);
        }
        if (!g.sight) due = Math.min(due, g.at + viewingMs);
        for (const stop of [g.extra, g.lastStop])
          if (stop && !stop.done) {
            if (stop.at + viewingMs <= now) {
              stop.done = true;
              if (!stop.family) d.extra++;
              const y = this.courses.get(stop.id);
              if (y) {
                const seen =
                  stop.point === y.point
                    ? y.seen
                    : (y.stops.find((s) => s.key === stop.point)?.seen ?? []);
                if (g.evidence && seen.length) g.evidence.laterVisible = true;
                for (const id of seen) if (!g.seen.includes(id)) add(d.sightings, id);
              }
            } else due = Math.min(due, stop.at + viewingMs);
          }
      }
      if (g.checkIn !== undefined && !g.followed) {
        if (g.checkIn <= now) {
          d.checkedIn++;
          g.followed = true;
        } else due = Math.min(due, g.checkIn);
      }
      if (g.end <= now) {
        this.close(g);
        return false;
      }
      this.index(g);
      due = Math.min(due, g.end);
      return true;
    });
    this.nextEvent = due;
    // Rides cancelled by a closure cannot later be attributed to a future sale.
    if (now > this.age + 60000) {
      this.age = now;
      for (const r of [...d.rides]) if (r.due < now - 60000) this.payRide(r.venue!, r.due, 0);
    }
  }
  private free(course: Course, at: number, duration = viewingMs) {
    let remaining = course.seats;
    for (const g of this.byExhibit.get(course.id) ?? []) {
      if (g.interrupted || g.missed) continue;
      if (g.id === course.id && g.at < at + duration && at < g.leave) remaining--;
      if (g.extra?.id === course.id && g.extra.at < at + duration && at < g.extra.at + viewingMs)
        remaining--;
      if (
        g.lastStop?.id === course.id &&
        g.lastStop.at < at + duration &&
        at < g.lastStop.at + viewingMs
      )
        remaining--;
    }
    return Math.max(0, remaining);
  }
  private more(g: Guest, c: Course, until: number, back: (point: string) => number) {
    const d = this.data;
    const extra = (id: string, version: string, point: string, family: boolean) => {
      const at = g.leave + this.graph(g.point, point);
      if (at + viewingMs + back(point) > until || !this.free(this.courses.get(id)!, at))
        return false;
      g.extra = { id, version, point, at, family };
      return true;
    };
    if (this.plan.active.includes(36)) {
      const relative = this.list
        .filter((x) => !this.manual.has(x.id) && x.id !== g.id && findFamily(c, x) && x.seen.length)
        .sort((a, b) => this.graph(g.point, a.point) - this.graph(g.point, b.point))[0];
      if (relative) {
        g.familyRequested = true;
        if (extra(relative.id, relative.version, relative.point, true)) return;
      }
    }
    const program = this.programs.find((p) => p.primary === g.id);
    if (program && this.gate && !this.manual.has(g.id)) {
      const follow = (id?: string) =>
        id && !this.manual.has(id) ? this.courses.get(id) : undefined;
      const to =
        program.leader === 'mira' && program.level >= 40
          ? follow(program.third)
          : program.leader === 'sora' && program.level >= 30 && g.program?.id === g.id
            ? follow(program.secondary)
            : undefined;
      if (to && to.seen.length && to.id !== g.id) {
        const second =
          program.leader === 'mira' && program.level >= 50 && !program.closed
            ? c.stops.find((s) => s.key !== g.point && s.seen.length && s.face !== c.face)
            : undefined;
        const via = second ? g.leave + this.graph(g.point, second.key) : g.leave;
        const arrival =
          via + (second ? viewingMs : 0) + this.graph(second?.key ?? g.point, to.point);
        const returnMs = Math.max(back(to.point), this.graph(to.point, this.gate));
        if (
          arrival + viewingMs + returnMs <= until &&
          this.free(to, arrival) &&
          (!second || this.free(c, via))
        ) {
          const destination = {
            id: to.id,
            point: to.point,
            at: arrival,
            version: to.version,
            family: false,
          };
          if (second) {
            g.extra = { id: c.id, point: second.key, at: via, version: c.version, family: false };
            g.lastStop = destination;
          } else g.extra = destination;
          return;
        }
      }
    }
    if (this.plan.active.includes(38)) {
      const points = c.stops.filter(
        (p) => p.face !== c.face && p.key !== g.point && p.seen.some((id) => c.seen.includes(id)),
      );
      points.sort((a, b) => this.graph(g.point, a.key) - this.graph(g.point, b.key));
      if (points.length && !points.some((p) => extra(c.id, c.version, p.key, false))) d.skips++;
    }
  }
  offer(
    ticket: number,
    now: number,
    life: number,
    base: string,
    destination: string,
    manual: boolean,
    info: Boarding,
  ) {
    this.advance(now);
    const d = this.data;
    const g = this.newTicket(ticket, now, life, info);
    const excluded = this.manual.has(base);
    if (excluded || this.manual.has(destination)) destination = base;
    const active = excluded ? [] : this.plan.active;
    const once =
      !excluded && !this.plan.paused && ticket <= (this.plan.throughTicket ?? -1)
        ? this.plan.once
        : undefined;
    const mode = once ?? active.find((id) => [5, 12, 13].includes(id));
    const shows = d.shows;
    const featured =
      this.sora && info.ferry && !once && (mode === 12 || mode === 5)
        ? this.programs.filter((p) => p.leader === 'sora' && p.since <= g.departAt)
        : [];
    if (featured.length && g.departAt > shows.departure) {
      shows.departure = g.departAt;
      shows.wave++;
      shows.retry = shows.misses;
      shows.misses = [];
    }
    const wave = Math.max(0, shows.wave - 1);
    const slots = featured.flatMap((p) => {
      const first = { id: p.primary, species: p.species, program: p };
      if (featured.length > 1 || p.mode === 'focus') return [first];
      const id = p.secondary ?? p.primary;
      return p.secondary || p.otherSpecies
        ? [first, { id, species: p.otherSpecies, program: p }]
        : [first];
    });
    // Four signs share three sailings. Alternate the third sailing's two
    // suggestions by seat number, never by number of settlement calls.
    const retried = slots.find(
      (s) => s.program.level >= 40 && s.program.retry && shows.retry.includes(s.id),
    );
    const index =
      slots.length === 4
        ? (wave % 3) + (wave % 3 === 2 ? Math.floor((g.seat ?? 0) / 2) % 2 : 0)
        : wave % Math.max(1, slots.length);
    const preferred = retried ?? slots[index];
    // A policy target outside the confirmed pair keeps full precedence.
    // When the target itself is a sign, card 12 may rotate its approved counterpart.
    const acceptsSigns =
      mode !== 12 || !this.plan.target || slots.some((s) => s.species === this.plan.target);
    const sign = acceptsSigns ? preferred : undefined;
    g.base = base;
    const toRoom = !!(g.room && active.includes(39) && this.resort);
    const back = (point: string) => (toRoom ? this.graph(point, this.resort!) : 0);
    const start = Math.max(now, info.ride?.finish ?? now);
    if (toRoom && this.gate) {
      const check = start + back(this.gate);
      if (check <= g.end) {
        g.checkIn = check;
        this.nextEvent = Math.min(this.nextEvent, check);
      }
    }
    const choices = this.list.map((c) => {
      const candidate = !this.manual.has(c.id);
      const { at, bus } = step(
        c,
        start,
        g.end - back(c.point),
        candidate ? active : [],
        (departure) => {
          let n = 0;
          for (const t of this.byExhibit.get(c.id) ?? [])
            if (t.bus === departure && c.id === t.id && !t.interrupted) n++;
          return n;
        },
      );
      let arrival = at,
        point = c.point,
        visible = c.seen.length > 0;
      const gallery =
        candidate && !manual
          ? this.programs.find((p) => p.leader === 'mira' && p.primary === c.id)
          : undefined;
      if (gallery && c.stops.length) {
        const stops = c.stops
          .filter((s) => s.seen.length)
          .sort((a, b) =>
            gallery.mode === 'forest'
              ? this.graph(c.point, b.key) - this.graph(c.point, a.key)
              : b.seen.length - a.seen.length ||
                this.graph(c.point, a.key) - this.graph(c.point, b.key),
          );
        const left =
          gallery.closed === 'right' ||
          (!gallery.closed && (ticket * 37) % 100 < (gallery.share ?? 50));
        const target = left
          ? stops[0]
          : (stops.find((s) => s.face !== stops[0]?.face) ?? stops.at(-1));
        if (target) {
          const reach = arrival + this.graph(point, target.key);
          if (reach + viewingMs + back(target.key) <= g.end) {
            arrival = reach;
            point = target.key;
            visible = true;
          } else if (gallery.closed) arrival = Infinity;
        }
      }
      if (
        candidate &&
        !manual &&
        base === destination &&
        mode === 12 &&
        sign?.id === c.id &&
        sign.species &&
        !c.seen.includes(sign.species)
      ) {
        const view = c.stops.find((s) => s.seen.includes(sign.species!));
        if (view) {
          const reach = arrival + this.graph(point, view.key);
          if (reach + viewingMs + back(view.key) <= g.end) {
            arrival = reach;
            point = view.key;
            visible = true;
          }
        }
      }
      if (candidate && this.sora && !visible && (mode === 12 || mode === 13)) {
        const other = c.stops
          .filter((s) => s.seen.length)
          .sort((a, b) => this.graph(c.point, a.key) - this.graph(c.point, b.key))[0];
        if (other) {
          arrival += this.graph(c.point, other.key);
          point = other.key;
          visible = true;
        }
      }
      const fits = arrival + viewingMs + back(point) <= g.end;
      const space = fits
        ? this.free(c, arrival, Math.min(15000, g.end - back(point) - arrival))
        : 0;
      return {
        c,
        at: arrival,
        point,
        bus,
        fits,
        space,
        feasible: candidate && fits && space > 0 && visible,
      };
    });
    const candidates = choices.filter((x) => x.feasible);
    const original = choices.find((x) => x.c.id === destination);
    const nearest = () =>
      candidates.reduce<typeof original>(
        (best, x) => (!best || x.at < best.at ? x : best),
        undefined,
      );
    let chosen = original;
    let rideRouted = false;
    const fixed = excluded || manual || base !== destination;
    if (!fixed && candidates.length) {
      // Every destination keeps its first guest and at least half its own
      // demand. A global modulo could redirect every follower of a rare animal.
      const compare = mode === 5 || mode === 12;
      if (compare) add(d.autonomy, base);
      const guide = compare && (!original?.feasible || d.autonomy[base] % 2 === 0);
      if (guide && mode === 5 && choices.length >= 2) chosen = nearest();
      else if (guide && mode === 12) {
        const selected =
          this.plan.target &&
          candidates.find((x) =>
            (x.point === x.c.point
              ? x.c.seen
              : x.c.stops.find((s) => s.key === x.point)?.seen
            )?.includes(this.plan.target!),
          );
        chosen =
          selected ||
          candidates.reduce((top, x) =>
            x.c.interest > top.c.interest || (x.c.interest === top.c.interest && x.at < top.at)
              ? x
              : top,
          );
      } else if (mode === 13) {
        const windows = g.online ? d.windows : d.offlineWindows;
        if (g.departAt !== d.lastDeparture) {
          d.lastDeparture = g.departAt;
          d.currentFeature = featuredId(windows, now) ?? '';
        }
        const id =
          once === 13
            ? Object.keys(windows)
                .filter(
                  (id) =>
                    ['low', 'direct', 'review'].includes(windows[id].status ?? '') &&
                    !!windows[id].last,
                )
                .sort((a, b) => ratio(windows[a].last!) - ratio(windows[b].last!))[0]
            : d.currentFeature;
        const alternate = candidates.find((x) => x.c.id === id);
        const w = windows[id];
        if (alternate && w && (w.quota > 0 || once === 13) && alternate !== original) {
          chosen = alternate;
          d.featured++;
          w.lastAt = now;
          if (!once) w.quota--;
        }
      }
      if (!chosen?.feasible && (active.includes(44) || (active.includes(25) && !chosen?.fits))) {
        chosen = nearest();
        d.restrained++;
      }
      if (guide && sign && !this.manual.has(sign.id) && g.departAt === shows.departure) {
        const candidate = candidates.find((x) => x.c.id === sign.id);
        const visible =
          candidate?.point === candidate?.c.point
            ? candidate?.c.seen
            : candidate?.c.stops.find((s) => s.key === candidate.point)?.seen;
        // Card 05 only breaks equal arrival times.
        const allowed = mode === 5 ? candidate?.at === chosen?.at : mode === 12;
        if (allowed) {
          g.program = {
            id: sign.id,
            species: sign.species,
            departure: g.departAt,
            version: shows.version,
          };
          if (candidate && (!sign.species || visible?.includes(sign.species))) chosen = candidate;
        }
      }
      // Only #38's existing requests may adapt the first stop. Preserve fixed
      // courses, family/sign programs and each exhibit's independent demand.
      const schedule = this.rideSchedule;
      if (schedule && active.includes(38) && !once && !active.includes(36) && (!mode || guide)) {
        // #05/#12 keep their own alternating rule. With #38 alone each
        // diversion needs two natural choices, so even rare stops retain half.
        if (!mode) add(d.autonomy, base);
        const preview = schedule.previewAfterVisit(ticket, now);
        if (preview && (guide || d.autonomy[base] >= 2)) {
          const fitsRide = (x: (typeof candidates)[number]) =>
            preview((v) => this.rideWindow(g, v.buildingId, x.point, x.at + 15000));
          if (!chosen?.feasible || !fitsRide(chosen)) {
            const target = mode === 12 && this.plan.target;
            const alternatives = candidates.filter(
              (x) =>
                (!target || !chosen?.c.seen.includes(target) || x.c.seen.includes(target)) &&
                fitsRide(x),
            );
            const next = alternatives.sort((a, b) =>
              mode === 12 ? b.c.interest - a.c.interest || a.at - b.at : a.at - b.at,
            )[0];
            if (next) {
              chosen = next;
              rideRouted = true;
              if (!mode) d.autonomy[base] -= 2;
            }
          }
        }
      }
      const after = info.ride && this.rideProgram.get(info.ride.id);
      if (after?.secondary && !mode && this.gate) {
        const point = this.venues.get(after.primary);
        const next = candidates.find((x) => x.c.id === after.secondary);
        if (point && next) {
          const at = start + this.graph(point, next.point);
          if (
            at + viewingMs + Math.max(back(next.point), this.graph(next.point, this.gate)) <=
              g.end &&
            this.free(next.c, at, 15000)
          )
            chosen = { ...next, at, bus: undefined };
        }
      }
    }
    if (
      !excluded &&
      !manual &&
      !once &&
      !rideRouted &&
      mode !== 5 &&
      mode !== 12 &&
      this.list.length > 1
    ) {
      const possible = this.list.reduce((n, x) => n + (this.manual.has(x.id) ? 0 : x.weight), 0);
      g.weights = this.list.map((x) =>
        this.manual.has(x.id) || !possible ? 0 : x.weight / possible,
      );
      const mass = candidates.reduce((sum, x) => sum + x.c.weight, 0);
      g.probabilities = choices.map((x) => (x.feasible && mass ? x.c.weight / mass : 0));
      g.active = mode === 13;
    }
    // The trial only lasts ten admissions. Do not mix those tickets into the
    // regular comparison, or attribute an older in-flight ticket to a new plan.
    if (!once) {
      g.evidence = { generation: d.viewing.generation };
      if (chosen?.fits && !chosen.space) g.evidence.noSeat = true;
      if (chosen && chosen !== original && original?.feasible) g.evidence.couldStay = true;
    }
    g.tourZone = this.tourZone.get(chosen?.fits && chosen.space ? chosen.c.id : base);
    if (!chosen?.fits || !chosen.space) {
      d.blocked++;
      if (toRoom) d.skips++;
      g.missed = true;
      return g;
    }
    g.id = chosen.c.id;
    g.point = chosen.point;
    g.version = chosen.c.version;
    g.at = chosen.at;
    g.bus = chosen.bus;
    if (g.bus !== undefined) d.bookedBus++;
    g.leave = Math.min(g.end - back(g.point), g.at + 15000);
    if (g.id !== destination) {
      d.routed++;
      g.option = rideRouted ? 38 : mode;
    }
    if (!excluded) this.more(g, chosen.c, g.end, back);
    const last = g.lastStop ?? g.extra;
    if (toRoom) g.checkIn = last ? last.at + viewingMs + back(last.point) : g.leave + back(g.point);
    this.index(g);
    this.nextEvent = Math.min(this.nextEvent, g.at);
    return g;
  }
  private rideWindow(g: Guest, id: string | undefined, from: string, leave: number) {
    const back = g.room && this.plan.active.includes(39) ? this.resort : this.gate;
    const point = id && !this.manual.has(id) && this.venues.get(id);
    if (point && back)
      return {
        earliest: leave + this.graph(from, point),
        latest: g.end - this.graph(point, back),
      };
  }
  followRide(g: Guest, rides: ParkRideSettlement) {
    if (this.manual.has(g.base) || g.extra?.family || !this.gate || !g.id) return;
    const back = g.room && this.plan.active.includes(39) ? this.resort : this.gate;
    if (!back) return;
    let considered = false;
    const slot = rides.offerToPaidVisitor(
      g.ticket,
      g.start,
      (g.end - g.start) / 1000,
      (station) => {
        const window = this.rideWindow(g, station.buildingId, g.point, g.leave);
        if (window) considered = true;
        return window;
      },
    );
    if (!considered) return;
    this.data.rideRequests++;
    if (!slot) return;
    delete g.extra;
    delete g.lastStop;
    g.afterRide = true;
    this.data.rideBookings++;
    this.voyage(g.departAt)!.pending++;
    this.data.rides.push({
      departure: g.departAt,
      ticket: g.ticket,
      due: slot.finish,
      venue: slot.id,
    });
    const point = 'buildingId' in slot && slot.buildingId && this.venues.get(slot.buildingId);
    if (point) {
      this.followStop(g, point, slot.finish);
      const id = this.rideProgram.get(slot.id)?.secondary;
      const next = id && !this.manual.has(id) ? this.courses.get(id) : undefined;
      if (next && next.seen.length) {
        const arrival = slot.finish + this.graph(point, next.point);
        if (
          arrival + viewingMs + this.graph(next.point, back) <= g.end &&
          this.free(next, arrival)
        ) {
          g.extra = {
            id: next.id,
            at: arrival,
            point: next.point,
            version: next.version,
            family: false,
          };
          this.followStop(g, next.point, arrival + viewingMs);
          const booked = this.byExhibit.get(next.id) ?? [];
          if (!booked.includes(g)) this.byExhibit.set(next.id, [...booked, g]);
        }
      }
    }
  }
  nextSnack() {
    return this.data.current.reduce<Guest | undefined>(
      (earliest, g) =>
        g.snack !== undefined && g.snack < (earliest?.snack ?? Infinity) ? g : earliest,
      undefined,
    );
  }
  bookSnack(g: Guest, route: IceCreamRoute, shop: ParkIceCreamSettlement) {
    const point = route.path.at(-1);
    if (!point || !this.canEat(g, tileId(point), 25000)) {
      this.data.snackMissed++;
      return false;
    }
    const at = g.leave + this.graph(g.point, tileId(point));
    const reserved = this.data.current.filter(
      (other) =>
        other.stall === route.buildingId &&
        !other.interrupted &&
        other.snack !== undefined &&
        other.snack < at + 25000 &&
        other.snack + 25000 > at,
    ).length;
    if (reserved >= shop.freeSeats(route, at)) {
      this.data.snackMissed++;
      return false;
    }
    g.stall = route.buildingId;
    g.snack = at;
    this.followStop(g, tileId(point), g.snack + 25000);
    return true;
  }
  followStop(g: Guest, point: string, leaves: number) {
    if (g.checkIn !== undefined && this.resort) g.checkIn = leaves + this.graph(point, this.resort);
  }
  supplySnack(
    g: Guest,
    now: number,
    route: IceCreamRoute | undefined,
    shop: ParkIceCreamSettlement,
    gold: number,
  ) {
    const valid =
      !g.interrupted && g.snack !== undefined && g.snack >= now - 0.001 && g.end >= now + 25000;
    delete g.snack;
    const cost = valid && route && g.stall === route.buildingId ? shop.serve(route, now, gold) : 0;
    if (cost) this.snack(g, cost);
    else this.data.snackMissed++;
    return cost;
  }
  snack(g: Guest, cost: number) {
    const trip = this.voyage(g.departAt);
    if (trip) trip.shop += cost;
    this.data.snackServed++;
  }
  canEat(g: Guest, point: string, service: number) {
    if (!g.id || g.extra || g.missed || g.interrupted) return false;
    const due = g.leave + this.graph(g.point, point) + service;
    const back = g.room && this.plan.active.includes(39) ? this.resort : this.gate;
    return !!back && due + this.graph(point, back) <= g.end;
  }
  facilityTimetable(g: Guest, choices: GuestFacilityStop[]) {
    const slots = new Map<string, number>();
    for (const s of choices)
      if (this.canEat(g, s.tile, 12000))
        slots.set(s.building, g.leave + this.graph(g.point, s.tile));
    return slots;
  }
}
