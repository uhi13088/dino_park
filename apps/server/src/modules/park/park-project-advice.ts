import {
  GOLD_VAULT_ID,
  RESEARCH_LAB_ID,
  RESEARCH_STORAGE_ID,
  SCOUT_MISSIONS,
  SCOUT_REGIONS,
  getResearchFacilityUpgrade,
  facilityQuote,
  getTechnology,
  getScoutFuelCost,
  getDinosaurById,
} from '@dino-park/game-data';
import type { ProjectStep } from '@dino-park/shared';
import type { ScoutWorld } from '../exploration/scout-world';
import { scoutAbilities, scoutMissionBlock } from '../exploration/scout-mission.rules';
import { highestCompletedFacilityLevel } from '../research/research-facilities';
import {
  isConnectedResearch,
  researchRankPrerequisites,
  quoteResearchRank,
} from '../research/technology-progress';
import { isGrowthSurvey } from './park-growth-evidence';

type Limits = { goldCapacity: number; capacityPerMaterial: number; stock?: Map<string, number> };
type InvestmentWorld = {
  park: Pick<ScoutWorld['park'], 'buildings' | 'level' | 'leaderId'> & {
    firstSynthesis: { claimedAt: Date | null } | null;
  };
  currency: { gold: number };
  labLevel: number;
  research: ReadonlyMap<string, number>;
};
export function projectInvestment(
  world: InvestmentWorld,
  limits: Limits,
  target?: string,
): ProjectStep | undefined {
  const seen = new Set<string>();
  const completed = world.research;
  function investment(id: string, level: number): ProjectStep | undefined {
    if (seen.has(id + '-' + level)) return;
    seen.add(id + '-' + level);
    const tech = getTechnology(id);
    const rank = tech?.ranks.find((r) => r.level === level);
    const upgrade = getResearchFacilityUpgrade(id, level);
    if (tech && rank && isConnectedResearch(id, level)) {
      for (const pre of researchRankPrerequisites(tech, rank)) {
        const have = completed.get(pre.technologyId) ?? 0;
        if (have < pre.level) return investment(pre.technologyId, have + 1);
      }
      if (rank.labLevel > world.labLevel) return investment(RESEARCH_LAB_ID, world.labLevel + 1);
    } else if (upgrade) {
      const pre = upgrade.prerequisite;
      if (pre && (completed.get(pre.technologyId) ?? 0) < pre.level)
        return investment(pre.technologyId, (completed.get(pre.technologyId) ?? 0) + 1);
    } else return;
    const costs =
      (upgrade && facilityQuote(upgrade, world.research).costs) ??
      quoteResearchRank(tech!, rank!, {
        ...limits,
        labLevel: world.labLevel,
        gold: world.currency.gold,
        parkLevel: world.park.level,
        leaderId: world.park.leaderId,
        firstHero: !!world.park.firstSynthesis?.claimedAt,
        completed,
        activeJobs: 0,
        stock: { wood: 0, stone: 0, metal: 0 },
      }).costs;
    const store =
      costs.gold > limits.goldCapacity
        ? GOLD_VAULT_ID
        : Math.max(costs.wood, costs.stone, costs.metal) > limits.capacityPerMaterial
          ? RESEARCH_STORAGE_ID
          : null;
    const name =
      tech?.name ??
      (id === GOLD_VAULT_ID ? '금고' : id === RESEARCH_STORAGE_ID ? '창고' : '연구소');
    if (store) {
      const next = investment(
        store,
        highestCompletedFacilityLevel(world.park.buildings, store) + 1,
      );
      if (next)
        next.reason +=
          ' · ' +
          name +
          ' Lv.' +
          level +
          '에 ' +
          (store === GOLD_VAULT_ID
            ? costs.gold.toLocaleString('ko-KR') + '골드'
            : '더 큰 자재 창고') +
          ' 필요';
      return next;
    }
    if (upgrade && world.park.buildings.some((b) => b.typeId === id && b.status === 'UPGRADING'))
      return {
        building: id,
        label: name + ' 공사 확인',
        reason: name + ' Lv.' + level + ' 강화가 진행 중이에요. 완공 후 다음 단계로 넘어가세요.',
      };
    const labels = { wood: '목재', stone: '석재', metal: '금속' };
    const shortage =
      limits.stock &&
      (['wood', 'stone', 'metal'] as const)
        .flatMap((k) => {
          const diff = costs[k] - (limits.stock!.get(k) ?? 0);
          return diff > 0 ? [labels[k] + ' ' + diff] : [];
        })
        .join(' · ');
    return {
      ...(shortage && { shortage }),
      label: name + ' Lv.' + level + (tech ? ' 연구' : ' 강화'),
      reason:
        costs.gold.toLocaleString('ko-KR') +
        '골드 · 목재 ' +
        costs.wood +
        ' · 석재 ' +
        costs.stone +
        ' · 금속 ' +
        costs.metal,
      ...(tech ? { technology: id } : { building: id }),
    };
  }
  if (target && !getTechnology(target))
    return investment(target, highestCompletedFacilityLevel(world.park.buildings, target) + 1);
  return target
    ? investment(target, (completed.get(target) ?? 0) + 1)
    : investment(RESEARCH_LAB_ID, world.labLevel + 1);
}
export function projectExploration(
  world: ScoutWorld,
  limits: Limits,
  seen: string[],
  marine: boolean,
  weekly = false,
) {
  const response = Math.max(
    1,
    ...world.park.scouts.map((s) => scoutAbilities(s.experience).responseLevel),
  );
  const missions = SCOUT_MISSIONS.flatMap((m) => {
    const species = m.reward.type === 'egg' ? getDinosaurById(m.reward.speciesId) : undefined;
    const blocked = scoutMissionBlock(world, m, response);
    return SCOUT_REGIONS.flatMap((r) =>
      r.spots
        .filter((s) => s.missionIds.includes(m.id) && isGrowthSurvey(m.id, s.id))
        .map((s) => ({
          mission: m.id,
          spot: s.id,
          label: r.name + ' · ' + s.name,
          reason: m.title + ' · ★' + s.stars + ' · 연료 ' + getScoutFuelCost(s.id, m.id),
          stars: s.stars,
          fuel: getScoutFuelCost(s.id, m.id),
          species,
          blocked,
        })),
    );
  });
  const possible = new Set(missions.filter((m) => !m.blocked?.blockedReason).map((m) => m.mission));
  const candidates = missions.filter(
    (m) =>
      (!seen.includes(m.mission) || (weekly && possible.size < 2)) &&
      (weekly ||
        (m.species &&
          !world.registered.has(m.species.id) &&
          !world.eggs.some((e) => e.speciesId === m.species!.id))),
  );
  const score = (m: (typeof missions)[number]) =>
    (m.blocked?.blockedReason ? 100 : 0) +
    (weekly
      ? m.stars >= 3
        ? 0
        : 10
      : ((m.species?.category === 'marine') === marine ? 0 : 20) +
        (m.species?.id === 'plesiosaurus' ? 0 : 5)) +
    m.fuel;
  const item = candidates.sort((a, b) => score(a) - score(b))[0];
  let step: ProjectStep = {
    label: '조사 지도 열기',
    reason: '해금한 스팟에서 일반 목표를 선택하세요.',
    panel: 'exploration',
  };
  if (item) {
    const block = item.blocked?.blocker;
    const advice =
      block?.kind === 'lab'
        ? projectInvestment(world, limits)
        : block?.kind === 'research'
          ? projectInvestment(world, limits, block.technologyId)
          : undefined;
    step = advice ?? {
      mission: item.mission,
      spot: item.spot,
      label: item.label,
      reason: item.blocked?.blockedReason ?? item.reason,
    };
  }
  return { step, count: possible.size };
}
