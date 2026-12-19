import {
  canUseExperimentalHybridParent,
  experimentalHybridStatOutcomes,
  experimentalHybridHabitatRequirements,
  hybridGuidanceOdds,
  getDinosaurById,
  getExperimentalHybridDesign,
  leaderSynthesisGold,
  researchAt,
  RESEARCH_LAB_ID,
  rollHybridAffinity,
  SYNTHESIS_RULES,
} from '@dino-park/game-data';
import {
  ResearchMaterial,
  Rarity,
  type ExperimentalHybridTier,
  type RepeatSynthesisFocus,
  type HybridGuidanceOdds,
  type PolicyLabPlan,
  type ExperimentalHybridIdentity,
} from '@dino-park/shared';
import {
  lineageKey,
  readHybridJobTraits,
  spendIngredients,
  failureRefunds,
} from '../experimental-hybrid/experimental-hybrid-records';
import { ExperimentalHybridArtService } from '../experimental-hybrid/experimental-hybrid-art.service';
import { PUBLICATION_DELAY_MS } from '../experimental-hybrid/experimental-hybrid-market.service';
import { startRequirement } from '../experimental-hybrid/experimental-hybrid.service';
import { hybridHabitatOptions } from '../experimental-hybrid/hybrid-habitat-options';
import {
  highestCompletedFacilityLevel,
  researchFacilityLevel,
} from '../research/research-facilities';
import { assignedGeneticistLevel, teamOf } from '../great-figure/figure-support';
import {
  compareReservation,
  labIngredients,
  labLabel,
  materialLabel as label,
  matchesFirst,
  reserveKey,
  standardLab,
  stockForPlan,
} from './policy-care-plans';
import { effectOf } from '@dino-park/game-data';
import { currentDinosaurState } from './park-admission.logic';
import {
  materialRoutes,
  speciesName,
  supplyReading,
  type reviewSurveys,
} from './policy-care-field';
import type { PolicyContext, PolicyReading } from './policy-types';

type Design = NonNullable<ReturnType<typeof getExperimentalHybridDesign>>;
type Report = Awaited<ReturnType<typeof reviewSurveys>>;
const description = (d: Design) => d.species.nameKo;

// Successful births have two equally likely dominant environments when unguided,
// then four equal affinity splits. This enumerates the distribution without a draw.
export function homeChance(ctx: PolicyContext, d: Design, guidance?: HybridGuidanceOdds) {
  const identity: ExperimentalHybridIdentity = {
    species: { ...d.species, id: 'experimental-preview' },
    parentSpeciesIds: d.parentSpeciesIds,
    focus: d.focus,
    artwork: null,
  };
  const outcomes = experimentalHybridHabitatRequirements(d.species).length === 2 ? 8 : 1;
  const guided = guidance?.chance ?? 50;
  let fit = 0,
    possible = 0;
  for (let i = 0; i < outcomes; i++) {
    const values = [i < 4 ? 0 : 0.999, ((i % 4) + 0.5) / 4];
    const weight = outcomes === 1 ? 100 : (i < 4 ? guided : 100 - guided) / 4;
    const affinity = rollHybridAffinity(identity.species, () => values.shift()!, guidance);
    const options = hybridHabitatOptions(ctx.park, { ...identity, affinity }, ctx.now);
    if (options.some((o) => !!o.tile && o.status === 'allowed' && o.stress === 0)) fit += weight;
    if (options.some((o) => !!o.tile)) possible += weight;
  }
  return { fit, possible };
}

