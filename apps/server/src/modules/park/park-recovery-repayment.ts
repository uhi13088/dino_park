import { PARK_RECOVERY_REPAYMENT_PERCENT } from '@dino-park/shared';

const HOUR_MS = 3600_000;

type Loan = {
  principal: number;
  repaymentCarry: number;
  repaymentNet: number;
  repaymentAt: number | null;
};

export class ParkRecoveryRepayment {
  constructor(readonly state: Loan) {}

  begin(at: number) {
    if (this.state.repaymentAt === null) this.state.repaymentAt = at + HOUR_MS;
    if (this.state.repaymentAt < at) this.closeDue(at - 1);
  }

  addBoundaries(points: Set<number>, from: number, end: number) {
    const next = this.state.repaymentAt;
    if (next === null) return;
    for (let boundary = next; boundary <= end; boundary += HOUR_MS)
      if (boundary > from) points.add(boundary);
  }

  private repaymentUnits() {
    return (
      Math.max(0, this.state.repaymentNet) * PARK_RECOVERY_REPAYMENT_PERCENT +
      this.state.repaymentCarry
    );
  }

  get reserved() {
    return Math.min(this.state.principal, Math.floor(this.repaymentUnits() / 100));
  }

  // Reserve the share of the current hour from operating cash as it comes in. Later upkeep
  // can reduce the reservation, while the player cannot spend it before the hour closes.
  book(amount: number) {
    if (!this.state.principal) return 0;
    const reserved = this.reserved;
    this.state.repaymentNet += amount;
    return this.reserved - reserved;
  }

  closeDue(at: number) {
    const next = this.state.repaymentAt;
    if (next === null || at < next) return;
    this.state.principal -= this.reserved;
    this.state.repaymentCarry = this.state.principal ? this.repaymentUnits() % 100 : 0;
    this.state.repaymentNet = 0;
    this.state.repaymentAt = this.state.principal
      ? next + (Math.floor((at - next) / HOUR_MS) + 1) * HOUR_MS
      : null;
  }
}
