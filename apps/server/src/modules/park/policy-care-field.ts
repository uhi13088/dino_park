import {
  getDinosaurById,
  getFreeSurveySpot,
  getScoutFuelCost,
  getScoutMission,
  SCOUT_REGIONS,
} from '@dino-park/game-data';
import {
  MATERIAL_QUALITY_LABELS,
  RESEARCH_MATERIAL_LABELS,
  type ResearchMaterial,
} from '@dino-park/shared';
import type { Ingredient } from '../experimental-hybrid/experimental-hybrid-records';
import { discoveryEstimate } from '../exploration/scout-discovery';
import { getExpeditionEnergy } from '../exploration/expedition-state';
import { openSurvey, travelTerms } from '../exploration/hybrid-survey';
import {
  scoutAbilities,
  scoutMissionBlock,
  scoutRewardTerms,
} from '../exploration/scout-mission.rules';
import { loadScoutWorld, type ScoutWorld } from '../exploration/scout-world';
import { readRecoveryOpening } from './park-recovery.state';
import { currentDinosaurState } from './park-admission.logic';
import type { PolicyContext, PolicyReading } from './policy-types';

type Estimate = {
  spot: string;
  name: string;
  guide: number;
  seconds: number;
  gold: number;
  fuel: number;
  wait: number;
  odds: { speciesId: string; basisPoints: number }[];
  materials: { material: ResearchMaterial; quality: number; amount: number; bonus: number }[];
};
export type Routes = Estimate[];

export function compareSurveys(world: ScoutWorld, now: Date, targets: Set<string>) {
  const routes: Routes = [];
  if (readRecoveryOpening(world.park.recoveryOpening)) return routes;
  const fuel = getExpeditionEnergy(world.currency, now).value;
  for (const s of world.park.scouts) {
    const active = world.assignments.find((a) => a.activeSlot === s.id);
    if (
      s.trainingEndsAt ||
      openSurvey(world)?.scoutId === s.id ||
      (active && active.completesAt <= now) ||
      world.assignments.some((a) => a.reservedSlot === s.id)
    )
      continue;
    const { responseLevel } = scoutAbilities(s.experience);
    const wait = active ? Math.ceil((active.completesAt.getTime() - now.getTime()) / 1000) : 0;
    for (const region of SCOUT_REGIONS)
      for (const spot of region.spots) {
        const base = { spot: spot.id, guide: s.slot, wait };
        for (const missionId of spot.missionIds) {
          const mission = getScoutMission(missionId);
          if (
            !mission ||
            mission.reward.type === 'report' ||
            scoutMissionBlock(world, mission, responseLevel)?.blockedReason
          )
            continue;
          const charge = getScoutFuelCost(spot.id, missionId);
          const { seconds, gold } = travelTerms(world, mission, spot.id, s, active?.spotId);
          if (charge > fuel || gold > world.currency.gold) continue;
          const { reward, chance } = scoutRewardTerms(world, mission, s.searchLevel);
          routes.push({
            ...base,
            name: spot.name + ' · ' + mission.title,
            gold,
            seconds,
            fuel: charge,
            odds:
              reward.type === 'egg' ? [{ speciesId: reward.speciesId, basisPoints: 10000 }] : [],
            materials:
              reward.type === 'materials'
                ? reward.items.map((item, i) => ({ ...item, bonus: i === 0 ? chance / 100 : 0 }))
                : [],
          });
        }
        if (!getFreeSurveySpot(spot.id)) continue;
        const request = { scoutId: s.id, spotId: spot.id };
        const survey = discoveryEstimate(world, now, request);
        if (survey.blockedReason) continue;
        const add = (e: typeof survey, title: string) =>
          routes.push({
            ...base,
            name: spot.name + ' · ' + title,
            seconds: e.seconds,
            fuel: e.fuel,
            gold: e.gold,
            odds: e.candidates,
            materials: [],
          });
        add(survey, '자유 조사');
        if (survey.canFocus)
          for (const c of survey.candidates) {
            if (!targets.has(c.speciesId) || c.basisPoints <= 0 || c.basisPoints >= 1000) continue;
            const focused = discoveryEstimate(world, now, {
              ...request,
              focusSpeciesId: c.speciesId,
            });
            if (!focused.blockedReason)
              add(focused, getDinosaurById(c.speciesId)?.nameKo + ' 집중 추적');
          }
      }
  }
  return routes;
}

