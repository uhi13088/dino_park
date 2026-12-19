import {
  canPairExperimentalHybridParents,
  getDinosaurById,
  getExperimentalHybridDesign,
  hybridGuidanceOdds,
} from '@dino-park/game-data';
import { Rarity, type PolicyLabPlan, type PolicyPlan } from '@dino-park/shared';

export const defaultExperiment: PolicyLabPlan = { focus: 'balanced', tier: Rarity.EPIC };

function design([a, b]: string[], plan: PolicyLabPlan) {
  const left = getDinosaurById(a);
  const right = getDinosaurById(b);
  return left && right && getExperimentalHybridDesign(left, right, plan.focus, plan.tier, false);
}

export function retainGuidance<T extends PolicyLabPlan>(ids: string[], plan: T): T {
  if (!plan.guidance) return plan;
  // The pair determines its habitats even while the player is correcting an invalid tier.
  const combo = design(ids, defaultExperiment);
  if (combo && hybridGuidanceOdds(combo.species, plan.guidance, 1, new Map())) return plan;
  return { ...plan, guidance: undefined };
}

// Keep the unedited draft until save so temporarily changing a species is reversible.
export function prepareExperiments({ target, second, labPlan, secondLabPlan }: PolicyPlan) {
  const current = labPlan ?? defaultExperiment;
  const result: {
    labPlan?: PolicyLabPlan;
    secondLabPlan?: PolicyPlan['secondLabPlan'];
    exhibitOnly?: boolean;
    notice?: string;
    error?: string;
  } = { labPlan, secondLabPlan };
  if (!target || !second) {
    if (labPlan?.guidance && secondLabPlan)
      result.notice = '두 원종을 고르지 않고 저장하면 환경 유도와 다음 실험 재료 보호가 해제돼요.';
    else if (labPlan?.guidance)
      result.notice = '두 원종을 고르지 않고 저장하면 이번 실험의 환경 유도가 해제돼요.';
    else if (secondLabPlan)
      result.notice = '두 원종을 고르지 않고 저장하면 다음 실험 재료 보호가 해제돼요.';
    if (labPlan?.guidance) result.labPlan = { ...labPlan, guidance: undefined };
    result.secondLabPlan = undefined;
    return result;
  }
  if (target === second) {
    result.error = '두 번째 종은 목표 종과 다르게 골라 주세요.';
    return result;
  }
  const a = getDinosaurById(target);
  const b = getDinosaurById(second);
  if (!a || !b || !canPairExperimentalHybridParents(a, b)) {
    return {
      labPlan: undefined,
      secondLabPlan: undefined,
      exhibitOnly: true,
      notice: secondLabPlan
        ? '원종끼리만 합성할 수 있어요. 이대로 저장하면 이번 실험 설정과 다음 실험 재료 보호가 해제돼요.'
        : labPlan
          ? '원종끼리만 합성할 수 있어요. 이대로 저장하면 이번 실험 설정이 해제돼요.'
          : '이 조합은 전시와 탐험 목표로만 써요. 합성하려면 서로 다른 두 원종을 골라 주세요.',
    };
  }
  const ids = [target, second];
  if (!design(ids, current)) {
    result.error =
      '이번 전설 실험에는 두 원종 모두 희귀 이상, 한 종은 영웅 이상이어야 해요. 부모나 등급을 바꿔 주세요.';
    return result;
  }
  if (labPlan?.guidance) {
    result.labPlan = retainGuidance(ids, labPlan);
    if (!result.labPlan.guidance)
      result.notice = '새 부모 조합에 맞지 않아 저장하면 이번 실험의 환경 유도만 해제돼요.';
  }
  const next = secondLabPlan;
  if (!next) return result;
  if (!next.speciesIds.every(Boolean))
    result.error = '다음 실험의 부모 두 종을 고르거나 재료를 따로 남기지 않도록 바꿔 주세요.';
  else if (!design(next.speciesIds, next))
    result.error =
      '다음 실험의 원종과 등급을 확인해 주세요. 전설은 두 종 모두 희귀 이상이고 한 종은 영웅 이상이어야 해요.';
  else if (
    ids.every((id) => next.speciesIds.includes(id)) &&
    current.focus === next.focus &&
    current.tier === next.tier &&
    !!current.stabilizer === !!next.stabilizer &&
    result.labPlan?.guidance?.environment === next.guidance?.environment &&
    result.labPlan?.guidance?.quality === next.guidance?.quality
  )
    result.error = '두 실험이 같아요. 다음 실험의 부모나 조건을 바꿔 주세요.';
  return result;
}
