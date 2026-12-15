import { gridToScreen } from './IsometricGrid';

export {
  HARBOR_PIER_LANDFALL,
  HARBOR_PIER_HEAD,
  getHarborTrail,
  interpolateHarborPoint,
} from '@dino-park/shared';

type Point = { x: number; y: number };

export const projectHarborTrail = (trail: readonly Point[]) =>
  trail.map(({ x, y }) => gridToScreen(x, y));
