import { PARK_DINOSAUR_RIDES, Rarity } from '@dino-park/shared';
import { getDinosaurById } from '../dinosaurs';

export const RIDABLE_SPECIES_IDS: ReadonlySet<string> = new Set([
  'parasaurolophus',
  'iguanodon',
  'edmontosaurus',
  'corythosaurus',
  'triceratops',
  'saurolophus',
  'ouranosaurus',
  'nigersaurus',
  'camarasaurus',
  'brachiosaurus',
  'parasaurolophus-lux',
  'argentinosaurus',
  'titanosaurus',
]);

const ticketByRarity: Record<Rarity, number> = {
  [Rarity.COMMON]: 10,
  [Rarity.UNCOMMON]: 15,
  [Rarity.RARE]: 20,
  [Rarity.EPIC]: 25,
  [Rarity.LEGENDARY]: 30,
};

export function getRideSpecies(speciesId: string) {
  if (!RIDABLE_SPECIES_IDS.has(speciesId)) return;
  const species = getDinosaurById(speciesId);
  if (species) {
    return {
      speciesId,
      name: species.nameKo,
      rarity: species.rarity,
      ticketGold: ticketByRarity[species.rarity],
    };
  }
}

export function getParkRideSlotLimit(level: number) {
  return PARK_DINOSAUR_RIDES.venueLevels.filter((required) => required <= level).length;
}

export function getNextParkRideSlotLevel(level: number) {
  return PARK_DINOSAUR_RIDES.venueLevels.find((required) => required > level) ?? null;
}
