import type { Prisma } from '@prisma/client';
import {
  REPEAT_SYNTHESIS_FOCI,
  Rarity,
  type HybridGuidance,
  type RepeatSynthesisFocus,
} from '@dino-park/shared';
import {
  getTechnology,
  facilityQuote,
  getResearchFacilityUpgrade,
  getBuildingById,
  getDinosaurById,
  canPairExperimentalHybridParents,
  getExperimentalHybridDesign,
  leaderSynthesisGold,
  hybridGuidanceOdds,
} from '@dino-park/game-data';
import { readResearch } from '../research/read-research';
import {
  quoteResearchRank,
  RESEARCH_FACILITY_IDS,
  isConnectedResearch,
} from '../research/technology-progress';
import { lineageKey } from '../experimental-hybrid/experimental-hybrid-records';

export type ProtectedCost = {
  key: string;
  gold: number;
  title: string;
  wood: number;
  stone: number;
};
type Tx = Prisma.TransactionClient;
export async function investmentCost(
  tx: Tx,
  userId: string,
  now: Date,
  key: string,
): Promise<ProtectedCost | undefined> {
  if (key === 'none') return { key, gold: 0, title: '보호할 목표 없음', wood: 0, stone: 0 };
  const [kind, id, raw, focus, tier, ...guidance] = key.split(':');
  if (kind === 'hybrid') {
    if (
      !REPEAT_SYNTHESIS_FOCI.includes(focus as RepeatSynthesisFocus) ||
      !(tier === Rarity.EPIC || tier === Rarity.LEGENDARY)
    )
      return;
    const parents = await tx.dinosaur.findMany({
      where: { park: { userId }, id: { in: [id, raw] }, isRelief: false },
    });
    const [a, b] = [id, raw].map((x) =>
      getDinosaurById(parents.find((d) => d.id === x)?.speciesId ?? ''),
    );
    if (!a || !b || !canPairExperimentalHybridParents(a, b)) return;
    const parkId = parents[0].parkId;
    const recipe = await tx.experimentalHybridLineage.findUnique({
      where: { key: lineageKey([a.id, b.id], focus, tier) },
      select: { id: true },
    });
    const known =
      recipe &&
      (await tx.experimentalHybridRecipe.findUnique({
        where: { parkId_lineageId: { parkId, lineageId: recipe.id } },
      }));
    const { context } = await readResearch(tx, userId, now);
    const design = getExperimentalHybridDesign(
      a,
      b,
      focus as RepeatSynthesisFocus,
      tier,
      !!known,
      context.completed,
      context.labLevel,
    );
    if (!design) return;
    if (guidance.length) {
      const [environment, quality] = guidance;
      if (
        guidance.length !== 2 ||
        !hybridGuidanceOdds(
          design.species,
          {
            environment: environment as HybridGuidance['environment'],
            quality: Number(quality),
          },
          context.labLevel,
          context.completed,
        )
      )
        return;
    }
    return {
      key,
      title: a.nameKo + ' × ' + b.nameKo,
      gold: leaderSynthesisGold(design.cost.gold, context.leaderId, tier),
      wood: 0,
      stone: 0,
    };
  }
  const level = Number(raw);
  const { park, pending, context } = await readResearch(tx, userId, now);
  if (kind === 'facility' && RESEARCH_FACILITY_IDS.some((t) => t === id)) {
    const facility = park.buildings.find((b) => b.typeId === id);
    const next = getResearchFacilityUpgrade(id, level);
    if (!next || level !== (facility?.level ?? 0) + 1 || (facility && facility.status !== 'ACTIVE'))
      return;
    return {
      key,
      title: (getBuildingById(id)?.nameKo ?? id) + ' Lv.' + level,
      ...facilityQuote(next, context.completed).costs,
    };
  }
  const tech = getTechnology(id);
  const rank = tech?.ranks.find((r) => r.level === level);
  if (
    kind === 'tech' &&
    tech &&
    rank &&
    isConnectedResearch(id, level) &&
    level === (context.completed.get(id) ?? 0) + 1 &&
    !pending.some((j) => j.technologyId === id)
  ) {
    const { costs } = quoteResearchRank(tech, rank, context);
    return { key, title: tech.name + ' Lv.' + level, ...costs };
  }
}
export function sameCost(left: ProtectedCost, right?: ProtectedCost) {
  return (
    !!right &&
    left.key === right.key &&
    left.gold === right.gold &&
    left.wood === right.wood &&
    left.stone === right.stone
  );
}
