import {
  DinosaurCategory,
  DinosaurOrigin,
  DinosaurSize,
  Rarity,
  type DinosaurSpecies,
  type DinosaurWelfareTraits,
} from '@dino-park/shared';
import ecology from '../expedition/ecosystem.generated.json';

const { SMALL, MEDIUM, LARGE, GIANT } = DinosaurSize;
// Game footprints follow body plan. Rarity determines the economy and incubation, not body size.
const tiny = new Set(['shuvuuia', 'mononykus', 'microraptor']);
const small = new Set([
  'hypsilophodon',
  'dryosaurus',
  'lesothosaurus',
  'psittacosaurus',
  'orodromeus',
  'struthiomimus',
  'ornithomimus',
  'protoceratops',
  'bagaceratops',
  'minmi',
  'ornitholestes',
  'masiakasaurus',
  'pterodactylus',
  'dorygnathus',
  'jeholopterus',
  'scaphognathus',
  'sordes',
  'darwinopterus',
  'campylognathoides',
  'batrachognathus',
  'wukongopterus',
  'keichousaurus',
  'lariosaurus',
  'placodus',
  'mixosaurus',
  'cartorhynchus',
  'saurichthys',
  'dapedium',
  'enchodus',
  'cladoselache',
  'cyamodus',
  'henodus',
  'psephoderma',
  'odontochelys',
  'toxochelys',
  'stethacanthus',
]);
const large = new Set([
  'gryposaurus',
  'lambeosaurus',
  'centrosaurus',
  'styracosaurus',
  'chasmosaurus',
  'pachyrhinosaurus',
  'hypacrosaurus',
  'sauropelta',
  'euoplocephalus',
  'pinacosaurus',
  'saichania',
  'lurdusaurus',
  'dacentrurus',
  'amargasaurus',
  'saltasaurus',
  'tarchia',
  'gigantoraptor',
  'irritator',
  'torvosaurus',
  'albertosaurus',
  'gorgosaurus',
  'yutyrannus',
  'abelisaurus',
  'alioramus',
  'anhanguera',
  'guidraco',
  'ornithocheirus',
  'thalassodromeus',
  'tupuxuara',
  'alanqa',
  'cearadactylus',
  'platecarpus',
  'ophthalmosaurus',
  'eurhinosaurus',
  'cryptoclidus',
  'dolichorhynchops',
  'halisaurus',
  'xiphactinus',
  'dorudon',
  'protostega',
  'metriorhynchus',
  'geosaurus',
  'tanystropheus',
  'archelon',
  'cretoxyrhina',
  'edestus',
  'acrophyseter',
  'dakosaurus',
  'globidens',
  'dunkleosteus',
  'helicoprion',
]);
const giant = new Set([
  'shantungosaurus',
  'mamenchisaurus',
  'rebbachisaurus',
  'alamosaurus',
  'giraffatitan',
  'supersaurus',
  'puertasaurus',
  'paralititan',
  'mapusaurus',
  'arambourgiania',
  'cryodrakon',
  'temnodontosaurus',
  'cymbospondylus',
  'albertonectes',
  'styxosaurus',
  'thalassomedon',
  'prognathodon',
  'plotosaurus',
  'ptychodus',
  'shastasaurus',
  'himalayasaurus',
  'pliosaurus',
  'leedsichthys',
  'basilosaurus',
  'thalattoarchon',
  'ichthyotitan',
]);

const desert = new Set(['protoceratops', 'bagaceratops', 'pinacosaurus', 'saichania', 'tarchia']);
function habitats(id: string, group: DinosaurCategory, size: DinosaurSize) {
  if (group === DinosaurCategory.PTEROSAUR) return ['pterosaur-dome'];
  if (group === DinosaurCategory.MARINE) return ['marine-aquarium'];
  if (group === DinosaurCategory.CARNIVORE) return ['carnivore-zone'];
  if (size === GIANT) return ['giant-plains'];
  if (desert.has(id)) return ['grassland', 'desert'];
  return size === LARGE ? ['grassland'] : ['grassland', 'forest'];
}

// Exceptions describe care requirements, never pairings or outcomes. The shared
// welfare engine still decides which residents can live together and computes stress.
const herd = new Set([
  'gryposaurus',
  'lambeosaurus',
  'hypacrosaurus',
  'stenopterygius',
  'ophthalmosaurus',
]);
const territorial = new Set([
  'torvosaurus',
  'dakosaurus',
  'dunkleosteus',
  'cretoxyrhina',
  'acrophyseter',
]);
export function surveyCareTraits({
  id,
  category,
  size,
}: DinosaurSpecies): Partial<DinosaurWelfareTraits> {
  if (tiny.has(id)) return { size: 'tiny', companions: 1 };
  if (territorial.has(id)) return { policy: 'solitary', sensitivity: 'sensitive' };
  if (size === GIANT) return { sensitivity: 'sensitive' };
  if (desert.has(id)) return { sensitivity: 'adaptive' };
  if (herd.has(id) || (category === DinosaurCategory.HERBIVORE && size === SMALL))
    return { companions: 1 };
  if (category === DinosaurCategory.PTEROSAUR && size !== LARGE)
    return { companions: 1, sensitivity: size === SMALL ? 'normal' : 'sensitive' };
  return {};
}

// Medium-animal budgets in the existing catalog's range, before size and care costs.
const budget = {
  [Rarity.COMMON]: [46, 3, 13],
  [Rarity.UNCOMMON]: [74, 10, 21],
  [Rarity.RARE]: [142, 19, 39],
  [Rarity.EPIC]: [248, 35, 65],
  [Rarity.LEGENDARY]: [435, 67, 110],
};
const scale = { [SMALL]: 0.84, [MEDIUM]: 1, [LARGE]: 1.1, [GIANT]: 1.2 };

export function buildFreeSurveySpecies(
  hatchTimes: Record<Rarity, number>,
  spaces: Record<DinosaurSize, number>,
): DinosaurSpecies[] {
  return ecology.additions.map(([id, nameKo, name, group, grade, motif]) => {
    const category = Object.values(DinosaurCategory).find((v) => v === group);
    const rarity = Object.values(Rarity).find((v) => v === grade);
    if (!category || category === DinosaurCategory.HYBRID || !rarity || !motif)
      throw new Error('Invalid free survey species ' + id);
    const size =
      tiny.has(id) || small.has(id)
        ? SMALL
        : giant.has(id)
          ? GIANT
          : large.has(id)
            ? LARGE
            : MEDIUM;
    const [revenue, popularity, cost] = budget[rarity];
    const premium = category === DinosaurCategory.CARNIVORE || category === DinosaurCategory.MARINE;
    const factor = scale[size] * (premium ? 1.1 : 1);
    return {
      id,
      nameKo,
      name,
      origin: DinosaurOrigin.NATURAL,
      category,
      rarity,
      size,
      stats: {
        baseRevenue: Math.round(revenue * factor),
        popularity: Math.round(popularity * factor),
        maintenanceCost: Math.round(cost * factor),
        space: spaces[size],
      },
      habitat: habitats(id, category, size),
      hatchTime: hatchTimes[rarity],
      unlockCondition: {
        type: 'exploration',
        value: 'free-survey',
        description: '탐험가 자유 조사',
      },
      description: motif,
    };
  });
}
