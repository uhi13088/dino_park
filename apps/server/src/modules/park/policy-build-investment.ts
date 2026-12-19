import {
  getBuildingById,
  BUILDING_DATA,
  calculateMiraBuildingGold,
  calculateMiraBuildingSeconds,
  applyConstructionResearch,
  getGreatFigureById,
  getResearchFacilityUpgrade,
  getTechnology,
  facilityQuote,
  GOLD_VAULT_ID,
  RESEARCH_LAB_ID,
  RESEARCH_STORAGE_ID,
  TECHNOLOGY_CATALOG,
} from '@dino-park/game-data';
import { BuildingCategory, type ResearchCosts } from '@dino-park/shared';
import { busyParkBuilderCount } from '../building/building-upgrade.logic';
import { getStorageLimits } from '../economy/park-storage-limits';
import {
  accepts,
  profileAt,
  shortened,
  support,
  teamOf,
  type Team,
} from '../great-figure/figure-support';
import {
  highestCompletedFacilityLevel,
  researchFacilityBlock,
} from '../research/research-facilities';
import { researchConflict, researchQueue } from '../research/research-reservation';
import {
  completedTechnologyLevels,
  isConnectedResearch,
  missingFunds,
  quoteResearchRank,
  RESEARCH_FACILITY_IDS,
  RESEARCH_MATERIALS,
  researchRankPrerequisites,
} from '../research/technology-progress';
import type { PolicyContext, PolicyReading } from './policy-types';

type Requirement = { technologyId: string; level: number };
export type PolicyGoal = {
  id: string;
  ref: string;
  name: string;
  level: number;
  costs: ResearchCosts;
  requires: Requirement[];
  unavailable?: string;
  duration: (team: Team) => number;
};