export async function reviewGenetics(ctx: PolicyContext, field: Report): Promise<PolicyReading[]> {
  const rows: PolicyReading[] = [];
  const { tx, park, now } = ctx;
  const levels = researchAt(park.technologyResearch, now);
  const plan = ctx.labPlan ?? standardLab;
  const targetKey =
    field.targets.length === 2 ? lineageKey(field.targets, plan.focus, plan.tier) : undefined;
  const lab = highestCompletedFacilityLevel(park.buildings, RESEARCH_LAB_ID);
  const disabled = (tier: ExperimentalHybridTier) =>
    startRequirement(
      park.level,
      !!park.firstSynthesis?.exhibitedAt,
      lab,
      levels.get('gene-analysis') ?? 0,
      tier,
    );
  const held = new Map<string, number>();
  const healthy = new Set<string>();
  const highest = new Map<string, number>();
  for (const d of park.dinosaurs) {
    const s = getDinosaurById(d.speciesId);
    if (d.isRelief || !s || !canUseExperimentalHybridParent(s)) continue;
    held.set(d.speciesId, 1 + (held.get(d.speciesId) ?? 0));
    const state = currentDinosaurState(d, now, park);
    if (state.happiness >= 30 && state.hunger <= 80) {
      healthy.add(d.speciesId);
      highest.set(d.speciesId, Math.max(d.level, highest.get(d.speciesId) ?? 0));
    }
  }
  const study = park.experimentalHybridRecipes;
  const history = park.experimentalHybridJobs.filter((j) => j.claimedAt && !j.cancelledAt);
  const previous = new Map<string, (typeof history)[number]>();
  for (const job of history) {
    const last = previous.get(job.lineageId);
    if (!last || last.sequence < job.sequence) previous.set(job.lineageId, job);
  }
  const direct = history.filter((j) => j.success && j.resultDinosaurId);
  const owned = new Set(study.map((r) => r.lineageId));
  const lineageIds = [...new Set([...owned, ...history.map((j) => j.lineageId)])];
  const [lines, live, repeating] = await Promise.all([
    lineageIds.length || targetKey
      ? tx.experimentalHybridLineage.findMany({
          where: {
            OR: [
              { id: { in: lineageIds } },
              ...(targetKey ? [{ key: targetKey }] : []),
              ...(direct.length
                ? [
                    {
                      artworkState: 'ready',
                      focus: plan.focus,
                      tier: plan.tier,
                      parentSpeciesIds: { hasSome: [...healthy] },
                    },
                  ]
                : []),
            ],
          },
          select: {
            id: true,
            key: true,
            parentSpeciesIds: true,
            focus: true,
            tier: true,
            artworkState: true,
          },
        })
      : [],
    study.length
      ? tx.experimentalHybridListing.findMany({
          where: { sellerParkId: park.id },
          select: {
            lineageId: true,
            activeSlot: true,
            listedAt: true,
            soldAt: true,
            price: true,
            sellerPaidGold: true,
          },
        })
      : [],
    park.level >= 15
      ? tx.repeatSynthesisJob.findFirst({
          where: { parkId: park.id, claimedAt: null },
          select: { id: true },
        })
      : null,
  ]);
  const indexed = new Map(lines.map((l) => [l.key, l]));
  const generation = new ExperimentalHybridArtService().enabled;
  const busy = !!repeating || park.experimentalHybridJobs.some((j) => !!j.activeSlot);
  const charges = live.filter((l) => l.soldAt).reduce((s, l) => s + l.price - l.sellerPaidGold, 0);
  const eligible = study.filter(
    (r) =>
      r.source !== 'market' &&
      !live.some(
        (l) =>
          l.lineageId === r.lineageId &&
          (l.activeSlot || l.listedAt.getTime() + PUBLICATION_DELAY_MS > now),
      ),
  );
  const lock = disabled(Rarity.EPIC)[0];
  rows.push({
    id: 35,
    status: eligible.length && !lock ? 'ready' : 'waiting',
    summary: lock ?? '직접 발행 가능한 자료 ' + eligible.length + '건 · 미수금 ' + charges + '골드',
    metrics: [
      '판매 중 ' + live.filter((l) => l.activeSlot).length + '건',
      '발행 간격 ' + PUBLICATION_DELAY_MS / 3600000 + '시간',
    ],
    target: eligible[0]?.lineageId,
  });
  function design(
    ids: string[],
    focus: RepeatSynthesisFocus = 'balanced',
    tier: ExperimentalHybridTier = Rarity.EPIC,
  ) {
    const [a, b] = ids.map((id) => getDinosaurById(id));
    if (!a || !b) return null;
    const l = indexed.get(lineageKey(ids, focus, tier));
    return getExperimentalHybridDesign(a, b, focus, tier, !!l && owned.has(l.id), levels, lab);
  }
  const labs = park.buildings.filter(
    (b) => b.typeId === RESEARCH_LAB_ID && researchFacilityLevel(b) > 0,
  );
  const geneticistLevel = assignedGeneticistLevel(teamOf(park), new Set(labs.map((b) => b.id)));
  const check = (d: Design, options: PolicyLabPlan = { tier: d.tier, focus: d.focus }) => {
    const key = lineageKey(d.parentSpeciesIds, d.focus, d.tier);
    const line = indexed.get(key);
    const art = generation || line?.artworkState === 'ready';
    const cost = leaderSynthesisGold(d.cost.gold, park.leaderId, d.tier);
    const parents = d.parentSpeciesIds.filter((id) => !healthy.has(id));
    const guidance = options.guidance
      ? hybridGuidanceOdds(d.species, options.guidance, lab, levels, {
          parentLevels: [
            highest.get(d.parentSpeciesIds[0]) ?? 1,
            highest.get(d.parentSpeciesIds[1]) ?? 1,
          ],
          geneticistLevel,
        })
      : undefined;
    const requirements = labIngredients(d.cost.ingredients, options);
    const stock = stockForPlan(park.resourceInventory, options);
    const exact = spendIngredients(
      requirements,
      stock.filter((s) =>
        requirements.some((r) => r.material === s.material && r.quality === s.quality),
      ),
    );
    const full = spendIngredients(requirements, stock);
    const missing = ctx.active.includes(20) ? exact.shortages : full.shortages;
    const heldBack = full.debits.filter((b) =>
      requirements.some((r) => r.material === b.material && b.quality > r.quality),
    );
    const next = ctx.secondLabPlan;
    const nextLine = next && indexed.get(reserveKey(next));
    const reservation =
      next && matchesFirst(ctx, d.parentSpeciesIds, options)
        ? compareReservation(
            next,
            !!nextLine && owned.has(nextLine.id),
            levels,
            lab,
            park.resourceInventory,
            full.debits,
            heldBack,
          )
        : undefined;
    const prior = line && previous.get(line.id);
    const rule = SYNTHESIS_RULES[d.tier];
    const chance =
      prior && !prior.success && prior.attempt + 1 >= rule.guaranteedAttempt
        ? 100
        : rule.successRate * 100;
    const gates = disabled(d.tier);
    const reasons = [
      ...gates,
      ...(options.guidance && !guidance ? ['유도할 환경을 확인하세요.'] : []),
      ...(ctx.active.includes(41) && reservation?.lost.length
        ? ['다음 실험 보호 · ' + reservation.lost.map(label).join(' · ')]
        : []),
      ...(busy ? ['진행 중인 합성을 먼저 수령하세요.'] : []),
      ...(!art ? ['외형 준비 필요'] : []),
      ...parents.map((s) => getDinosaurById(s)?.nameKo + (held.has(s) ? ' 돌봄 필요' : ' 미보유')),
      ...missing.map(label),
      ...(ctx.gold < cost ? [cost - ctx.gold + '골드 부족'] : []),
    ];
    return {
      d,
      cost,
      chance,
      missing,
      reasons,
      heldBack,
      exact,
      full,
      line,
      guidance,
      reservation,
    };
  };
  const chosen = design(field.targets, plan.focus, plan.tier);
  const choice = chosen ? check(chosen, plan) : undefined;
  const planLabel = labLabel(plan);
  // These species are also used for exhibits and surveys. Only two explicitly
  // chosen, compatible parents can narrow the player's recipe collection.
  const selectedPair =
    chosen &&
    ctx.target &&
    ctx.second &&
    chosen.parentSpeciesIds.includes(ctx.target) &&
    chosen.parentSpeciesIds.includes(ctx.second)
      ? chosen.parentSpeciesIds
      : undefined;
  const recipes = lines
    .filter((l) => owned.has(l.id))
    .flatMap((l) => {
      if (choice && selectedPair && l.key === targetKey) return [choice];
      const d = design(
        l.parentSpeciesIds,
        l.focus as RepeatSynthesisFocus,
        l.tier as ExperimentalHybridTier,
      );
      return d ? [check(d)] : [];
    })
    .sort(
      (a, b) =>
        a.reasons.length - b.reasons.length ||
        a.cost - b.cost ||
        description(a.d).localeCompare(description(b.d)),
    );
  const best = selectedPair
    ? recipes.find((r) =>
        ctx.labPlan
          ? r.line?.key === targetKey
          : selectedPair.every((id) => r.d.parentSpeciesIds.includes(id)),
      )
    : recipes[0];
  const canReproduce = recipes.filter((r) => !r.reasons.length).length;
  const availability = `전체 보유 자료 중 재현 가능 ${canReproduce} / ${recipes.length}건`;
  rows.push(
    best
      ? {
          id: 45,
          status: best.reasons.length ? 'blocked' : 'ready',
          cost: best.cost,
          estimated: true,
          target: best.line?.id,
          summary:
            description(best.d) +
            ' · ' +
            (best.reasons[0] ?? '재현 가능 · 성공 ' + best.chance + '%'),
          metrics: [availability, ...best.reasons.slice(1)],
        }
      : selectedPair
        ? {
            id: 45,
            status: 'waiting',
            summary:
              '선택한 두 부모의 ' + (ctx.labPlan ? planLabel + ' ' : '') + '연구자료가 없어요.',
            metrics: [selectedPair.map(speciesName).join(' × '), availability],
          }
        : { id: 45, status: 'waiting', summary: '보유한 연구자료가 생기면 재현 조건을 확인해요.' },
  );
  const chosenLock = disabled(plan.tier)[0];
  const guidanceSummary = (g?: HybridGuidanceOdds) =>
    g
      ? { flight: '비행', land: '육상', water: '해양' }[g.environment] +
        ' 우세 ' +
        g.chance +
        '% · 건강한 부모 중 최고 레벨 기준'
      : '환경 유도 없음';
  if (choice) {
    const { d, exact, full, heldBack, cost, chance, reasons, guidance, reservation } = choice;
    const ordinary = exact.shortages;
    const str = heldBack.map(label).join(' · ');
    rows.push(
      chosenLock
        ? { id: 14, status: 'waiting', summary: chosenLock }
        : supplyReading(field.routes, choice.missing),
    );
    rows.push({
      id: 20,
      status: heldBack.length ? 'ready' : 'done',
      summary: heldBack.length
        ? '상위 대체를 막으면 ' + str + '를 남겨요.'
        : '이 조합은 상위 대체재를 쓰지 않아요.',
      estimated: true,
      metrics: [planLabel + ' · ' + description(d), ...ordinary.map((m) => label(m) + ' 부족')],
    });
    const trip =
      ordinary.length === 1 &&
      ordinary[0].material !== ResearchMaterial.STABILIZER &&
      ordinary[0].material !== ResearchMaterial.MUTATION_CELL
        ? materialRoutes(field.routes, ordinary[0])[0]
        : undefined;
    const compare =
      trip &&
      heldBack.length &&
      !full.shortages.length &&
      !reasons.length &&
      !reservation?.lost.length;
    rows.push({
      id: 41,
      status: reservation?.lost.length ? 'blocked' : compare ? 'ready' : 'waiting',
      estimated: true,
      summary: reservation?.lost.length
        ? '대체하면 다음 실험에 ' + reservation.lost.map(label).join(' · ') + '가 더 필요해요.'
        : compare
          ? '이번 실험에서만 ' +
            str +
            ' 대체 시 첫 조사 대기 ' +
            (trip.seconds + trip.wait) +
            '초를 줄일 수 있어요.'
          : '중급 재료 한 종류만 부족하고 상위 재료가 있으면 즉시 합성과 조사 대기를 비교해요.',
      metrics: [
        ...ordinary.map(label),
        ...(reservation
          ? [
              '다음 · ' + reservation.name,
              '보호 기준 ' + reservation.needs.map(label).join(' · '),
              reservation.after.length
                ? '대체 후 부족 ' + reservation.after.map(label).join(' · ')
                : '대체 후 다음 재료 충족',
            ]
          : []),
        ...(compare ? [trip.name + ' · ' + trip.gold + '골드'] : []),
      ],
      ...(compare ? { cost } : {}),
    });
    const chanceFit = homeChance(ctx, d, guidance);
    rows.push({
      id: 23,
      status: reasons.length || !chanceFit.possible ? 'blocked' : 'ready',
      estimated: true,
      cost,
      summary:
        description(d) + ' · 합성 성공 ' + chance + '% · 성공 후 적정 입주 ' + chanceFit.fit + '%',
      metrics: [
        planLabel + ' · ' + guidanceSummary(guidance),
        '배치 가능 ' + chanceFit.possible + '%',
        ...(!chanceFit.possible ? ['입주할 서식지와 보안 여유를 먼저 확인하세요.'] : []),
        ...reasons,
      ],
    });
  } else
    for (const id of [14, 20, 23, 41])
      rows.push({
        id,
        status: 'waiting',
        summary: '서로 다른 부모 원종 두 종을 고르면 ' + planLabel + ' 실험을 비교해요.',
      });

  const made = new Set(direct.map((j) => j.lineageId));
  const newTraits = direct.map((j) => readHybridJobTraits(j.traits).stats);
  const keys = ['appeal', 'speed', 'stamina', 'aggression'] as const;
  const ranges = new Map(
    keys.map((k) => {
      const values = newTraits.map((s) => s[k]).filter(Number.isFinite);
      return [
        k,
        values.reduce((v, n) => ({ min: Math.min(v.min, n), max: Math.max(v.max, n) }), {
          min: Infinity,
          max: -Infinity,
        }),
      ];
    }),
  );
  const candidates = [...healthy].sort();
  let novel:
    | {
        name: string;
        isNew: boolean;
        units: number;
        cost: number;
        chance: number;
        d: Design;
        guidance?: HybridGuidanceOdds;
        loss: string;
      }
    | undefined;
  let total = 0;
  if (direct.length && !chosenLock && !busy)
    for (let i = 0; i < candidates.length; i++)
      for (let j = i + 1; j < candidates.length; j++) {
        const pair = [candidates[i], candidates[j]];
        if (field.targets.some((t) => !pair.includes(t))) continue;
        const known = indexed.get(lineageKey(pair, plan.focus, plan.tier));
        if (!generation && known?.artworkState !== 'ready') continue;
        const d = design(pair, plan.focus, plan.tier);
        if (!d) continue;
        const c = check(d, plan);
        if (c.reasons.length) continue;
        total++;
        const isNew = !known || !made.has(known.id);
        const outcomes = experimentalHybridStatOutcomes(d);
        const units = keys.filter((k) => {
          const old = ranges.get(k)!;
          return (
            Number.isFinite(old.min) &&
            outcomes[k].some((o) => o.value < old.min || o.value > old.max)
          );
        }).length;
        if (
          !novel ||
          Number(isNew) > Number(novel.isNew) ||
          (isNew === novel.isNew &&
            (units > novel.units || (units === novel.units && c.cost < novel.cost)))
        ) {
          const refund = failureRefunds(
            c.full.debits,
            !!plan.stabilizer,
            effectOf(levels, 'gene-preservation', 80),
          );
          const loss = c.full.debits
            .map((x) => ({
              ...x,
              amount:
                x.amount -
                (refund.find((r) => r.quality === x.quality && r.material === x.material)?.amount ??
                  0),
            }))
            .filter((x) => x.amount > 0)
            .map(label)
            .join(' · ');
          novel = {
            name: description(d),
            isNew,
            units,
            cost: c.cost,
            chance: c.chance,
            d,
            guidance: c.guidance,
            loss,
          };
        }
      }
  const habitat = novel ? homeChance(ctx, novel.d, novel.guidance) : undefined;
  rows.push(
    novel && habitat
      ? {
          id: 50,
          status: habitat.possible ? 'ready' : 'blocked',
          estimated: true,
          summary:
            novel.name +
            ' · ' +
            (novel.isNew ? '직접 만든 적 없는 계통' : '직접 만든 계통') +
            ' · 기존 범위를 벗어날 수 있는 형질 ' +
            novel.units +
            '개',
          metrics: [
            planLabel + ' ' + total + '개 비교',
            guidanceSummary(novel.guidance),
            '이번 성공률 ' + novel.chance + '%',
            '성공 후 배치 가능 ' + habitat.possible + '% · 적정 ' + habitat.fit + '%',
            novel.cost + '골드',
            ...(novel.chance < 100 ? ['실패 시 소모 ' + (novel.loss || '재료 없음')] : []),
          ],
          cost: novel.cost,
        }
      : {
          id: 50,
          status: 'waiting',
          summary: !direct.length
            ? '첫 직접 연구 계통을 수령하면 형질 범위를 비교해요.'
            : busy
              ? '진행 중인 합성을 먼저 수령하세요.'
              : (chosenLock ?? '지금 부모·재료·외형 조건을 갖춘 ' + planLabel + ' 후보가 없어요.'),
        },
  );
  return rows;
}
