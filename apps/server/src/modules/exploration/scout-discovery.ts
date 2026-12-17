import { randomInt } from 'node:crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  FREE_SURVEY_STAGES,
  FREE_SURVEY_TRACKING,
  freeSurveyOdds,
  getFreeSurveySpot,
  scoutDiscoveryResearchLevel,
} from '@dino-park/game-data';
import type {
  ScoutDiscoveryRequest,
  ScoutDiscoveryEstimate,
  ScoutMission,
} from '@dino-park/shared';
import { readRecoveryOpening } from '../park/park-recovery.state';
import { getExpeditionEnergy } from './expedition-state';
import { openSurvey, travelTerms } from './hybrid-survey';
import { discoveryId } from './scout-discovery-id';
import { scoutAbilities, scoutMissionBlock } from './scout-mission.rules';
import type { ScoutWorld } from './scout-world';

export function discoveryMission(spotId: string, focusSpeciesId?: string): ScoutMission {
  const spot = getFreeSurveySpot(spotId);
  if (!spot) throw new NotFoundException('자유 조사를 할 수 있는 공룡 발견 스팟을 선택하세요.');
  return {
    id: discoveryId(spotId),
    title: '자유 조사',
    seconds: focusSpeciesId ? Math.ceil((spot.seconds * 1.25) / 60) * 60 : spot.seconds,
    gold: spot.gold,
    reward: { type: 'report', title: '자유 조사' },
  };
}

export function discoveryEstimate(
  world: ScoutWorld,
  now: Date,
  { scoutId, spotId, focusSpeciesId }: ScoutDiscoveryRequest,
): ScoutDiscoveryEstimate {
  const mission = discoveryMission(spotId, focusSpeciesId);
  const spot = getFreeSurveySpot(spotId)!;
  const scout = world.park.scouts.find((s) => s.id === scoutId);
  if (!scout) throw new NotFoundException('고용한 탐험가를 찾을 수 없어요.');
  const { searchLevel } = scout;
  const { responseLevel } = scoutAbilities(scout.experience);
  const researchLevel = scoutDiscoveryResearchLevel(world.research);
  const canFocus = (world.research.get(FREE_SURVEY_TRACKING.id) ?? 0) >= FREE_SURVEY_TRACKING.level;
  const active = world.assignments.find((a) => a.activeSlot === scout.id);
  const terms = travelTerms(world, mission, spotId, scout, active?.spotId);
  const block = (m: ScoutMission) => scoutMissionBlock(world, m, responseLevel)?.blockedReason;
  const gates = spot.access.map(block);
  const locked = !world.park.firstSynthesis?.claimedAt
    ? '첫 스테고케라톱스를 수령하세요.'
    : gates.length && gates.every(Boolean)
      ? gates.join(' 또는 ')
      : undefined;
  const reasons = spot.candidates.map((c) => {
    if (locked) return locked;
    if (c.searchLevel > searchLevel) return `탐색력 Lv.${c.searchLevel}이 필요해요.`;
    if (c.stage > researchLevel) {
      const stage = FREE_SURVEY_STAGES[c.stage];
      return `${stage.name} Lv.${stage.level} 연구를 완료하세요.`;
    }
    return block(c.mission);
  });
  const excluded = spot.candidates.filter((_, i) => reasons[i]).map((c) => c.speciesId);
  const base = freeSurveyOdds(spotId, searchLevel, researchLevel, excluded);
  const target = base[spot.candidates.findIndex((c) => c.speciesId === focusSpeciesId)];
  const invalidFocus = focusSpeciesId && (!canFocus || !target || target >= 1000);
  const rates =
    focusSpeciesId && !invalidFocus
      ? freeSurveyOdds(spotId, searchLevel, researchLevel, excluded, focusSpeciesId)
      : base;

  function blockedReason() {
    if (locked) return locked;
    if (readRecoveryOpening(world.park.recoveryOpening)) return '일반 운영을 재개하세요.';
    if (scout?.trainingEndsAt) return '탐색력 훈련을 먼저 마쳐주세요.';
    if (openSurvey(world)?.scoutId === scoutId) return '연속 조사 보고서를 먼저 받아주세요.';
    if (active && active.completesAt <= now) return '이 탐험가의 보고서를 먼저 수령해주세요.';
    if (world.assignments.some((a) => a.reservedSlot === scoutId))
      return '이미 예약된 파견이 있어요.';
    if (!rates.some(Boolean))
      return '발견 후보가 없어요. 조건을 확인하거나 지정 조사를 선택하세요.';
    if (invalidFocus)
      return canFocus
        ? '발견 확률이 0%보다 크고 10% 미만인 종만 집중 추적할 수 있어요.'
        : `${FREE_SURVEY_TRACKING.name} Lv.${FREE_SURVEY_TRACKING.level} 연구를 완료하세요.`;
    if (world.currency.gold < terms.gold) return '탐험 준비비가 부족해요.';
    if (getExpeditionEnergy(world.currency, now).value < spot!.fuel) return '탐험 연료가 부족해요.';
    return undefined;
  }
  return {
    scoutId,
    spotId,
    focusSpeciesId,
    researchLevel,
    canFocus,
    ...terms,
    fuel: spot.fuel,
    blockedReason: blockedReason(),
    candidates: spot.candidates.map(({ speciesId }, i) => ({
      speciesId,
      basisPoints: rates[i],
      baseBasisPoints: base[i],
      blockedReason: reasons[i],
    })),
  };
}

// Never return the sampled egg until the report is claimed. Reservations use the paid distribution.
export function drawDiscovery(estimate: ScoutDiscoveryEstimate) {
  if (estimate.blockedReason) throw new BadRequestException(estimate.blockedReason);
  const { spotId, focusSpeciesId } = estimate;
  const candidates = estimate.candidates.map(({ speciesId, basisPoints }) => ({
    speciesId,
    basisPoints,
  }));
  const discovery = { ...(focusSpeciesId && { focusSpeciesId }), candidates };
  const spot = getFreeSurveySpot(spotId)!;
  let roll = randomInt(10000);
  for (const { speciesId, basisPoints } of candidates) {
    roll -= basisPoints;
    if (roll >= 0) continue;
    const reward = spot.candidates.find((c) => c.speciesId === speciesId)?.mission.reward;
    if (reward?.type !== 'egg' || reward.speciesId !== speciesId) break;
    return { discovery, reward };
  }
  throw new BadRequestException('조사 보상을 확인할 수 없어요.');
}