export function investmentPlans({ park, gold, now }: PolicyContext) {
  const date = new Date(now);
  const completed = completedTechnologyLevels(park.technologyResearch, date);
  const stock = { wood: 0, stone: 0, metal: 0 };
  for (const row of park.resourceInventory) {
    if (row.quality === 0 && Object.hasOwn(stock, row.material))
      stock[row.material as keyof typeof stock] = row.amount;
  }
  const limits = getStorageLimits(park.buildings, now, park.technologyResearch);
  const pending = park.technologyResearch.filter(
    (j) => j.completesAt > date && getTechnology(j.technologyId),
  );
  const team = teamOf(park);
  const context = {
    ...limits,
    parkLevel: park.level,
    leaderId: park.leaderId,
    labLevel: highestCompletedFacilityLevel(park.buildings, RESEARCH_LAB_ID),
    firstHero: !!park.firstSynthesis?.claimedAt,
    completed,
    activeJobs: pending.length,
    gold,
    stock,
    study: support(team, 'study'),
  };
  const prepaid = researchQueue(park.researchReservation).reservation;
  const plans = new Map<string, PolicyGoal>();
  const busy = busyParkBuilderCount(park, now) >= (context.firstHero ? 2 : 1);
  for (const ref of RESEARCH_FACILITY_IDS) {
    const level = highestCompletedFacilityLevel(park.buildings, ref) + 1;
    if (park.buildings.some((b) => b.typeId === ref && b.status !== 'ACTIVE')) continue;
    const p = getResearchFacilityUpgrade(ref, level);
    if (!p) continue;
    const plan = facilityQuote(p, completed);
    const reason =
      researchFacilityBlock(plan, park.level, context.firstHero, completed) ??
      (plan.durationSeconds > 0 && busy
        ? '건설자가 모두 일하고 있어요.'
        : missingFunds(plan.costs, gold, stock, limits.goldCapacity, limits.capacityPerMaterial));
    plans.set(ref, {
      id: 'facility:' + ref + ':' + level,
      ref,
      name: (getBuildingById(ref)?.nameKo ?? ref) + ' Lv.' + level,
      level,
      costs: plan.costs,
      requires: plan.prerequisite ? [plan.prerequisite] : [],
      unavailable: reason,
      duration: (staff) =>
        shortened(plan.durationSeconds, support(staff, 'build'), plan.minimumDurationSeconds),
    });
  }
  for (const tech of TECHNOLOGY_CATALOG) {
    const ref = tech.id;
    const level = (completed.get(ref) ?? 0) + 1;
    const rank = tech.ranks.find((r) => r.level === level);
    // Reservations and jobs have already been paid. Do not reopen a stale saved goal at the next level.
    if (
      !rank ||
      !isConnectedResearch(ref, level) ||
      pending.some((j) => j.technologyId === ref) ||
      prepaid?.technologyId === ref
    )
      continue;
    const quote = quoteResearchRank(tech, rank, context);
    const requires = researchRankPrerequisites(tech, rank);
    if (context.labLevel < rank.labLevel)
      requires.push({ technologyId: RESEARCH_LAB_ID, level: rank.labLevel });
    plans.set(ref, {
      id: 'tech:' + ref + ':' + level,
      ref,
      name: tech.name + ' Lv.' + level,
      level,
      costs: quote.costs,
      requires,
      unavailable:
        quote.unavailableReason ??
        researchConflict(park.researchReservation, date, quote.durationSeconds),
      duration: (staff) =>
        quoteResearchRank(tech, rank, { ...context, study: support(staff, 'study') })
          .durationSeconds,
    });
  }
  // Unlike a research facility, a habitat can be built more than once. Bind a
  // quote to the next copy so completing it releases that specific spending plan.
  for (const type of BUILDING_DATA) {
    if (type.category !== BuildingCategory.DINOSAUR) continue;
    const { id: ref, unlockCondition } = type;
    const count = park.buildings.filter((b) => b.typeId === ref).length;
    const quote = applyConstructionResearch(
      completed,
      calculateMiraBuildingGold(ref, park.leaderId, type.baseCost ?? unlockCondition.cost.gold),
      type.constructionTime ?? 60,
      unlockCondition.cost.materials,
    );
    const costs = { wood: 0, stone: 0, metal: 0, ...quote.materials, gold: quote.gold };
    const prereq = unlockCondition.research;
    const unavailable =
      park.level < unlockCondition.parkLevel
        ? '파크 Lv.' + unlockCondition.parkLevel + '부터 지을 수 있어요.'
        : unlockCondition.requiresFirstHero && !context.firstHero
          ? '첫 스테고케라톱스를 먼저 수령하세요.'
          : prereq && (completed.get(prereq.technologyId) ?? 0) < prereq.level
            ? '선행 연구가 필요해요.'
            : busy
              ? '건설자가 모두 일하고 있어요.'
              : missingFunds(costs, gold, stock, limits.goldCapacity, limits.capacityPerMaterial);
    plans.set(ref, {
      id: 'build:' + ref + ':' + (count + 1),
      ref,
      name: type.nameKo + ' 신축',
      level: 1,
      costs,
      requires: prereq ? [prereq] : [],
      unavailable,
      duration: (staff) =>
        shortened(calculateMiraBuildingSeconds(ref, park, quote.seconds), support(staff, 'build')),
    });
  }
  const resolve = (id?: string) => {
    if (!id) return;
    const key = id.split(':');
    const plan = plans.get(key.length === 1 ? id : key[1]);
    return plan && (key.length === 1 || plan.id === id) ? plan : undefined;
  };
  return { plans, resolve, stock, team, context };
}

export type Plans = ReturnType<typeof investmentPlans>;

// Only actually attainable next ranks are quoted. Prerequisites behind a reservation remain pending.
export function nextInvestment(plans: Plans, goal: PolicyGoal) {
  const { context, team } = plans;
  const steps = new Map<string, PolicyGoal>();
  const visited = new Set<string>();
  const path = new Set<string>();
  let cycle = false;
  function visit(current: PolicyGoal) {
    if (path.has(current.id)) {
      cycle = true;
      return;
    }
    if (visited.has(current.id)) return;
    path.add(current.id);
    const missing = current.requires
      .filter(
        (p) =>
          (p.technologyId === RESEARCH_LAB_ID
            ? context.labLevel
            : (context.completed.get(p.technologyId) ?? 0)) < p.level,
      )
      .map((p) => p.technologyId);
    if (current.costs.gold > context.goldCapacity && current.costs.gold > context.gold)
      missing.push(GOLD_VAULT_ID);
    if (
      RESEARCH_MATERIALS.some(
        (k) =>
          current.costs[k] > context.capacityPerMaterial && current.costs[k] > context.stock[k],
      )
    )
      missing.push(RESEARCH_STORAGE_ID);
    if (!missing.length) steps.set(current.id, current);
    for (const ref of missing) {
      const plan = plans.plans.get(ref);
      if (plan) visit(plan);
    }
    path.delete(current.id);
    visited.add(current.id);
  }
  visit(goal);
  const step = [...steps.values()].sort(
    (a, b) =>
      Number(!!a.unavailable) - Number(!!b.unavailable) ||
      a.duration(team) - b.duration(team) ||
      a.costs.gold - b.costs.gold ||
      a.id.localeCompare(b.id),
  )[0];
  return { step, cycle };
}

