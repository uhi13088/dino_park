import { PARK_DINOSAUR_RIDES } from '@dino-park/shared';

type SavedRide = {
  id: string;
  speciesId?: string;
  offlineThirds?: number;
  waitingUntil?: Date | null;
  waitingDinosaurId?: string | null;
  dinosaurId: string | null;
  nextAvailableAt: Date | null;
  pendingReadyAt: Date | null;
  pendingDinosaurId: string | null;
  pendingPrice: number | null;
};

type RideClock = {
  nextAvailableAt: number | null;
  pendingReadyAt: number | null;
  pendingDinosaurId: string | null;
  pendingPrice: number | null;
};

type RideState = RideClock & {
  waitingUntil: number | null;
  saved: SavedRide;
  price: number | undefined;
  thirds: number;
  riders: number;
  gold: number;
};

// Admission settlement also treats fractional-millisecond boundary events as simultaneous.
export const RIDE_EVENT_EPSILON_MS = 0.001;

function scheduleAsDate(at: number | null) {
  return at === null ? null : new Date(at);
}

function clearPending(ride: RideClock) {
  ride.pendingReadyAt = null;
  ride.pendingDinosaurId = null;
  ride.pendingPrice = null;
}

function takeClock(ride: SavedRide): RideClock {
  return {
    nextAvailableAt: ride.nextAvailableAt?.getTime() ?? null,
    pendingReadyAt: ride.pendingReadyAt?.getTime() ?? null,
    pendingDinosaurId: ride.pendingDinosaurId,
    pendingPrice: ride.pendingPrice,
  };
}

function clockChanged(ride: RideState) {
  const initial = takeClock(ride.saved);
  return (
    (ride.saved.waitingUntil?.getTime() ?? null) !== ride.waitingUntil ||
    initial.nextAvailableAt !== ride.nextAvailableAt ||
    initial.pendingReadyAt !== ride.pendingReadyAt ||
    initial.pendingDinosaurId !== ride.pendingDinosaurId ||
    initial.pendingPrice !== ride.pendingPrice
  );
}

export class ParkRideSettlement {
  private readonly rides: RideState[];
  private operating: RideState[] = [];

  constructor(
    savedRides: readonly SavedRide[],
    private readonly onlineUntil = Infinity,
  ) {
    this.rides = [...savedRides]
      .sort((a, b) => a.id.localeCompare(b.id, 'en'))
      .map((saved) => ({
        ...takeClock(saved),
        waitingUntil:
          saved.waitingDinosaurId === saved.dinosaurId
            ? (saved.waitingUntil?.getTime() ?? null)
            : null,
        saved,
        thirds: saved.offlineThirds ?? 0,
        riders: 0,
        gold: 0,
        price: undefined,
      }));
  }

  setOperatingVenuePrices(prices: ReadonlyMap<string, number>) {
    this.operating = this.rides.filter((ride) => {
      ride.price = prices.get(ride.saved.id);
      const isOperating = !!ride.saved.dinosaurId && (ride.price ?? 0) > 0;
      if (!isOperating) ride.waitingUntil = null;
      if (!isOperating || ride.pendingDinosaurId !== ride.saved.dinosaurId) clearPending(ride);
      return isOperating;
    });
  }

  nextCheckoutAt() {
    return this.operating.reduce(
      (next, ride) =>
        Math.min(
          next,
          ride.pendingReadyAt ?? Infinity,
          ride.waitingUntil !== null ? (ride.nextAvailableAt ?? Infinity) : Infinity,
        ),
      Infinity,
    );
  }

  hasPendingRide() {
    return this.rides.some((r) => r.pendingReadyAt !== null || r.waitingUntil !== null);
  }

