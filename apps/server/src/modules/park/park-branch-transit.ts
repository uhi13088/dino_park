import { TrafficLedger } from './policy-traffic-ledger';
import { getParkEntranceStats } from '@dino-park/game-data';
import {
  PARK_BRANCH,
  PARK_ADMISSION,
  branchRoundTripSeconds,
  branchMinimumRiders,
  getOfflineAdmissionRate,
} from '@dino-park/shared';
import type { BranchState } from './park-branch-state';
import type { branchExhibits } from './park-branch-exhibits';
import type { admissionSnapshot } from './park-admission.logic';

type Exhibits = ReturnType<typeof branchExhibits>;
type Forecast = ReturnType<typeof admissionSnapshot>;
const EPS = 0.001;
const serviceMs = 60000 / getParkEntranceStats(1).capacity;

// Use one arrival budget. A second park can serve unmet demand but cannot
// multiply boats, the offline minimum, or the number of people on one boat.
export function splitTraffic(
  main: Forecast,
  site: BranchState,
  exhibits: Exhibits,
  level: number,
  online: boolean,
) {
  const seats = site.vehicle ? PARK_BRANCH.vehicles[site.vehicle].seats : 0;
  // Apply the island's offline demand reduction BEFORE filling vehicles.
  // Applying it to the seat limit would send almost empty buses even when
  // there is a queue at the pier. It is still applied exactly once per island.
  const localDemand = Math.min(
    exhibits.demandPerMinute,
    (exhibits.capacity * 60) / main.visitSeconds,
    getParkEntranceStats(1).capacity,
  );
  const fleet = (seats * 60) / branchRoundTripSeconds(site.road.length);
  const totalDemand = main.visitorsPerMinute + localDemand;
  const island = Math.min(main.harbor.visitorsPerMinute, totalDemand);
  const total = online ? island : getOfflineAdmissionRate(island, level, false, main.offlineBoost);
  const local = totalDemand ? Math.min(fleet, (total * localDemand) / totalDemand) : 0;
  const forecast = Math.min(
    main.harbor.visitorsPerMinute,
    main.visitorsPerMinute + Math.min(fleet, localDemand),
  );
  // Never redirect unserved branch customers into main-park sales. Only
  // compete for seats when the shared ferry itself is the bottleneck.
  const base = online
    ? main.visitorsPerMinute
    : getOfflineAdmissionRate(main.visitorsPerMinute, level, false, main.offlineBoost);
  return { forecast, main: Math.min(base, total - local), local };
}

export function suspendRoute(b: BranchState, now: number) {
  // An interrupted trip cannot complete a sighting on a later reopening.
  if (b.traffic?.current.length) {
    const ledger = new TrafficLedger(b, null, now);
    for (const ticket of ledger.data.current) {
      ticket.interrupted = true;
      ticket.end = now;
      delete ticket.weights;
    }
    ledger.advance(Infinity);
    b.traffic = ledger.data;
  }
  b.waiting = 0;
  b.landing = null;
  b.allowance = 0;
  b.guests = b.guests.filter((g) => g.returnAt > now);
  for (const guest of b.guests) {
    if (!guest.paid) guest.enterAt = 0;
    delete guest.visitAt;
  }
}

// One vehicle, with reserved return seats. The outbound fee also covers
// collecting the party if the park closes or the vault fills during its visit.
export class BranchTransit {
  private readonly vehicle;
  private readonly round;
  private readonly half;
  constructor(
    private readonly site: BranchState,
    private readonly exhibits: Exhibits,
    private readonly perMinute: number,
    private readonly visitSeconds: number,
    private readonly receipt: (amount: number) => void,
    private readonly visit: (id: string, species: string[], at: number) => void,
    private readonly ledger?: TrafficLedger,
  ) {
    this.vehicle = PARK_BRANCH.vehicles[site.vehicle!];
    this.round = branchRoundTripSeconds(site.road.length) * 1000;
    this.half = this.round / 2;
  }

  finishInterval(now: number) {
    this.ledger?.advance(now);
  }

  reserve = (at: number, period: number, available: number) => {
    const b = this.site;
    if (b.landing) return 0;
    const quota = b.allowance + (this.perMinute * period) / 60000;
    const n = Math.min(available, Math.floor(quota), this.vehicle.seats * 2 - b.waiting);
    b.allowance = quota - Math.floor(quota);
    if (n > 0) b.landing = { at, count: n };
    return n;
  };

  private occupied(now: number) {
    return this.site.guests.filter((g) => g.leavesAt > now && g.enterAt > 0).length;
  }

