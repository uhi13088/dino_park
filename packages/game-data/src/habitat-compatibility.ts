import { DinosaurCategory, DinosaurSize, type DinosaurSpecies } from '@dino-park/shared';

export const GIANT_CARE_RESEARCH = 'care-giant';
export const GIANT_EXHIBITION_SPECIES = ['brachiosaurus', 'diplodocus', 'argentinosaurus'] as const;
const plain = /^giant-plains(?:-lv(\d+))?$/;

// The old giant-plains tags describe a section inside an expanded grassland.
// Large herbivores such as Triceratops must keep their ordinary grassland access.
export function giantPastureLevel(species?: DinosaurSpecies) {
  if (species?.size !== DinosaurSize.GIANT || species.category !== DinosaurCategory.HERBIVORE)
    return 0;
  for (const tag of species.habitat) {
    const match = tag.match(plain);
    if (match) return Number(match[1] ?? 1);
  }
  return 0;
}

const extraHabitats: Record<string, string[]> = {
  ceratosaurus: ['volcanic'],
  majungasaurus: ['volcanic'],
  carnotaurus: ['volcanic'],
  acrocanthosaurus: ['volcanic'],
  edmontosaurus: ['glacier'],
  pachycephalosaurus: ['glacier'],
  utahraptor: ['glacier'],
};
// Field-guide labels describe variations of a buildable habitat. Preserve
// the required level of the variation when mapping it to a building.
function habitatRequirements(species: DinosaurSpecies) {
  const requirements = new Map<string, number>();
  for (const tag of [...species.habitat, ...(extraHabitats[species.id] ?? [])]) {
    const [, biome, minimum] = tag.match(/^(.+?)(?:-lv(\d+))?$/) ?? [];
    if (!biome) continue;
    const kind =
      biome === 'giant-plains'
        ? 'grassland'
        : ['aviary', 'sky-dome', 'sky-dome-special'].includes(biome)
          ? 'pterosaur-dome'
          : biome === 'large-marine'
            ? 'marine-aquarium'
            : species.category === DinosaurCategory.CARNIVORE &&
                [
                  'raptor-zone',
                  'carnivore-zone',
                  'forest-isolation',
                  'large-carnivore-zone',
                  'wetland',
                  'riverside',
                  'trex-isolation',
                  'large-carnivore-isolation',
                  'special-isolation',
                ].includes(biome)
              ? 'carnivore'
              : biome;
    const type = 'habitat-' + kind;
    requirements.set(type, Math.min(requirements.get(type) ?? Infinity, Number(minimum ?? 1)));
  }
  return requirements;
}
export function giantPermit(species?: DinosaurSpecies) {
  if (!species || species.size !== DinosaurSize.GIANT) return 0;
  if (giantPastureLevel(species)) return 1;
  return species.category === DinosaurCategory.CARNIVORE ? 2 : 3;
}
export function habitatTypesForSpecies(species?: DinosaurSpecies) {
  return species ? [...habitatRequirements(species).keys()] : [];
}
export function minimumHabitatLevel(species: DinosaurSpecies, typeId: string) {
  return habitatRequirements(species).get(typeId);
}
export function habitatMatchesSpecies(
  species: DinosaurSpecies | undefined,
  building: { typeId: string; level: number },
) {
  if (!species) return false;
  return building.level >= (minimumHabitatLevel(species, building.typeId) ?? Infinity);
}
