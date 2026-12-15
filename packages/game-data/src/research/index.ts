/** 도감 표시와 실제 첫 지정 합성이 함께 사용하는 레시피. */
import type { SynthesisRecipe, SynthesisRule } from '@dino-park/shared';
import { HOUR, MINUTE, MaterialQuality, Rarity, ResearchMaterial } from '@dino-park/shared';

export * from './park-growth';
export * from './progression';

export const SYNTHESIS_RULES: Record<Rarity, SynthesisRule> = {
  [Rarity.COMMON]: { successRate: 0.95, guaranteedAttempt: 2 },
  [Rarity.UNCOMMON]: { successRate: 0.85, guaranteedAttempt: 3 },
  [Rarity.RARE]: { successRate: 0.7, guaranteedAttempt: 3 },
  [Rarity.EPIC]: { successRate: 0.5, guaranteedAttempt: 5 },
  [Rarity.LEGENDARY]: { successRate: 0.1, guaranteedAttempt: 8 },
};

const followupHybridInputs = [
  ['ankylodocus', 'ankylosaurus', 'diplodocus', 24_000, 1],
  ['carnoraptor', 'carnotaurus', 'velociraptor', 28_000, 2],
] as const;

export const FIXED_REPEAT_SYNTHESIS_GATES: Readonly<
  Record<string, { parkLevel?: number; labLevel: number; research?: { id: string; level: number } }>
> = {
  stegoceratops: { labLevel: 1 },
  'parasaurolophus-lux': {
    parkLevel: 15,
    labLevel: 5,
    research: { id: 'gene-analysis', level: 2 },
  },
  ...Object.fromEntries(
    followupHybridInputs.map(([id, , , , level]) => [
      id,
      { labLevel: level === 1 ? 5 : 10, research: { id: 'gene-combination-foundation', level } },
    ]),
  ),
};

export const SYNTHESIS_RECIPES: SynthesisRecipe[] = [
  {
    id: 'stegoceratops',
    resultSpeciesId: 'stegoceratops',
    parentSpeciesIds: ['stegosaurus', 'triceratops'],
    ingredients: [
      { material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 20 },
      { material: ResearchMaterial.CATALYST, quality: MaterialQuality.MIDDLE, amount: 1 },
      { material: ResearchMaterial.CULTURE, quality: MaterialQuality.MIDDLE, amount: 2 },
    ],
    goldCost: 4000,
    durationMs: 30 * MINUTE,
    unlockDescription: '챕터 3-6 연구 해금 · DNA 연구소',
    status: 'first_available',
    firstSynthesisRule: { successRate: 1, guaranteedAttempt: 1 },
  },
  {
    id: 'parasaurolophus-lux',
    resultSpeciesId: 'parasaurolophus-lux',
    parentSpeciesIds: ['parasaurolophus'],
    ingredients: [
      { material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 40 },
      { material: ResearchMaterial.CATALYST, quality: MaterialQuality.MIDDLE, amount: 2 },
      { material: ResearchMaterial.CULTURE, quality: MaterialQuality.MIDDLE, amount: 3 },
      { material: ResearchMaterial.MUTATION_CELL, quality: MaterialQuality.MIDDLE, amount: 2 },
    ],
    goldCost: 10000,
    durationMs: 4 * HOUR,
    unlockDescription: '파크 Lv.15 · DNA 연구소 Lv.5 · 고급 유전자 분석 Lv.2',
    status: 'first_available',
  },
  ...followupHybridInputs.map(([id, firstParent, secondParent, goldCost, rank]) => ({
    id,
    resultSpeciesId: id,
    parentSpeciesIds: [firstParent, secondParent],
    ingredients: [
      { material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 50 },
      { material: ResearchMaterial.CATALYST, quality: MaterialQuality.MIDDLE, amount: 3 },
      { material: ResearchMaterial.CULTURE, quality: MaterialQuality.MIDDLE, amount: 4 },
    ],
    goldCost,
    durationMs: 6 * HOUR,
    unlockDescription: `DNA 연구소 Lv.${rank === 1 ? 5 : 10} · 확장 하이브리드 설계 Lv.${rank}`,
    status: 'first_available' as const,
  })),
  {
    id: 'spinoraptor',
    resultSpeciesId: 'spinoraptor',
    parentSpeciesIds: ['spinosaurus', 'utahraptor'],
    ingredients: [
      { material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 45 },
      { material: ResearchMaterial.CATALYST, quality: MaterialQuality.MIDDLE, amount: 3 },
      { material: ResearchMaterial.CULTURE, quality: MaterialQuality.MIDDLE, amount: 3 },
    ],
    goldCost: 15000,
    durationMs: 4 * HOUR,
    unlockDescription: '원종 보유 · 격리 연구',
    status: 'planned',
  },
  {
    id: 'indominus-rex',
    resultSpeciesId: 'indominus-rex',
    parentSpeciesIds: ['tyrannosaurus-rex', 'velociraptor'],
    ingredients: [
      { material: ResearchMaterial.DNA, quality: MaterialQuality.HIGH, amount: 80 },
      { material: ResearchMaterial.CATALYST, quality: MaterialQuality.HIGH, amount: 3 },
      { material: ResearchMaterial.CULTURE, quality: MaterialQuality.HIGH, amount: 5 },
    ],
    goldCost: null,
    durationMs: null,
    unlockDescription: '챕터 6 이후 연구 · 연구비와 시간 검토 중',
    status: 'draft',
  },
];

export function getSynthesisRecipe(speciesId: string): SynthesisRecipe | undefined {
  return SYNTHESIS_RECIPES.find((recipe) => recipe.resultSpeciesId === speciesId);
}
