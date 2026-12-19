import type { BoundaryTile as Point } from './park-boundary.types';
import type { HabitatEnrichmentPlacement as Plant } from './park-habitat-enrichment.types';

/** Plans contain geometry and player choices only. Prices, eligibility and visitors are live. */
export type WorkshopShape = {
  roads: Point[];
  homes: { tiles: Point[]; plants: Plant[] }[];
  signs: Point[];
};
export type WorkshopDraft =
  | {
      feature: 27;
      home: string;
      roads: Point[];
      removed?: Point[];
      deck?: string;
      anchor?: Point;
      plants?: Plant[];
    }
  | { feature: 28; tiles: Point[] }
  | { feature: 29 | 39 | 43; first: string; last?: string; via?: Point }
  | { feature: 34; out: string; incoming: string }
  | { feature: 36; jobs: string[] }
  | { feature: 37; plants: Plant[]; home: string; flip: boolean; width: number }
  | { feature: 42; jobs: string[]; figure?: string; post?: string }
  | { feature: 47; shape: WorkshopShape; anchor: Point }
  | { feature: 48; first: string; via?: Point; incident: 'face' | 'bus' };
export type WorkshopPlan = WorkshopDraft & { zone: string; slot: number };
export type DesignWorkshopData = {
  plans: WorkshopPlan[];
  outline?: { zone: string; tiles: Point[] };
};
export type WorkshopPreview = {
  feature: number;
  zone: string;
  slot: number;
  title: string;
  lines: string[];
  issue?: string;
  path?: Point[];
  points?: Point[];
  collision?: Point[];
  removed?: Point[];
  plants?: Plant[];
  signs?: Point[];
  steps?: { at: number; label: string; point: Point }[];
};
export type WorkshopReport = {
  land: Point[];
  roads: Point[];
  blocked: Point[];
  plots: { id: string; tiles: Point[]; plants: Plant[]; habitat: boolean; branch: boolean }[];
  animals: { id: string; name: string; home?: string; tile?: Point }[];
  jobs: { id: string; name: string }[];
  figures: { id: string; name: string; posts: string[] }[];
  previews: WorkshopPreview[];
};
