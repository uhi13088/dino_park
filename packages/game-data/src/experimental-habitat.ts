import {
  DinosaurCategory,
  DinosaurOrigin,
  DinosaurSize,
  MaterialQuality,
  type DinosaurSpecies,
  type DinosaurWelfareEnvironment,
  type ExperimentalHybridIdentity,
  type HybridGuidance,
  type HybridGuidanceOdds,
} from '@dino-park/shared';
import { habitatTypesForSpecies, minimumHabitatLevel } from './habitat-compatibility';

export function experimentalHybridEnvironment(
  species: DinosaurSpecies,
): DinosaurWelfareEnvironment | undefined {
  if ((species.origin ?? DinosaurOrigin.NATURAL) !== DinosaurOrigin.NATURAL) return;
  switch (species.category) {
    case DinosaurCategory.HERBIVORE:
    case DinosaurCategory.CARNIVORE:
      return 'land';
    case DinosaurCategory.PTEROSAUR:
      return 'flight';
    case DinosaurCategory.MARINE:
      return 'water';
  }
}

export function canPairExperimentalHybridParents(a: DinosaurSpecies, b: DinosaurSpecies): boolean {
  return a.id !== b.id && !!experimentalHybridEnvironment(a) && !!experimentalHybridEnvironment(b);
}

const facilities = {
  flight: { typeId: 'habitat-pterosaur-dome', tag: 'sky-dome', technologyId: 'care-aerial' },
  water: { typeId: 'habitat-marine-aquarium', tag: 'marine-aquarium', technologyId: 'care-marine' },
};

export function inheritedHybridHabitats(parents: DinosaurSpecies[]) {
  const environments = new Set(parents.map(experimentalHybridEnvironment));
  const habitat: string[] = [];
  if (environments.has('land')) {
    const managed = parents.every((parent) => parent.category === DinosaurCategory.HERBIVORE);
    habitat.push(managed ? 'hybrid-zone' : 'carnivore');
  }
  for (const environment of ['flight', 'water'] as const) {
    if (!environments.has(environment)) continue;
    const { typeId, tag } = facilities[environment];
    const minimum = Math.max(...parents.map((parent) => minimumHabitatLevel(parent, typeId) ?? 1));
    habitat.push(minimum === 1 ? tag : tag + '-lv' + minimum);
  }
  return habitat;
}

export function experimentalHybridEnvironmentForHabitat(
  typeId: string,
): DinosaurWelfareEnvironment | undefined {
  if (typeId === 'habitat-carnivore' || typeId === 'habitat-hybrid-zone') return 'land';
  if (typeId === facilities.flight.typeId) return 'flight';
  if (typeId === facilities.water.typeId) return 'water';
}

export function experimentalHybridHabitatRequirements(species: DinosaurSpecies) {
  if (!Array.isArray(species?.habitat)) return [];
  return habitatTypesForSpecies(species).flatMap((typeId) => {
    const environment = experimentalHybridEnvironmentForHabitat(typeId);
    if (!environment) return [];
    return [
      {
        typeId,
        environment,
        minimumLevel: minimumHabitatLevel(species, typeId) ?? 1,
        care:
          environment === 'land'
            ? undefined
            : { technologyId: facilities[environment].technologyId, level: 1 },
        giantCareLevel: environment !== 'land' && species.size === DinosaurSize.GIANT ? 3 : 0,
        securityPoints: typeId === 'habitat-hybrid-zone' ? 0 : 3,
      },
    ];
  });
}

/** Only affects the dominant environment of a successful birth. */
export function hybridGuidanceOdds(
  species: DinosaurSpecies,
  guidance: HybridGuidance | undefined,
  labLevel: number,
  levels: ReadonlyMap<string, number>,
  experience?: { parentLevels: readonly [number, number]; geneticistLevel: number },
): HybridGuidanceOdds | undefined {
  if (!guidance || ![MaterialQuality.MIDDLE, MaterialQuality.HIGH].includes(guidance.quality))
    return;
  const habitats = experimentalHybridHabitatRequirements(species);
  if (habitats.length !== 2 || !habitats.some((h) => h.environment === guidance.environment))
    return;
  const materialBonus = guidance.quality === MaterialQuality.HIGH ? 20 : 10;
  const labBonus = Math.min(5, Math.max(0, Math.floor((labLevel - 5) / 2)));
  const researchBonus = (levels.get('gene-analysis') ?? 0) >= 3 ? 5 : 0;
  const base = 50 + materialBonus + labBonus + researchBonus;
  const mastery = (level: number) => (level >= 5 ? 2 : level >= 2 ? 1 : 0);
  const [a, b] = experience?.parentLevels ?? [1, 1];
  const level = experience?.geneticistLevel ?? 0;
  // Return only percentage points that were actually applied to this attempt.
  const parentBonus = Math.min(80 - base, mastery(a) + mastery(b));
  const figureBonus = Math.min(
    80 - base - parentBonus,
    level >= 10 ? 3 : level >= 5 ? 2 : level >= 1 ? 1 : 0,
  );
  return {
    environment: guidance.environment,
    quality: guidance.quality,
    materialBonus,
    labBonus,
    researchBonus,
    parentBonus,
    figureBonus,
    chance: base + parentBonus + figureBonus,
  };
}

export function rollHybridAffinity(
  species: DinosaurSpecies,
  random: () => number,
  guidance?: HybridGuidanceOdds,
): ExperimentalHybridIdentity['affinity'] {
  const habitats = experimentalHybridHabitatRequirements(species);
  if (habitats.length !== 2) return;
  const [a, b] = habitats.map((h) => h.environment);
  const target = guidance?.environment === b ? b : a;
  const other = target === a ? b : a;
  const dominant = random() < (guidance?.chance ?? 50) / 100 ? target : other;
  const share = 60 + 10 * Math.min(3, Math.floor(random() * 4));
  return { [dominant]: share, [dominant === a ? b : a]: 100 - share };
}

export function hybridAffinityStress(
  hybrid: ExperimentalHybridIdentity | undefined | null,
  environment: DinosaurWelfareEnvironment | undefined,
) {
  const share = environment && hybrid?.affinity?.[environment];
  return typeof share === 'number' ? Math.max(0, 50 - share) : 0;
}
