import { dinosaurWelfareProfile } from '../habitat-welfare';
import { getDinosaurOrigin } from '../codex';
import {
  PARK_DINOSAUR_RIDES,
  Rarity,
  type DinosaurSpecies,
  type DinosaurCompetitiveStats,
  type ExperimentalHybridIdentity,
} from '@dino-park/shared';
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

// Only reviewed saddle supports are cleared. A new catalogue entry stays locked by default.
const supportedBacks = new Set([
  'maiasaura',
  'muttaburrasaurus',
  'sinoceratops',
  'diplodocus',
  'apatosaurus',
  'patagotitan',
  'camptosaurus',
  'gryposaurus',
  'chasmosaurus',
  'pachyrhinosaurus',
  'lambeosaurus',
  'hypacrosaurus',
  'shantungosaurus',
  'mamenchisaurus',
  'alamosaurus',
  'giraffatitan',
  'supersaurus',
  'puertasaurus',
  'rebbachisaurus',
  'paralititan',
  'lurdusaurus',
]);

export function rideCandidate(
  species: DinosaurSpecies,
  hybrid: ExperimentalHybridIdentity | null,
  stats: DinosaurCompetitiveStats | null,
) {
  const standard = getRideSpecies(species.id);
  if (standard) return { ...standard, training: undefined };
  if (!hybrid && getDinosaurOrigin(species) !== 'natural') return;
  const profile = dinosaurWelfareProfile(species, hybrid);
  if (
    profile.group !== (hybrid ? 'managed-herbivore' : 'herbivore') ||
    profile.policy !== 'group' ||
    profile.size === 'tiny' ||
    profile.size === 'small'
  )
    return;
  const sensitive = profile.sensitivity === 'sensitive';
  const bonus = species.rarity === Rarity.LEGENDARY ? 5 : 0;
  const supports = (id: string) => supportedBacks.has(id) || RIDABLE_SPECIES_IDS.has(id);
  const safe = hybrid
    ? hybrid.parentSpeciesIds?.length === 2 && hybrid.parentSpeciesIds.every(supports)
    : supports(species.id);
  const reason = !safe
    ? '안장 지지력과 승하차 안전성이 확인되지 않았어요.'
    : hybrid && (!stats || stats.aggression - bonus > 45 || stats.stamina - bonus < 55)
      ? '등급 보너스를 뺀 공격성 45 이하, 체력 55 이상이 필요해요.'
      : null;
  return {
    speciesId: species.id,
    name: species.nameKo,
    rarity: species.rarity,
    ticketGold: ticketByRarity[species.rarity],
    training: {
      unlockLevel: sensitive ? 35 : hybrid ? 20 : 10,
      seconds: sensitive ? 3600 : 1800,
      gold: sensitive ? 600 : 300,
      reason,
    },
  };
}