export function researchAdvice(plans: Plans, goal?: PolicyGoal): PolicyReading {
  const id = 30;
  const action = 'research';
  if (!goal)
    return {
      id,
      status: 'waiting',
      action,
      summary: '목표 연구나 시설을 선택하면 선행 단계부터 확인해요.',
    };
  const { step, cycle } = nextInvestment(plans, goal);
  if (!step)
    return {
      id,
      status: 'blocked',
      action,
      summary: cycle
        ? '선행 조건이 서로 물려 있어요. 저장 한도와 연구 단계를 확인하세요.'
        : '선결제한 예약이나 진행 중인 연구가 끝난 뒤 다시 확인해요.',
    };
  const { gold, wood, stone, metal } = step.costs;
  const direct = step.id === goal.id;
  if (direct && goal.id.startsWith('build:'))
    return {
      id,
      action: 'build',
      target: step.ref,
      status: 'done',
      summary: goal.name + '에 필요한 선행 연구를 마쳤어요. 건설 위치를 확인하세요.',
    };
  const effect = getTechnology(goal.ref)?.description;
  return {
    id,
    action,
    target: step.ref,
    estimated: true,
    status: step.unavailable ? 'blocked' : 'ready',
    summary:
      (direct ? '선행 준비를 마쳤어요. ' + goal.name : goal.name + '에 먼저 필요한 ' + step.name) +
      (step.unavailable ? ' · ' + step.unavailable : ' 견적을 확인하세요.'),
    metrics: [
      `${gold}골드 · 목재 ${wood} · 석재 ${stone} · 금속 ${metal}`,
      `이 단계 ${step.duration(plans.team)}초`,
      ...(effect ? [effect] : []),
    ],
    ...(!step.unavailable && !direct && { cost: gold }),
  };
}

export function teamAdvice(
  { park }: PolicyContext,
  plans: Plans,
  goal?: PolicyGoal,
): PolicyReading {
  const id = 42;
  const action = 'figures';
  const { team } = plans;
  const work = goal ? nextInvestment(plans, goal).step : undefined;
  const tasks = work ? [work] : [...plans.plans.values()].filter((p) => !p.unavailable);
  if (!team.length || !tasks.length)
    return {
      id,
      status: 'waiting',
      action,
      summary: '위인과 비교할 다음 공사 또는 연구가 필요해요.',
    };
  let best:
    | { title: string; name: string; building: string; before: number; after: number }
    | undefined;
  // changeSupport forbids replacing occupied buildings and moving an assigned figure in one step.
  // A vacant post and an idle figure are the only legal, zero-displacement assignment.
  for (const f of team) {
    if (f.assignedBuildingId) continue;
    const figure = getGreatFigureById(f.figureId);
    if (!figure || !['study', 'build'].includes(profileAt(f).key)) continue;
    const vacant = park.buildings.find(
      (b) =>
        b.status === 'ACTIVE' &&
        !b.assignedGreatFigureId &&
        !team.some((x) => x.assignedBuildingId === b.id) &&
        accepts(f.figureId, b.typeId),
    );
    if (!vacant) continue;
    const assigned = team.map((x) => (x === f ? { ...x, assignedBuildingId: vacant.id } : x));
    for (const task of tasks) {
      const before = task.duration(team);
      const after = task.duration(assigned);
      if (before <= after || (best && best.before - best.after >= before - after)) continue;
      best = {
        title: task.name,
        name: figure.nameKo,
        building: getBuildingById(vacant.typeId)?.nameKo ?? vacant.typeId,
        before,
        after,
      };
    }
  }
  if (!best)
    return {
      id,
      status: 'waiting',
      action,
      summary: '진행 중인 일과 기존 배정을 유지하면 시간을 줄일 빈자리가 없어요.',
    };
  return {
    id,
    status: 'ready',
    action,
    estimated: true,
    summary: `${best.building}에 ${best.name} 배정 시 ${best.title} 시간이 ${best.before - best.after}초 줄어요.`,
    metrics: [`${best.before}초 → ${best.after}초`, '배정비 0골드 · 진행 중인 작업은 그대로'],
  };
}
