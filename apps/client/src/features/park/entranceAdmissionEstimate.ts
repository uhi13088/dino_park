import { getParkEntranceStats } from '@dino-park/game-data';
import type { ParkOperationsResponse } from '@dino-park/shared';

const admissionRate = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

export function describeEntranceAdmission(
  operations: ParkOperationsResponse | undefined,
  additionalCapacity: number,
): string | undefined {
  const admission = operations?.admission;
  const gate = operations?.entrance;
  if (!admission || !gate?.level || gate.connected === false) return undefined;
  const base = getParkEntranceStats(gate.level).capacity;
  const multiplier = base ? admission.gatePerMinute / base : 1;
  const otherLimit = Math.min(
    operations.demandPerMinute,
    admission.exhibitPerMinute,
    admission.harborPerMinute ?? Infinity,
  );
  const current = Math.min(otherLimit, admission.gatePerMinute);
  const next = Math.min(otherLimit, admission.gatePerMinute + additionalCapacity * multiplier);
  return current < next
    ? `예상 입장 ${admissionRate.format(current)} → ${admissionRate.format(next)}명/분`
    : `예상 입장 ${admissionRate.format(current)}명/분 유지`;
}
