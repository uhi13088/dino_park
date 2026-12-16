import type {
  ResearchFacilityUpgrade,
  TechnologyDefinition,
  TechnologyFamily,
} from '@dino-park/shared';
import generated from './progression.generated.json';

export type { TechnologyDefinition } from '@dino-park/shared';

export const RESEARCH_LAB_ID = 'research-dna-lab';
export const RESEARCH_STORAGE_ID = 'production-warehouse';
export const GOLD_VAULT_ID = 'operation-vault';
export const MARINE_CARE_RESEARCH_ID = 'care-marine';

export const TECHNOLOGY_CATALOG: readonly TechnologyDefinition[] = generated.technology.map(
  (node) => ({ ...node, family: node.family as TechnologyFamily }),
);

export const TECHNOLOGY_RESEARCH_POLICY = generated.researchPolicy;

const technologyById = new Map(TECHNOLOGY_CATALOG.map((technology) => [technology.id, technology]));
export const RESEARCH_FACILITY_UPGRADES: Record<
  typeof RESEARCH_LAB_ID | typeof RESEARCH_STORAGE_ID | typeof GOLD_VAULT_ID,
  readonly ResearchFacilityUpgrade[]
> = generated.facilities;

export function getTechnology(id: string): TechnologyDefinition | undefined {
  return technologyById.get(id);
}

export function getResearchFacilityUpgrade(
  blueprintId: string,
  targetLevel: number,
): ResearchFacilityUpgrade | undefined {
  if (!Object.hasOwn(RESEARCH_FACILITY_UPGRADES, blueprintId)) return undefined;

  const levels = RESEARCH_FACILITY_UPGRADES[blueprintId as keyof typeof RESEARCH_FACILITY_UPGRADES];
  return levels[targetLevel - 1];
}

export function getRequiredGoldVault(gold: number): ResearchFacilityUpgrade | undefined {
  return RESEARCH_FACILITY_UPGRADES[GOLD_VAULT_ID].find(({ effect }) => effect >= gold);
}

const researchEffects = generated.effects;
export type ResearchId = keyof typeof researchEffects;
export type ResearchHistory = readonly {
  technologyId: string;
  level?: number;
  completesAt: Date;
}[];

export function hasResearchEffect(id: string, level: number) {
  return (
    Object.hasOwn(researchEffects, id) &&
    Number.isFinite(researchEffects[id as ResearchId][level - 1])
  );
}

export function technologyEffect(id: ResearchId, level = 0, base = 0) {
  return researchEffects[id][level - 1] ?? base;
}

// Use completion timestamps even for an interval replayed after a long absence.
export function researchAt(history: ResearchHistory = [], at = Date.now()) {
  const completed = new Map<string, number>();
  for (const row of history)
    if (row.completesAt.getTime() <= at)
      completed.set(
        row.technologyId,
        Math.max(row.level ?? 1, completed.get(row.technologyId) ?? 0),
      );
  return completed;
}

export function effectOf(levels: ReadonlyMap<string, number>, id: ResearchId, base = 0) {
  return technologyEffect(id, levels.get(id), base);
}

export function reduceCost(value: number, percent: number) {
  return Math.ceil((value * (100 - percent)) / 100);
}

export function applyConstructionResearch(
  levels: ReadonlyMap<string, number>,
  gold: number,
  seconds: number,
  materials?: Record<string, number>,
  floor = 0,
) {
  return {
    gold: reduceCost(gold, effectOf(levels, 'ops-building-budget')),
    seconds: Math.max(floor, reduceCost(seconds, effectOf(levels, 'ops-construction'))),
    materials:
      materials &&
      Object.fromEntries(
        Object.entries(materials).map(([key, value]) => [
          key,
          reduceCost(value, effectOf(levels, 'ops-materials')),
        ]),
      ),
  };
}
export function facilityQuote<T extends ResearchFacilityUpgrade>(
  plan: T,
  levels: ReadonlyMap<string, number>,
): T {
  const { gold, ...materials } = plan.costs;
  const adjusted = applyConstructionResearch(
    levels,
    gold,
    plan.durationSeconds,
    materials,
    plan.minimumDurationSeconds,
  );
  return {
    ...plan,
    costs: { ...materials, ...adjusted.materials, gold: adjusted.gold },
    durationSeconds: adjusted.seconds,
  };
}

export function rankEffectText(id: string, level: number) {
  return generated.effectText[id as ResearchId]?.[level - 1];
}

export function canAddViewingPlatform(levels: ReadonlyMap<string, number>, count: number) {
  return count < effectOf(levels, 'ops-view-facilities', 1);
}
export function expeditionEggHatchSeconds(base: number, levels: ReadonlyMap<string, number>) {
  return reduceCost(base, effectOf(levels, 'care-incubation'));
}
export function groupCareLimits(levels: ReadonlyMap<string, number>) {
  return {
    feed: effectOf(levels, 'care-group-feeding'),
    interact: effectOf(levels, 'care-group-interaction'),
    transfer: effectOf(levels, 'care-transfer'),
    plans: effectOf(levels, 'care-feeding-plans'),
  };
}
