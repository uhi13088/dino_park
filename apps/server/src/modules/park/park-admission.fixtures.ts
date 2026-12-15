import type { AdmissionWorld } from './park-admission.logic';
import { BuildingStatus, type Building, type Dinosaur } from '@prisma/client';
import { STEGO_BASE_COMPETITIVE_STATS } from '@dino-park/shared';

export const AT = Date.parse('2026-11-16T00:00:00Z');
export function building(id: string, typeId: string, x: number, y: number): Building {
  return {
    id,
    parkId: 'park',
    typeId,
    level: 1,
    positionX: x,
    positionY: y,
    entranceSide: null,
    isMirrored: false,
    habitatTiles: null,
    habitatEnrichment: null,
    status: BuildingStatus.ACTIVE,
    assignedGreatFigureId: null,
    recoveryLoanGold: 0,
    completesAt: null,
    createdAt: new Date(AT),
    updatedAt: new Date(AT),
  };
}
export function dinosaur(id = 'para', speciesId = 'parasaurolophus'): Dinosaur {
  return {
    id,
    parkId: 'park',
    speciesId,
    nickname: null,
    level: 1,
    exp: 0,
    happiness: 95,
    hunger: 0,
    intimacy: 5,
    positionX: 9,
    positionY: 9,
    isInPark: true,
    isRelief: false,
    competitiveStats: null,
    careProgress: null,
    hybridSpecies: null,
    lastFedAt: new Date(AT),
    createdAt: new Date(AT),
    updatedAt: new Date(AT),
  };
}
export function world(): AdmissionWorld {
  return {
    gridSizeX: 20,
    gridSizeY: 20,
    isOpen: true,
    admissionCareCompleted: true,
    buildings: [
      building('grass', 'habitat-grassland', 8, 8),
      building('gate', 'operation-entrance-gate', 11, 16),
    ],
    dinosaurs: [dinosaur()],
  };
}

export function busyHarborWorld(): AdmissionWorld {
  const park = world();
  park.buildings = park.buildings.filter(({ id }) => id === 'gate');
  park.buildings[0].level = 5;
  park.dinosaurs = [];
  for (const y of [2, 6, 10]) {
    for (const x of [2, 6, 10, 14]) {
      const id = `${x},${y}`;
      park.buildings.push(building(id, 'habitat-grassland', x, y));
      park.dinosaurs.push({
        ...dinosaur(`dino-${id}`),
        positionX: x + 1,
        positionY: y + 1,
        competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 50 },
      });
    }
  }
  return park;
}
