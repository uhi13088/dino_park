import {
  BUILDING_DATA,
  FUEL_DEPOT_TYPE_ID,
  METAL_WORKSHOP_TYPE_ID,
  SECURITY_CENTER_TYPE_ID,
} from '@dino-park/game-data';
import {
  BuildingCategory,
  FIRST_HYBRID_HABITAT_ID,
  FIRST_HYBRID_LAB_ID,
  FIRST_HYBRID_SPECIES_ID,
  PARK_ADMISSION,
  PARK_DINOSAUR_RIDES,
  type BuildingResponse,
} from '@dino-park/shared';
import { buildingIds } from './buildingRasterManifest.json';

const dinosaurArt = [
  'parasaurolophus',
  'iguanodon',
  'triceratops',
  'stegosaurus',
  FIRST_HYBRID_SPECIES_ID,
];
const placeholder = (id: string) => `/assets/placeholders/${id}.svg`;
const buildingRaster = (id: string) => `/assets/buildings/${id}.webp`;
const platformDefault = '/assets/buildings/viewing-platform.webp';
const platformCovered = '/assets/buildings/viewing-platform-lv5.webp';
const parasaurolophusFolder = '/assets/dinosaurs/parasaurolophus';

export const entranceGateId = PARK_ADMISSION.entranceTypeId;
export const isParkEntrance = (typeId: string) => typeId === entranceGateId;
const openGatePath = '/assets/buildings/entrance-pavilion-bay-open.webp';
const closedGatePath = '/assets/buildings/entrance-pavilion-bay-closed.webp';
export const entranceGateThumbnail = (isOpen = false): string =>
  isOpen ? openGatePath : closedGatePath;
export type BuildingRaster = { path: string; groundAnchorY?: number };
const rideStationArtwork = { path: buildingRaster('visitor-tour-train') } satisfies BuildingRaster;

export function getBuildingArtworkSpan({ width, height }: { width: number; height: number }) {
  const tiles = Math.min(width, height);
  // Leave some ground visible between buildings on adjacent tiles.
  const inset = Math.min(0.16, tiles / 8);
  return tiles - 2 * inset;
}

export function getBuildingGroundAnchor(width: number, height: number, raster?: BuildingRaster) {
  return raster?.groundAnchorY ?? Math.max(0.5, 1 - width / (4 * height));
}

export const HABITAT_FENCE_UPGRADE_LEVEL = 5;
export const SAFARI_CARNIVORE_FENCE_HEIGHT = 32;
export const safariGatePylonArtwork = {
  path: buildingRaster('safari-security-pylon'),
  groundAnchorY: 0.9,
  width: 36,
};
const reinforcedHabitatArtwork = new Map<string, BuildingRaster>(
  [
    'habitat-grassland',
    'habitat-forest',
    'habitat-carnivore',
    FIRST_HYBRID_HABITAT_ID,
    'habitat-desert',
    'habitat-volcanic',
    'habitat-glacier',
  ].map((typeId) => [typeId, { path: buildingRaster(`${typeId}-lv5`) }]),
);

const existingBuildingArtwork = new Map<string, BuildingRaster>([
  [entranceGateId, { path: closedGatePath }],
  [PARK_ADMISSION.platformTypeId, { path: platformDefault }],
  [FIRST_HYBRID_LAB_ID, { path: buildingRaster(FIRST_HYBRID_LAB_ID), groundAnchorY: 0.644 }],
  [
    'production-lumberyard',
    { path: buildingRaster('production-lumberyard'), groundAnchorY: 0.748 },
  ],
  ['production-quarry', { path: buildingRaster('production-quarry'), groundAnchorY: 0.664 }],
  [METAL_WORKSHOP_TYPE_ID, { path: buildingRaster(METAL_WORKSHOP_TYPE_ID), groundAnchorY: 0.71 }],
  [FUEL_DEPOT_TYPE_ID, { path: buildingRaster(FUEL_DEPOT_TYPE_ID), groundAnchorY: 0.61 }],
  ['habitat-carnivore', { path: buildingRaster('habitat-carnivore-electric') }],
  [
    SECURITY_CENTER_TYPE_ID,
    { path: buildingRaster(SECURITY_CENTER_TYPE_ID), groundAnchorY: 0.664 },
  ],
]);

