import { BadRequestException } from '@nestjs/common';
import { ParkRecoveryRepayment } from './park-recovery-repayment';

export type RecoveryOpening = { dinosaurId: string; habitatId: string | null; startedAt: number };

export function readRecoveryLoan(value: unknown) {
  const saved = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const integer = (input: unknown) =>
    typeof input === 'number' && Number.isSafeInteger(input) ? input : 0;
  return {
    principal: Math.max(0, integer(saved.principal)),
    repaymentCarry: Math.min(99, Math.max(0, integer(saved.repaymentCarry))),
    repaymentNet: integer(saved.repaymentNet),
    repaymentAt: integer(saved.repaymentAt) || null,
  };
}

export function closeRecoveryRepayment(value: unknown) {
  const loan = readRecoveryLoan(value);
  if (loan.repaymentAt !== null) new ParkRecoveryRepayment(loan).closeDue(loan.repaymentAt);
  loan.repaymentAt = null;
  return loan;
}

export function readRecoveryOpening(value: unknown): RecoveryOpening | null {
  if (!value || typeof value !== 'object') return null;
  const { dinosaurId, habitatId, startedAt } = value as Record<string, unknown>;
  if (
    typeof dinosaurId !== 'string' ||
    !dinosaurId ||
    (habitatId !== null && typeof habitatId !== 'string') ||
    typeof startedAt !== 'number' ||
    !Number.isSafeInteger(startedAt)
  )
    return null;
  return { dinosaurId, habitatId, startedAt };
}

export function assertNormalParkOperation(world: { recoveryOpening?: unknown }) {
  if (readRecoveryOpening(world.recoveryOpening))
    throw new BadRequestException('복구 개장 중이에요. 일반 운영을 재개한 뒤 이용해주세요.');
}