export function eggRoutes(routes: Routes, accepts: (id: string) => boolean) {
  return routes
    .map((r) => ({
      ...r,
      p: r.odds.reduce((sum, c) => sum + (accepts(c.speciesId) ? c.basisPoints : 0), 0),
    }))
    .filter((r) => r.p > 0)
    .sort(
      (a, b) =>
        b.p - a.p ||
        a.wait + a.seconds - b.wait - b.seconds ||
        a.gold - b.gold ||
        a.spot.localeCompare(b.spot),
    );
}
type Route = ReturnType<typeof eggRoutes>[number];
export const speciesName = (id: string) => getDinosaurById(id)?.nameKo ?? id;
export function routeReading(id: number, best: Route | undefined, label: string): PolicyReading {
  if (!best)
    return {
      id,
      status: 'waiting',
      summary: '지금 파견 가능한 탐험가와 ' + label + ' 조사 후보를 기다려요.',
    };
  return {
    id,
    status: 'ready',
    estimated: true,
    summary: best.name + ' · ' + label + ' ' + best.p / 100 + '%',
    metrics: [
      '탐험가 ' +
        best.guide +
        ' · ' +
        (best.wait ? '예약 대기 ' + best.wait + '초 + ' : '') +
        best.seconds +
        '초',
      best.gold + '골드 · 연료 ' + best.fuel,
      '동일 조건 반복 시 목표당 평균 ' + Math.ceil((best.gold * 10000) / best.p) + '골드',
    ],
    cost: best.gold,
    target: best.spot,
    action: '조사 확인',
  };
}
export function materialRoutes(routes: Routes, missing: Ingredient) {
  return routes
    .flatMap((r) => {
      const batch = r.materials.find(
        (b) => b.material === missing.material && b.quality === missing.quality,
      );
      if (!batch || batch.amount <= 0) return [];
      const expected =
        Math.min(missing.amount, batch.amount) + (missing.amount > batch.amount ? batch.bonus : 0);
      return [{ ...r, expected, secondsPer: r.seconds / expected, guaranteed: batch.amount }];
    })
    .sort(
      (a, b) =>
        a.secondsPer - b.secondsPer || a.gold / a.expected - b.gold / b.expected || a.wait - b.wait,
    );
}
export async function reviewSurveys(ctx: PolicyContext) {
  const { park, tx, now } = ctx;
  const targets = [
    ...new Set(
      [ctx.target, ctx.second].filter((id): id is string => !!id && !!getDinosaurById(id)),
    ),
  ];
  const world = park.scouts.length ? await loadScoutWorld(tx, park.userId, new Date(now)) : null;
  const routes = world ? compareSurveys(world, new Date(now), new Set(targets)) : [];
  const rows: PolicyReading[] = [];
  const pending = new Set(world?.eggs.map((e) => e.speciesId));
  // Only a guaranteed egg is known before a report. Never read the draw of an open free survey.
  for (const a of world?.assignments ?? []) {
    const reward = getScoutMission(a.missionId)?.reward;
    if (reward?.type === 'egg') pending.add(reward.speciesId);
  }
  const fresh = eggRoutes(
    routes,
    (id) => !world?.registered.has(id) && !world?.owned.has(id) && !pending.has(id),
  );
  rows.push(routeReading(4, fresh[0], '새 종'));
  const missing = targets.filter(
    (s) => !world?.owned.has(s) && !park.dinosaurs.some((d) => !d.isRelief && d.speciesId === s),
  );
  const care = targets.filter(
    (s) =>
      !missing.includes(s) &&
      !park.dinosaurs.some((d) => {
        if (d.isRelief || d.speciesId !== s) return false;
        const state = currentDinosaurState(d, now, park);
        return state.hunger <= 80 && state.happiness >= 30;
      }),
  );
  const egg = missing.find((s) => pending.has(s));
  const wanted = targets[0];
  const options = eggRoutes(routes, (id) => wanted === id && !pending.has(id));
  rows.push(
    !targets.length
      ? { id: 8, status: 'waiting', summary: '연구할 부모 종을 고르면 없는 부모부터 찾아요.' }
      : !missing.length && care.length
        ? {
            id: 8,
            status: 'blocked',
            summary: care.map(speciesName).join(' · ') + ' 돌봄이 필요해요.',
            metrics: ['허기 80 이하 · 행복 30 이상'],
          }
        : !missing.length
          ? {
              id: 8,
              status: 'done',
              summary:
                '선택한 부모 ' +
                targets.length +
                '종을 모두 보유하고 있어요. 합성 전 건강과 예약을 확인해요.',
            }
          : egg
            ? {
                id: 8,
                status: 'ready',
                summary:
                  speciesName(egg) + ' 알이나 확정 파견이 있어요. 부화와 수령을 먼저 확인하세요.',
              }
            : routeReading(
                8,
                eggRoutes(routes, (s) => missing.includes(s))[0],
                missing.map(speciesName).join(' 또는 '),
              ),
  );
  const fuelSorted = [...options].sort(
    (a, b) => a.fuel / a.p - b.fuel / b.p || a.seconds / a.p - b.seconds / b.p || a.gold - b.gold,
  );
  const by = ctx.deadline;
  const due = by
    ? options
        .filter((o) => now + (o.seconds + o.wait) * 1000 <= by)
        .sort((a, b) => b.p - a.p || a.gold - b.gold || a.seconds - b.seconds)
    : [];
  const onHand = wanted && pending.has(wanted);
  const held = (id: number): PolicyReading => ({
    id,
    status: 'done',
    summary: speciesName(wanted) + ' 알이나 확정 파견이 있어요. 추가 연료가 필요 없어요.',
  });
  rows.push(
    onHand ? held(22) : routeReading(22, fuelSorted[0], wanted ? speciesName(wanted) : '목표 종'),
  );
  rows.push(
    onHand
      ? held(29)
      : by
        ? routeReading(29, due[0], wanted ? speciesName(wanted) : '목표 종')
        : {
            id: 29,
            status: 'waiting',
            summary: '목표 종과 귀환 기한을 정하면 예약 대기까지 합쳐서 비교해요.',
            metrics: options.length
              ? ['최단 귀환 ' + Math.min(...options.map((r) => r.seconds + r.wait)) + '초']
              : [],
          },
  );
  return { rows, routes, targets, pending };
}

