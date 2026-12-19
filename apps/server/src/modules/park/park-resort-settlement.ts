import { PARK_ADMISSION, PARK_RESORT } from '@dino-park/shared';

const EVENT_EPSILON_MS = 0.001;
const STAY_MS = PARK_RESORT.staySeconds * 1000;

type ResortSave = {
  checkouts: number[];
  qualifyingAdmissions: number;
  pendingPayments: number;
  totalStays: number;
  totalGold: number;
  paymentTimes?: number[];
};

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function readSave(value: unknown): ResortSave {
  const saved = value && typeof value === 'object' ? (value as Partial<ResortSave>) : {};
  const pendingPayments = Math.min(PARK_RESORT.roomCapacity, count(saved.pendingPayments));
  return {
    checkouts: (Array.isArray(saved.checkouts) ? saved.checkouts : [])
      .filter((time) => count(time) > 0)
      .sort((a, b) => a - b)
      .slice(0, PARK_RESORT.roomCapacity - pendingPayments),
    pendingPayments,
    ...(pendingPayments && {
      paymentTimes: Array.from({ length: pendingPayments }, (_, i) => saved.paymentTimes?.[i] ?? 0),
    }),
    qualifyingAdmissions: Math.min(
      PARK_RESORT.admissionsPerBooking,
      count(saved.qualifyingAdmissions),
    ),
    totalStays: count(saved.totalStays),
    totalGold: count(saved.totalGold),
  };
}

export function resortHasGuests(saved: unknown, at: number) {
  return readSave(saved).checkouts.some((checkout) => checkout > at + EVENT_EPSILON_MS);
}

export class ParkResortSettlement {
  private readonly state: ResortSave;
  private changed = false;

  constructor(
    saved: unknown,
    private readonly onPay?: (due: number) => void,
  ) {
    this.state = readSave(saved);
  }

  nextCheckoutAt() {
    return this.state.checkouts[0] ?? Infinity;
  }

  offerToPaidVisitor(admittedAt: number, visitSeconds: number = PARK_ADMISSION.visitSeconds) {
    const { checkouts, pendingPayments, qualifyingAdmissions } = this.state;
    if (qualifyingAdmissions < PARK_RESORT.admissionsPerBooking) {
      this.state.qualifyingAdmissions++;
      this.changed = true;
    }
    if (
      this.state.qualifyingAdmissions < PARK_RESORT.admissionsPerBooking ||
      checkouts.length + pendingPayments >= PARK_RESORT.roomCapacity
    )
      return;
    const checkout = Math.ceil(admittedAt - EVENT_EPSILON_MS) + visitSeconds * 1000 + STAY_MS;
    checkouts.push(checkout);
    checkouts.sort((a, b) => a - b);
    this.state.qualifyingAdmissions = 0;
    this.changed = true;
    return checkout;
  }

  checkout(at: number, goldRoom: number) {
    const { checkouts } = this.state;
    const completed = checkouts.findIndex((checkout) => checkout > at + EVENT_EPSILON_MS);
    const count = completed === -1 ? checkouts.length : completed;
    if (count) {
      (this.state.paymentTimes ??= []).push(...checkouts.splice(0, count));
      this.state.pendingPayments += count;
      this.state.totalStays += count;
      this.changed = true;
    }

    const paid = Math.min(
      this.state.pendingPayments,
      Math.max(0, Math.floor(goldRoom / PARK_RESORT.ticketGold)),
    );
    const gold = paid * PARK_RESORT.ticketGold;
    if (paid) {
      for (const due of this.state.paymentTimes?.splice(0, paid) ?? []) if (due) this.onPay?.(due);
      if (!this.state.paymentTimes?.length) delete this.state.paymentTimes;
      this.state.pendingPayments -= paid;
      this.state.totalGold += gold;
      this.changed = true;
    }
    return gold;
  }

  summary(at: number) {
    const { checkouts, pendingPayments, totalStays, totalGold } = this.state;
    return {
      guests: checkouts.filter((checkout) => checkout - STAY_MS <= at && checkout > at).length,
      reservedGuests: checkouts.filter((checkout) => checkout - STAY_MS > at).length,
      pendingGold: pendingPayments * PARK_RESORT.ticketGold,
      totalStays,
      totalGold,
    };
  }

  update() {
    return this.changed ? this.state : undefined;
  }
}