const starterHabitats = ['habitat-grassland', FIRST_HYBRID_HABITAT_ID];
const deliveredRasters = new Set<string>(buildingIds);
export const buildingRasterArtwork = new Map<string, BuildingRaster>([
  ...Array.from(existingBuildingArtwork),
  ...BUILDING_DATA.filter(
    ({ id, category }) =>
      category !== BuildingCategory.DECORATION &&
      !existingBuildingArtwork.has(id) &&
      deliveredRasters.has(id),
  ).map(({ id }): [string, BuildingRaster] => [id, { path: buildingRaster(id) }]),
]);

export const starterHabitatTexturePaths = starterHabitats
  .filter((id) => buildingRasterArtwork.has(id))
  .map(buildingRaster);

export const parasaurolophusArtwork = {
  speciesId: 'parasaurolophus',
  placeholder: placeholder('parasaurolophus'),
  idle: `${parasaurolophusFolder}/idle.webp`,
  walk: [
    'walk-01.webp',
    'walk-02.webp',
    'walk-03.webp',
    'walk-04.webp',
    'walk-05.webp',
    'walk-06.webp',
  ].map((name) => `${parasaurolophusFolder}/${name}`),
};

export const dinosaurRasterArtwork = new Map([
  [parasaurolophusArtwork.speciesId, { path: parasaurolophusArtwork.idle, width: 66 }],
  ['iguanodon', { path: '/assets/dinosaurs/iguanodon/idle.webp', width: 76 }],
  ['edmontosaurus', { path: '/assets/dinosaurs/edmontosaurus/idle.webp', width: 90 }],
  ['triceratops', { path: '/assets/dinosaurs/triceratops/idle.webp', width: 78 }],
  ['stegosaurus', { path: '/assets/dinosaurs/stegosaurus/idle.webp', width: 96 }],
  ['tyrannosaurus-rex', { path: '/assets/dinosaurs/tyrannosaurus-rex/idle.webp', width: 112 }],
  [FIRST_HYBRID_SPECIES_ID, { path: '/assets/dinosaurs/stegoceratops/idle.webp', width: 86 }],
]);

export const parkTexturePaths = [
  ...[...dinosaurArt, ...starterHabitats].map(placeholder),
  ...new Set(Array.from(existingBuildingArtwork.values(), ({ path }) => path)),
  openGatePath,
  platformCovered,
];

export const fallbackBuildingArtwork = (typeId: string) =>
  placeholder(starterHabitats.includes(typeId) ? typeId : 'habitat-grassland');

export const fallbackDinosaurArtwork = (speciesId: string) =>
  dinosaurArt.includes(speciesId) ? placeholder(speciesId) : parasaurolophusArtwork.placeholder;

export function hybridArtworkUrl(path: string) {
  const apiBase = import.meta.env.VITE_API_URL || '/api';
  return path.startsWith('/api/experimental-hybrids/art/')
    ? apiBase.replace(/\/$/, '') + path.slice(4)
    : path;
}

export const dinosaurArtwork = (
  speciesId: string,
  hybrid?: { artwork: { idleUrl: string } | null },
) =>
  hybrid?.artwork
    ? hybridArtworkUrl(hybrid.artwork.idleUrl)
    : (dinosaurRasterArtwork.get(speciesId)?.path ?? fallbackDinosaurArtwork(speciesId));

export function hasHabitatFenceUpgrade(typeId: string): boolean {
  return reinforcedHabitatArtwork.has(typeId);
}

export function getCompletedBuildingArtworkLevel({
  level,
  status,
}: Pick<BuildingResponse, 'level' | 'status'>): number {
  return Math.max(1, level - Number(status.toUpperCase() === 'UPGRADING'));
}

export function getBuildingRasterArtwork(
  typeId: string,
  completedLevel = 1,
): BuildingRaster | undefined {
  if (typeId === PARK_DINOSAUR_RIDES.buildingTypeId) return rideStationArtwork;
  const reinforced =
    completedLevel >= HABITAT_FENCE_UPGRADE_LEVEL
      ? reinforcedHabitatArtwork.get(typeId)
      : undefined;
  return reinforced ?? buildingRasterArtwork.get(typeId);
}

export function buildingArtwork(typeId: string, completedLevel = 1, gateOpen = false): string {
  if (typeId === PARK_ADMISSION.platformTypeId) {
    return completedLevel >= 5 ? platformCovered : platformDefault;
  }
  if (isParkEntrance(typeId)) return entranceGateThumbnail(gateOpen);
  return getBuildingRasterArtwork(typeId, completedLevel)?.path ?? fallbackBuildingArtwork(typeId);
}
