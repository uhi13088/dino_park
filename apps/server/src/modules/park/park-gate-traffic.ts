import {
  PARK_ADMISSION,
  PARK_HARBOR,
  type ParkGateTraffic,
  type ParkGateVisit,
  type ParkHarborResponse,
  type ParkVoyage,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { harborRecord, readFirstSailing } from './park-harbor.logic';

const WALK_TO_GATE_MS = PARK_HARBOR.openingTravelSeconds * 1000;
const TIME_EPSILON = 0.001;
type Manifest = {
  nextAt: number;
  nextShip: number;
  voyages: ParkVoyage[];
  visits: ParkGateVisit[];
};

function readManifest(state: Prisma.JsonValue): Manifest | undefined {
  const gate = harborRecord(state).gate;
  if (!gate || typeof gate !== 'object' || Array.isArray(gate)) return;
  const value = gate as Partial<Manifest>;
  if (
    !Number.isSafeInteger(value.nextAt) ||
    !Number.isInteger(value.nextShip) ||
    !Array.isArray(value.voyages) ||
    !Array.isArray(value.visits)
  )
    return;
  if (
    !value.voyages.every(
      (v) =>
        v &&
        Number.isSafeInteger(v.departAt) &&
        Number.isInteger(v.ship) &&
        Number.isInteger(v.intervalMs) &&
        v.intervalMs > 0 &&
        Number.isInteger(v.count) &&
        v.count > 0 &&
        v.count <= PARK_HARBOR.levels[3].seatsPerShip &&
        Number.isInteger(v.processed) &&
        v.processed >= 0 &&
        v.processed <= v.count,
    )
  )
    return;
  if (
    !value.visits.every(
      (v) =>
        v &&
        Number.isFinite(v.enteredAt) &&
        Number.isFinite(v.leavesAt) &&
        Number.isFinite(v.departAt) &&
        Number.isFinite(v.seat),
    )
  )
    return;
  return value as Manifest;
}

function readyAt(v: ParkVoyage) {
  return v.departAt + WALK_TO_GATE_MS + v.processed * v.intervalMs;
}

// The manifest identifies people, never money. Occupancy and receipts continue to
// belong to the park ledger. Retain only active guests and the walk back to the pier.
export class ParkGateQueue {
  private readonly data: Manifest;

  constructor(state: Prisma.JsonValue, from: number, departures: number[]) {
    const saved = readManifest(state);
    const visits = new Map<number, ParkGateVisit>();
    const returning: ParkGateVisit[] = [];
    for (const visit of saved?.visits ?? []) {
      if (visit.leavesAt > from) visits.set(visit.leavesAt, visit);
      else if (visit.leavesAt + PARK_HARBOR.returnWalkMs > from) returning.push(visit);
    }
    // Pre-manifest saves already have paid guests. Recover their remaining stays
    // without selling those tickets again. The first scheduled boat is at the pier.
    const active = departures
      .filter((t) => t > from)
      .map(
        (leavesAt) =>
          visits.get(leavesAt) ?? {
            departAt: 0,
            seat: leavesAt,
            enteredAt: leavesAt - PARK_ADMISSION.visitSeconds * 1000,
            leavesAt,
            price: PARK_ADMISSION.ticketPrice,
          },
      );
    this.data = {
      nextAt: saved?.nextAt ?? readFirstSailing(state, from) ?? from - WALK_TO_GATE_MS,
      nextShip: saved?.nextShip ?? 0,
      voyages: (saved?.voyages ?? []).map((v) => ({ ...v })),
      visits: [...returning, ...active],
    };
  }

  private compact(now: number) {
    this.data.visits = this.data.visits.filter((v) => v.leavesAt + PARK_HARBOR.returnWalkMs > now);
    this.data.voyages = this.data.voyages.filter(
      (v) => v.processed < v.count || v.departAt + PARK_HARBOR.roundTripSeconds * 1000 > now,
    );
  }

  reset(at: number) {
    this.data.voyages = [];
    this.data.nextShip = 0;
    this.data.nextAt = at;
  }

  dispatch(
    now: number,
    harbor: ParkHarborResponse,
    forecast: number,
    reserve?: (landingAt: number, period: number, seats: number) => number,
  ) {
    const d = this.data;
    if (forecast <= 0 || d.nextAt > now + TIME_EPSILON) return;
    this.compact(now);
    const period = (harbor.roundTripSeconds * 1000) / harbor.shipCount;
    // Restart from the current time after a service pause. Do not backfill
    // cancelled crossings. Legacy saves may have one voyage already at the gate.
    const departAt = d.nextAt + WALK_TO_GATE_MS < now - TIME_EPSILON ? Math.round(now) : d.nextAt;
    const outstanding = d.voyages.reduce((n, v) => n + v.count - v.processed, 0);
    // Do not send a second boatload into a full queue. Include people still
    // walking when the next sailing starts, even with a two-ship service.
    const passengers = Math.min(
      harbor.seatsPerShip,
      Math.ceil((forecast * period) / 60000),
      Math.ceil((forecast * (period + WALK_TO_GATE_MS)) / 60000) + 1 - outstanding,
    );
    // Split the single manifest before the main queue sees any of these passengers.
    const reserved =
      passengers > 0 ? (reserve?.(departAt + PARK_HARBOR.landingMs, period, passengers) ?? 0) : 0;
    const count = passengers - reserved;
    if (count > 0) {
      d.voyages.push({
        departAt,
        ship: d.nextShip,
        count,
        processed: 0,
        intervalMs: Math.min(600, Math.floor(45000 / count)),
      });
    }
    d.nextShip = (d.nextShip + 1) % harbor.shipCount;
    d.nextAt = departAt + period;
  }

  nextDepartureAt(now: number) {
    return Math.max(now, this.data.nextAt);
  }

  private head() {
    return this.data.voyages.find((v) => v.processed < v.count);
  }

  ready(now: number) {
    const first = this.head();
    return !!first && readyAt(first) <= now + TIME_EPSILON;
  }

  nextChangeAt(now: number) {
    const first = this.head();
    const reachesGate = first ? readyAt(first) : Infinity;
    return Math.min(this.data.nextAt, reachesGate > now + TIME_EPSILON ? reachesGate : Infinity);
  }

  admit(enteredAt: number, leavesAt: number, price: number) {
    const first = this.head();
    if (!first || readyAt(first) > enteredAt + TIME_EPSILON)
      throw new Error('Missing gate passenger');
    const gateAt = readyAt(first);
    this.data.visits.push({
      departAt: first.departAt,
      seat: first.processed++,
      enteredAt,
      leavesAt,
      price,
    });
    return { departAt: first.departAt, gateAt, seat: first.processed - 1 };
  }

  save(state: Prisma.JsonValue, now: number): Prisma.InputJsonObject {
    this.compact(now);
    return { ...harborRecord(state), gate: this.data as unknown as Prisma.InputJsonObject };
  }

  snapshot(at: number, rate: number, progress: number, vacancyAt: number): ParkGateTraffic {
    this.compact(at);
    const { voyages, visits, nextAt } = this.data;
    let waiting = 0;
    let approaching = 0;
    for (const v of voyages) {
      const arrived = Math.max(
        v.processed,
        Math.min(v.count, 1 + Math.floor((at - v.departAt - WALK_TO_GATE_MS) / v.intervalMs)),
      );
      waiting += arrived - v.processed;
      approaching += v.count - arrived;
    }
    const first = this.head();
    const serviceAt = Math.max(at, first ? readyAt(first) : nextAt + WALK_TO_GATE_MS);
    const nextTicketAt =
      rate > 0 && Number.isFinite(vacancyAt)
        ? Math.ceil(Math.max(vacancyAt, serviceAt + ((1 - progress) * 60000) / rate))
        : null;
    return { at, voyages, visits, waiting, approaching, nextTicketAt };
  }
}
