import {
  getIslandArtFrame,
  getIslandCoast,
  islandCoast,
  projectIslandArt,
  type ParkIslandLayout,
} from '@dino-park/shared';
import { gridToScreen } from './IsometricGrid';

export {
  containsIslandLand,
  getIslandCoastClearance,
  getIslandArtFrame,
  getIslandCoast,
  islandArtFrame,
  islandCoast,
  projectIslandArt,
} from '@dino-park/shared';

export const PARK_MEADOW_SITE = { x: 12, y: -4 } as const;

export const PARK_ISLAND_TERRAIN_PATH = '/assets/environment/park-island-terrain.webp';

export const islandScreenCoast = islandCoast.map(({ x, y }) => gridToScreen(x, y));
export function getIslandScreenCoast(layout: ParkIslandLayout) {
  return layout === 'legacy'
    ? islandScreenCoast
    : getIslandCoast(layout).map(({ x, y }) => gridToScreen(x, y));
}

export function getIslandScreenBounds(layout: ParkIslandLayout = 'legacy') {
  const frame = getIslandArtFrame(layout);
  return {
    left: frame.x,
    top: frame.y,
    right: frame.x + frame.width,
    bottom: frame.y + frame.height,
  };
}

// Frame the starter parcel and the bay's near shore, with the gate close to the
// horizontal center. Anchor the crop to the coastline rather than the ferry route.
const starterSceneTopLeft = projectIslandArt({ x: 337, y: 486 });
const starterSceneBottomRight = projectIslandArt({ x: 481, y: 591 });
export const starterParkSceneBounds = Object.freeze({
  left: starterSceneTopLeft.x,
  top: starterSceneTopLeft.y,
  right: starterSceneBottomRight.x,
  bottom: starterSceneBottomRight.y,
});

export function getStarterParkSceneBounds(layout: ParkIslandLayout) {
  // Fit the starter fence, the front walk and the pier together in landscape.
  return layout === 'legacy'
    ? starterParkSceneBounds
    : { left: -145, top: -365, right: 1410, bottom: 670 };
}