  offerToPaidVisitor(admissionNumber: number, at: number, visitSeconds: number) {
    if (!this.operating.length || visitSeconds < PARK_DINOSAUR_RIDES.rideSeconds) return;
    const interested = Math.floor((admissionNumber * PARK_DINOSAUR_RIDES.interestPercent) / 100);
    if (
      interested === Math.floor(((admissionNumber - 1) * PARK_DINOSAUR_RIDES.interestPercent) / 100)
    )
      return;
    for (let i = 0; i < this.operating.length; i++) {
      const ride = this.operating[(interested - 1 + i) % this.operating.length];
      if (
        ride.waitingUntil !== null ||
        ride.pendingReadyAt !== null ||
        (ride.nextAvailableAt ?? 0) > at + RIDE_EVENT_EPSILON_MS
      )
        continue;

      // Store millisecond timestamps once so a resumed interval uses the exact same clock.
      ride.pendingReadyAt =
        Math.ceil(at - RIDE_EVENT_EPSILON_MS) + PARK_DINOSAUR_RIDES.rideSeconds * 1000;
      ride.nextAvailableAt = ride.pendingReadyAt + PARK_DINOSAUR_RIDES.restSeconds * 1000;
      ride.pendingDinosaurId = ride.saved.dinosaurId;
      ride.pendingPrice = ride.price!;
      return;
    }
    const ready = this.operating
      .filter(
        (r) =>
          r.waitingUntil === null &&
          r.nextAvailableAt !== null &&
          r.nextAvailableAt - at <= 60000 &&
          r.nextAvailableAt + PARK_DINOSAUR_RIDES.rideSeconds * 1000 <= at + visitSeconds * 1000,
      )
      .sort((a, b) => a.nextAvailableAt! - b.nextAvailableAt!)[0];
    if (ready) ready.waitingUntil = Math.floor(at + visitSeconds * 1000);
  }

  readonly paid: { species: string; at: number }[] = [];
  checkout(at: number, goldRoom: number) {
    let gold = 0;
    for (const ride of this.operating) {
      if (
        ride.waitingUntil !== null &&
        ride.nextAvailableAt !== null &&
        ride.nextAvailableAt <= at + RIDE_EVENT_EPSILON_MS &&
        ride.pendingReadyAt === null
      ) {
        const finish = ride.nextAvailableAt + PARK_DINOSAUR_RIDES.rideSeconds * 1000;
        if (finish <= ride.waitingUntil) {
          ride.pendingReadyAt = finish;
          ride.nextAvailableAt = finish + PARK_DINOSAUR_RIDES.restSeconds * 1000;
          ride.pendingPrice = ride.price!;
          ride.pendingDinosaurId = ride.saved.dinosaurId;
        }
        ride.waitingUntil = null;
      }
      if (ride.pendingReadyAt === null || ride.pendingReadyAt > at + RIDE_EVENT_EPSILON_MS)
        continue;
      // Use the scheduled checkout instant even when a later request settles it.
      const offline = ride.pendingReadyAt >= this.onlineUntil;
      const gross = ride.pendingPrice ?? 0;
      const due = ride.thirds + gross;
      const price = offline ? Math.floor(due / 3) : gross;
      clearPending(ride);
      if (price <= 0 || price > goldRoom - gold) continue;
      if (offline) ride.thirds = due % 3;
      ride.riders++;
      if (ride.saved.speciesId) this.paid.push({ species: ride.saved.speciesId, at });
      ride.gold += price;
      gold += price;
    }
    return gold;
  }

  updates() {
    return this.rides
      .filter((ride) => ride.riders > 0 || clockChanged(ride))
      .map((ride) => ({
        id: ride.saved.id,
        data: {
          ...(ride.thirds !== (ride.saved.offlineThirds ?? 0) && { offlineThirds: ride.thirds }),
          ...((ride.saved.waitingUntil?.getTime() ?? null) !== ride.waitingUntil && {
            waitingUntil: scheduleAsDate(ride.waitingUntil),
            waitingDinosaurId: ride.waitingUntil === null ? null : ride.saved.dinosaurId,
          }),
          nextAvailableAt: scheduleAsDate(ride.nextAvailableAt),
          pendingReadyAt: scheduleAsDate(ride.pendingReadyAt),
          pendingDinosaurId: ride.pendingDinosaurId,
          pendingPrice: ride.pendingPrice,
          ...(ride.riders
            ? { totalRiders: { increment: ride.riders }, totalGold: { increment: ride.gold } }
            : {}),
        },
      }));
  }
}
