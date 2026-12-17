import {
  BUILDING_DATA,
  DINOSAUR_RIDE_BUILDING,
  hasEditableHabitatFence,
  FUEL_DEPOT_TYPE_ID,
  METAL_WORKSHOP_TYPE_ID,
  SECURITY_CENTER_TYPE_ID,
} from '@dino-park/game-data';
import {
  BuildingCategory,
  FIRST_HYBRID_HABITAT_ID,
  FIRST_HYBRID_LAB_ID,
  PARK_ADMISSION,
  type BuildingResponse,
} from '@dino-park/shared';

export const entranceGateId = PARK_ADMISSION.entranceTypeId;
export const isParkEntrance = (typeId: string) => typeId === entranceGateId;
export type BuildingRaster = { path: string; groundAnchorY?: number };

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
// Only ship the approved clay design views. A facility without artwork still
// has its own footprint and label and must not borrow another building's art.
const designs = import.meta.glob<string>('../assets/images/clay-buildings/*-design.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
export const buildingRasterArtwork = new Map<string, BuildingRaster>();
for (const { id, category } of [...BUILDING_DATA, DINOSAUR_RIDE_BUILDING]) {
  if (category === BuildingCategory.DECORATION) continue;
  const path = designs[`../assets/images/clay-buildings/${id}-design.webp`];
  if (path) buildingRasterArtwork.set(id, { path });
}

export function getBuildingRasterArtwork(typeId: string) {
  return buildingRasterArtwork.get(typeId);
}

export function buildingArtwork(typeId: string) {
  return getBuildingRasterArtwork(typeId)?.path;
}

export const parkTexturePaths = [
  'habitat-grassland',
  FIRST_HYBRID_HABITAT_ID,
  'habitat-carnivore',
  PARK_ADMISSION.platformTypeId,
  'amenity-bench',
  FIRST_HYBRID_LAB_ID,
  'production-lumberyard',
  'production-quarry',
  METAL_WORKSHOP_TYPE_ID,
  FUEL_DEPOT_TYPE_ID,
  SECURITY_CENTER_TYPE_ID,
].flatMap((id) => buildingArtwork(id) ?? []);

export const PARA_SPECIES_ID = 'parasaurolophus';

// The approved sheet thumbnails have a white background. They belong in menus,
// never on the terrain. Vite resolves the URLs without preloading all species.
const portraits = import.meta.glob<string>(
  '../../../../docs/assets/reference/tripo/012-083/preview/*.webp',
  { eager: true, query: '?url', import: 'default' },
);

export function hybridArtworkUrl(path: string) {
  const apiBase = import.meta.env.VITE_API_URL || '/api';
  return path.startsWith('/api/experimental-hybrids/art/')
    ? apiBase.replace(/\/$/, '') + path.slice(4)
    : path;
}

// New assets are issued by the game server for one specific lineage. Never
// let an artwork field point a loader at a different lineage or remote host.
export function hybridAssetUrl(
  speciesId: string,
  kind: 'model' | 'sheet',
  path?: string,
): string | undefined {
  if (!path || !/^hybrid-[a-z0-9-]+$/i.test(speciesId)) return;
  if (path !== `/api/experimental-hybrids/art/${speciesId}/${kind}`) return;
  return hybridArtworkUrl(path);
}

export const dinosaurArtwork = (
  speciesId: string,
  hybrid?: { artwork: { idleUrl: string } | null },
): string | undefined =>
  hybrid?.artwork
    ? hybridArtworkUrl(hybrid.artwork.idleUrl)
    : portraits[`../../../../docs/assets/reference/tripo/012-083/preview/${speciesId}.webp`];

export function hasHabitatFenceUpgrade(typeId: string): boolean {
  return hasEditableHabitatFence(typeId);
}

export function getCompletedBuildingArtworkLevel({
  level,
  status,
}: Pick<BuildingResponse, 'level' | 'status'>): number {
  return Math.max(1, level - Number(status.toUpperCase() === 'UPGRADING'));
}