  private canDepart(now: number, gold: number, room: boolean) {
    const minimum = branchMinimumRiders(this.vehicle.goldPerTrip);
    return (
      room &&
      gold >= this.vehicle.goldPerTrip &&
      Math.min(this.site.waiting, this.exhibits.capacity - this.occupied(now)) >= minimum
    );
  }

  nextAt(now: number, gold: number, room: boolean) {
    const b = this.site;
    let next = b.landing?.at ?? Infinity;
    if (this.canDepart(now, gold, room)) next = Math.min(next, b.nextDeparture ?? now);
    for (const g of b.guests) {
      if (!g.paid && g.enterAt > 0) next = Math.min(next, g.enterAt);
      if (g.visitAt !== undefined) next = Math.min(next, g.visitAt);
      if (g.leavesAt > now + EPS) next = Math.min(next, g.leavesAt);
    }
    return next;
  }

  advance(now: number, gold: number, cap: number) {
    const b = this.site;
    const ledger = this.ledger;
    if (b.landing && b.landing.at <= now + EPS) {
      b.waiting += b.landing.count;
      b.landing = null;
    }
    const price = PARK_ADMISSION.ticketPrice;
    const ids = this.exhibits.exhibitIds;
    b.guests = b.guests.filter((g) => g.returnAt > now + EPS);
    for (const g of b.guests) {
      if (!g.paid && g.enterAt > 0 && g.enterAt <= now + EPS) {
        if (gold + price > cap || !ids.length || this.occupied(now) > this.exhibits.capacity) {
          g.enterAt = 0;
          continue;
        }
        g.paid = true;
        if (ledger) {
          // A reserved return seat is the hard deadline. The branch keeps its own
          // ticket numbers, interests, observation windows and vehicle trips.
          const ticket = b.totalVisitors + 1;
          const base = ledger.branchDestination(ticket, ids);
          const visit = ledger.offer(
            ticket,
            g.enterAt,
            (g.leavesAt - g.enterAt) / 1000,
            base,
            base,
            false,
            {
              price,
              online: g.enterAt < ledger.onlineUntil,
              ferry: { departAt: g.departure ?? g.enterAt, gateAt: g.enterAt, seat: ticket },
            },
          );
          g.policyTicket = ticket;
          if (visit.id) {
            g.exhibit = visit.id;
            g.visitAt = visit.at;
          }
        } else {
          const id = ids[b.totalVisitors % ids.length];
          g.exhibit = id;
          const arrival = g.enterAt + this.exhibits.walkSeconds[id] * 1000;
          if (arrival < g.leavesAt) g.visitAt = arrival;
        }
        this.receipt(price);
        gold += price;
        b.totalVisitors++;
        b.admissionGold += price;
      }
      if (g.visitAt !== undefined && g.visitAt <= now + EPS) {
        const id = g.exhibit!;
        const record = ledger?.data.current.find((t) => t.ticket === g.policyTicket);
        if ((!g.policyTicket || (record && !record.interrupted)) && ids.includes(id))
          this.visit(id, this.exhibits.speciesByExhibit[id], g.visitAt);
        delete g.visitAt;
      }
    }
    ledger?.advance(now);
    // Stay on the same timetable while return seats are outstanding.
    if (b.guests.length && b.nextDeparture !== null && b.nextDeparture < now - EPS)
      b.nextDeparture += Math.ceil((now - b.nextDeparture - EPS) / this.round) * this.round;
    if ((b.nextDeparture ?? now) > now + EPS || !this.canDepart(now, gold, gold + price <= cap))
      return;
    const count = Math.min(
      b.waiting,
      this.vehicle.seats,
      this.exhibits.capacity - this.occupied(now),
    );
    b.waiting -= count;
    b.lastDeparture = now;
    b.nextDeparture = now + this.round;
    const fee = this.vehicle.goldPerTrip;
    this.receipt(-fee);
    b.operatingGold += fee;
    // The bus can be back at the pier before the last customer finishes at
    // the booth. Queue the next group behind them without shifting the bus.
    let enterAt = now + this.half;
    const reserved = new Map<number, number>();
    for (const g of b.guests) {
      enterAt = Math.max(enterAt, g.enterAt);
      reserved.set(g.returnAt, (reserved.get(g.returnAt) ?? 0) + 1);
    }
    for (let i = 0; i < count; i++) {
      enterAt += serviceMs;
      const leavesAt = enterAt + this.visitSeconds * 1000;
      let returnAt = now + (1 + Math.ceil((leavesAt - now - this.half) / this.round)) * this.round;
      while ((reserved.get(returnAt) ?? 0) >= this.vehicle.seats) returnAt += this.round;
      reserved.set(returnAt, (reserved.get(returnAt) ?? 0) + 1);
      b.guests.push({ enterAt, leavesAt, returnAt, paid: false, departure: now });
    }
  }
}
