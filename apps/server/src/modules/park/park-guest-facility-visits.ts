// Destinations are on an operating exhibit itinerary. Each stop belongs to one paid ticket.
export interface GuestFacilityStop {
  building: string;
  type: string;
  rank: number;
  tile: string;
  distance: number;
  seats: number;
  district?: string;
}
interface GuestTrip {
  building: string;
  rank: number;
  tile: string;
  ticket: number;
  arrives: number;
  leaves: number;
  seated: boolean;
}
export interface FacilityUse {
  kind: 'facility-use';
  building: string;
  type: string;
  rank: number;
  ticket: number;
  at: number;
}

export class GuestFacilityVisits {
  private trips: GuestTrip[];
  readonly uses = new Map<string, FacilityUse>();
  changed = false;

  constructor(
    saved: unknown,
    readonly turns = { eligible: 0, cursor: 0 },
    private readonly served?: (use: FacilityUse, stop: GuestFacilityStop) => void,
  ) {
    this.trips = Array.isArray(saved) ? saved.map((trip) => ({ ...trip })) : [];
  }

  advance(stops: ReadonlyMap<string, GuestFacilityStop>, at: number) {
    this.trips = this.trips.filter((trip) => {
      const stop = stops.get(trip.building);
      if (!stop || stop.rank !== trip.rank || stop.tile !== trip.tile) {
        this.changed = true;
        return false;
      }
      if (!trip.seated && trip.arrives <= at) {
        trip.seated = true;
        this.changed = true;
        this.served?.(
          {
            kind: 'facility-use',
            building: stop.building,
            type: stop.type,
            rank: stop.rank,
            ticket: trip.ticket,
            at: trip.arrives,
          },
          stop,
        );
        const key = stop.building + ':' + stop.rank;
        if (!this.uses.has(key))
          this.uses.set(key, {
            kind: 'facility-use',
            building: stop.building,
            type: stop.type,
            rank: stop.rank,
            ticket: trip.ticket,
            at: trip.arrives,
          });
      }
      if (trip.leaves > at) return true;
      this.changed = true;
      return false;
    });
  }

  offer(
    choices: readonly GuestFacilityStop[],
    ticket: number,
    at: number,
    visitSeconds: number,
    timetable?: ReadonlyMap<string, number>,
  ) {
    if (!choices.length) return;
    this.turns.eligible = (this.turns.eligible + 1) % 4;
    if (this.turns.eligible) return;
    for (let i = 0; i < choices.length; i++) {
      const index = (this.turns.cursor + i) % choices.length;
      const stop = choices[index];
      const arrives = timetable ? timetable.get(stop.building) : at + (1 + stop.distance) * 2000;
      if (arrives === undefined) continue;
      const leaves = arrives + 12000;
      if (
        leaves > at + visitSeconds * 1000 ||
        this.trips.filter(
          (trip) =>
            trip.building === stop.building && trip.leaves > arrives && trip.arrives < leaves,
        ).length >= stop.seats
      )
        continue;
      this.trips.push({
        building: stop.building,
        rank: stop.rank,
        tile: stop.tile,
        ticket,
        arrives,
        leaves,
        seated: false,
      });
      this.changed = true;
      this.turns.cursor = (index + 1) % choices.length;
      return { arrives, leaves, stop };
    }
  }

  save() {
    return this.trips;
  }
}