export function supplyReading(routes: Routes, missing: Ingredient[]): PolicyReading {
  const picks = missing
    .flatMap((m) =>
      materialRoutes(routes, m)
        .slice(0, 1)
        .map((r) => ({ m, r })),
    )
    .sort(
      (a, b) =>
        (b.m.amount / b.r.expected) * b.r.seconds - (a.m.amount / a.r.expected) * a.r.seconds,
    );
  if (!picks.length)
    return {
      id: 14,
      status: 'waiting',
      summary: missing.length
        ? '부족한 품질의 조사와 탐험가를 먼저 확보하세요.'
        : '실험 재료가 부족할 때 조사 후보를 비교해요.',
    };
  const { m, r } = picks[0];
  return {
    id: 14,
    status: 'ready',
    estimated: true,
    cost: r.gold,
    target: r.spot,
    summary:
      r.name +
      ' · ' +
      MATERIAL_QUALITY_LABELS[m.quality] +
      ' ' +
      RESEARCH_MATERIAL_LABELS[m.material] +
      ' ' +
      m.amount +
      '개 부족',
    metrics: [
      '회당 유효량 평균 ' + r.expected.toFixed(2) + '개',
      '탐험가 ' + r.guide + ' · ' + r.seconds + '초',
      r.gold + '골드 · 연료 ' + r.fuel,
    ],
    action: '조사 확인',
  };
}
