import type { HabitatEnrichmentPlacement } from '@dino-park/shared';

export const habitatEnrichmentArtwork = {
  tree: { path: '/assets/environment/woodland-oak.webp', width: 47, anchorY: 0.85 },
  rock: { path: '/assets/environment/woodland-rocks.webp', width: 33, anchorY: 0.72 },
  pond: { path: '/assets/environment/habitat-pond.webp', width: 50, anchorY: 0.52 },
} satisfies Record<
  HabitatEnrichmentPlacement['kind'],
  { path: string; width: number; anchorY: number }
>;
