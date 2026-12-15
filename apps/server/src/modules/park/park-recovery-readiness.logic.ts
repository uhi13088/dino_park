import { habitatMatchesSpecies } from '@dino-park/game-data';
import type { Dinosaur } from '@prisma/client';
import { resolveDinosaurSpecies, STARTER_PARK } from '@dino-park/game-data';
import {
  PARK_ADMISSION,
  getOfflineAdmissionRate,
  getOfflineMaintenanceRate,
} from '@dino-park/shared';
import { assessPlacement } from '../dinosaur/dinosaur.service';
import {
  admissionResearch,
  admissionSnapshot,
  firstExhibitionSelection,
  footprint,
  type AdmissionDinosaur,
  type AdmissionWorld,
} from './park-admission.logic';

type Snapshot = ReturnType<typeof admissionSnapshot>;

export const recoveryWorld = {
  buildings: true,
  dinosaurs: true,
  technologyResearch: admissionResearch,
  firstSynthesis: firstExhibitionSelection,
} as const;

export function candidate(parkId: string, speciesId: string, at: number): Dinosaur {
  const now = new Date(at);
  return {
    ...STARTER_PARK.dinosaur,
    id: `recovery-preview-${speciesId}`,
    parkId,
    speciesId,
    nickname: null,
    level: 1,
    exp: 0,
    happiness: 100,
    hunger: 0,
    intimacy: 0,
    competitiveStats: null,
    hybridSpecies: null,
    careProgress: null,
    isRelief: false,
    createdAt: now,
    updatedAt: now,
    lastFedAt: now,
  };
}

export function ordinaryWorld(world: AdmissionWorld) {
  return {
    ...world,
    isOpen: true,
    recoveryOpening: null,
    dinosaurs: world.dinosaurs.filter(({ isRelief }) => !isRelief),
  };
}

export function canSustain(snapshot: Snapshot, parkLevel: number) {
  const arrivals = getOfflineAdmissionRate(snapshot.visitorsPerMinute, parkLevel);
  return (
    arrivals * PARK_ADMISSION.offlineTicketPrice * 60 >
      snapshot.hourlyMaintenance * getOfflineMaintenanceRate(parkLevel) &&
    snapshot.visitorsPerMinute * PARK_ADMISSION.ticketPrice * 60 > snapshot.hourlyMaintenance
  );
}

export function safeExhibit(world: AdmissionWorld, snapshot: Snapshot, at: number) {
  for (const [habitatId, { dinosaurIds }] of snapshot.exhibits) {
    for (const id of dinosaurIds) {
      const dinosaur = world.dinosaurs.find((entry) => entry.id === id);
      if (!dinosaur || dinosaur.isRelief) continue;
      const tile = { x: dinosaur.positionX, y: dinosaur.positionY };
      if (assessPlacement(world, dinosaur, tile, at)?.status === 'allowed')
        return { dinosaurId: id, habitatId };
    }
  }
  return undefined;
}

export function usableHabitat(
  world: AdmissionWorld,
  snapshot: Snapshot,
  dinosaur: AdmissionDinosaur,
  at: number,
  grassOnly = false,
) {
  const species = resolveDinosaurSpecies(dinosaur);
  if (!species) return undefined;
  for (const habitat of world.buildings) {
    if (!snapshot.connectedHabitatIds.includes(habitat.id)) continue;
    if (grassOnly && habitat.typeId !== STARTER_PARK.buildings[0].typeId) continue;
    if (!habitatMatchesSpecies(species, habitat)) continue;
    for (const tile of footprint(habitat)) {
      if (assessPlacement(world, dinosaur, tile, at)?.status === 'allowed')
        return { habitatId: habitat.id, positionX: tile.x, positionY: tile.y };
    }
  }
  return undefined;
}
