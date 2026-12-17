import { SCOUT_TRAINING } from '@dino-park/game-data';
import type { ParkScout } from '@dino-park/shared';
import type { Prisma, Scout } from '@prisma/client';
import { readRecoveryOpening } from '../park/park-recovery.state';
import { openSurvey } from './hybrid-survey';
import type { ScoutWorld } from './scout-world';

// The park lock is held by inPark. Expired training is settled before any new action.
export async function settleScoutTraining(
  tx: Prisma.TransactionClient,
  world: ScoutWorld,
  now: Date,
) {
  for (const scout of world.park.scouts) {
    if (!scout.trainingEndsAt || scout.trainingEndsAt > now) continue;
    const data = { trainingEndsAt: null, searchLevel: Math.min(3, scout.searchLevel + 1) };
    await tx.scout.update({ where: { id: scout.id }, data });
    Object.assign(scout, data);
  }
}

export function trainingOffer(world: ScoutWorld, scout: Scout): ParkScout['training'] {
  const next = SCOUT_TRAINING.find((t) => t.level === scout.searchLevel + 1);
  if (!next) return undefined;
  const { level: targetLevel, labLevel, seconds, gold } = next;
  const terms = { targetLevel, labLevel, seconds, gold };
  if (scout.trainingEndsAt) return { ...terms, endsAt: scout.trainingEndsAt.toISOString() };
  const blockedReason = readRecoveryOpening(world.park.recoveryOpening)
    ? '일반 운영을 재개하세요.'
    : openSurvey(world)?.scoutId === scout.id ||
        world.assignments.some((a) => a.scoutId === scout.id)
      ? '파견과 보고서 수령을 먼저 마쳐주세요.'
      : world.labLevel < labLevel
        ? `DNA 연구소 Lv.${labLevel}을 완공하세요.`
        : world.currency.gold < gold
          ? '훈련비가 부족해요.'
          : undefined;
  return { ...terms, blockedReason };
}
