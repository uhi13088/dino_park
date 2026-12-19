import { BadRequestException } from '@nestjs/common';
import {
  getDinosaurById,
  getExperimentalHybridDesign,
  hybridGuidanceOdds,
} from '@dino-park/game-data';
import {
  MaterialQuality,
  Rarity,
  ResearchMaterial,
  MATERIAL_QUALITY_LABELS,
  RESEARCH_MATERIAL_LABELS,
  type PolicyPlan,
  type PolicyLabPlan,
  type PolicyLabReserve,
} from '@dino-park/shared';
import {
  lineageKey,
  spendIngredients,
  type Ingredient,
  type StockItem,
} from '../experimental-hybrid/experimental-hybrid-records';

export const standardLab: PolicyLabPlan = { focus: 'balanced', tier: Rarity.EPIC };
export const materialLabel = (m: Ingredient) =>
  MATERIAL_QUALITY_LABELS[m.quality] +
  ' ' +
  RESEARCH_MATERIAL_LABELS[m.material] +
  ' ' +
  m.amount +
  '개';
export const labLabel = (p: PolicyLabPlan) =>
  (p.tier === Rarity.EPIC ? '영웅' : '전설') +
  ' ' +
  { balanced: '균형형', audience: '전시형', sprint: '질주형' }[p.focus];

export function labDesign(
  ids: string[],
  plan: PolicyLabPlan,
  known = false,
  levels: ReadonlyMap<string, number> = new Map(),
  lab = 1,
) {
  const [a, b] = ids.map((s) => getDinosaurById(s));
  return a && b
    ? getExperimentalHybridDesign(a, b, plan.focus, plan.tier, known, levels, lab)
    : null;
}
export function validateLabTargets(change: PolicyPlan) {
  if (!change.labPlan && !change.secondLabPlan) return;
  const { target, second, labPlan = standardLab, secondLabPlan } = change;
  const valid = (ids: string[], plan: PolicyLabPlan) => {
    const d = labDesign(ids, plan);
    if (!d) throw new BadRequestException('실험할 원종 두 종과 등급 조합을 확인해주세요.');
    if (plan.guidance && !hybridGuidanceOdds(d.species, plan.guidance, 1, new Map()))
      throw new BadRequestException('두 원종이 서로 다른 환경이면 그중 하나로만 유도할 수 있어요.');
  };
  if (target && second) valid([target, second], labPlan);
  else if (labPlan.guidance || secondLabPlan)
    throw new BadRequestException(
      '유도와 다음 실험 보호를 쓰려면 먼저 부모 원종 두 종을 지정해주세요.',
    );
  if (secondLabPlan) {
    valid(secondLabPlan.speciesIds, secondLabPlan);
    if (matchesFirst(change, secondLabPlan.speciesIds, secondLabPlan))
      throw new BadRequestException(
        '같은 실험이 두 번 지정됐어요. 다음 조합이나 조건을 바꿔주세요.',
      );
  }
}
export function matchesFirst(plan: PolicyPlan, ids: string[], request: PolicyLabPlan) {
  const { target, second, labPlan = standardLab } = plan;
  return (
    !!target &&
    !!second &&
    ids.includes(target) &&
    ids.includes(second) &&
    labPlan.focus === request.focus &&
    labPlan.tier === request.tier &&
    !!labPlan.stabilizer === !!request.stabilizer &&
    labPlan.guidance?.environment === request.guidance?.environment &&
    labPlan.guidance?.quality === request.guidance?.quality
  );
}

export function labIngredients(base: readonly Ingredient[], plan: PolicyLabPlan) {
  const list = [...base];
  if (plan.guidance)
    list.push({
      material: ResearchMaterial.MUTATION_CELL,
      quality: plan.guidance.quality,
      amount: 1,
    });
  if (plan.stabilizer)
    list.push({
      material: ResearchMaterial.STABILIZER,
      quality: plan.tier === Rarity.LEGENDARY ? MaterialQuality.HIGH : MaterialQuality.MIDDLE,
      amount: 1,
    });
  return list;
}
export function stockForPlan(items: readonly StockItem[], plan: PolicyLabPlan) {
  return items.filter(
    (i) => i.material !== ResearchMaterial.MUTATION_CELL || i.quality === plan.guidance?.quality,
  );
}

export function reserveKey(next: PolicyLabReserve) {
  return lineageKey(next.speciesIds, next.focus, next.tier);
}
/**
 * Deductions are virtual. Compare the second experiment's shortages before
 * and after this replacement, so existing shortages cannot lock other actions.
 * Exact-grade consumption for the first recipe is the baseline, not a substitution.
 */
export function compareReservation(
  next: PolicyLabReserve,
  known: boolean,
  levels: ReadonlyMap<string, number>,
  lab: number,
  stock: readonly StockItem[],
  debits: Ingredient[],
  higher: Ingredient[],
) {
  const d = labDesign(next.speciesIds, next, known, levels, lab);
  if (!d) throw new BadRequestException('다음 실험의 부모 또는 등급을 다시 확인해주세요.');
  const needs = labIngredients(d.cost.ingredients, next);
  const deficits = (spend: Ingredient[]) =>
    spendIngredients(
      needs,
      stockForPlan(stock, next).map((s) => ({
        ...s,
        amount:
          s.amount -
          spend
            .filter((x) => x.material === s.material && x.quality === s.quality)
            .reduce((sum, x) => sum + x.amount, 0),
      })),
    ).shortages;
  const prior = deficits(
    debits.filter((b) => !higher.some((h) => h.material === b.material && h.quality === b.quality)),
  );
  const after = deficits(debits);
  const lost = after
    .map((m) => ({
      ...m,
      amount: m.amount - (prior.find((p) => p.material === m.material)?.amount ?? 0),
    }))
    .filter((s) => s.amount > 0);
  return { needs, lost, after, name: d.species.nameKo };
}
