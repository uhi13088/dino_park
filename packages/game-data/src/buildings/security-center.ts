import plans from './exhibit-facilities.generated.json';
import welfare from '../habitat-welfare.generated.json';

export const SECURITY_CENTER_TYPE_ID = 'operation-security-center';
export const MARINE_AQUARIUM_TYPE_ID = 'habitat-marine-aquarium';
export const AVIARY_ID = 'habitat-pterosaur-dome';
export const AVIARY_STAGES = welfare.aviary;

interface ExhibitFacility {
  targetLevel: number;
  gold: number;
  materials: Record<string, number>;
  seconds: number;
  maintenanceCost: number;
  afterFirstHero: boolean;
  minimumDurationSeconds: number;
  capacity: number;
  reductionPercent: number;
}

export function exhibitFacilityPlan(typeId: string, level: number): ExhibitFacility | undefined {
  if (typeId === SECURITY_CENTER_TYPE_ID)
    return plans.security[level - 1] as ExhibitFacility | undefined;
  if (typeId === MARINE_AQUARIUM_TYPE_ID)
    return plans.marine[level - 1] as ExhibitFacility | undefined;
  if (typeId === AVIARY_ID) return plans.aerial[level - 1] as ExhibitFacility | undefined;
}

export function exhibitFacilityRequirement(level: number) {
  return level > 20 ? 3 : level > 10 ? 2 : level > 5 ? 1 : 0;
}

export function securityStats(level: number) {
  const plan = exhibitFacilityPlan(SECURITY_CENTER_TYPE_ID, level);
  if (!plan) return undefined;
  return {
    ...plan,
    riskCapacity: plan.capacity,
    hazardousUpkeepReductionPercent: plan.reductionPercent,
  };
}

export const SECURITY_CENTER_LEVEL_ONE_STATS = securityStats(1)!;
export const SECURITY_CENTER_LEVEL_TWO_UPGRADE = securityStats(2)!;

type Offset = { x: number; y: number };

// All domes retain the original 4×4 anchor. A valid larger square may grow on any side.
export function aviaryShape(extra: readonly Offset[] = []) {
  const base = AVIARY_STAGES[0];
  const stage = AVIARY_STAGES.find(
    (s) => s.width * s.height === base.width * base.height + extra.length,
  );
  if (!stage) return;
  const x = Math.min(0, ...extra.map((p) => p.x));
  const y = Math.min(0, ...extra.map((p) => p.y));
  const right = x + stage.width,
    bottom = y + stage.height;
  if (right < base.width || bottom < base.height) return;
  const seen = new Set<string>();
  for (const p of extra) {
    if (
      !Number.isInteger(p.x) ||
      !Number.isInteger(p.y) ||
      p.x < x ||
      p.y < y ||
      p.x >= right ||
      p.y >= bottom ||
      (p.x >= 0 && p.y >= 0 && p.x < base.width && p.y < base.height)
    )
      return;
    const key = p.x + ',' + p.y;
    if (seen.has(key)) return;
    seen.add(key);
  }
  return { ...stage, x, y };
}

export function nextAviaryShapes(extra: readonly Offset[]) {
  const current = aviaryShape(extra);
  const next = current && AVIARY_STAGES[current.stage];
  const base = AVIARY_STAGES[0];
  const shapes: Offset[][] = [];
  if (!current || !next) return shapes;
  for (let dy = 0; dy <= next.height - current.height; dy++) {
    for (let dx = 0; dx <= next.width - current.width; dx++) {
      const tiles: Offset[] = [];
      for (let y = current.y - dy; y < current.y - dy + next.height; y++) {
        for (let x = current.x - dx; x < current.x - dx + next.width; x++) {
          if (x < 0 || y < 0 || x >= base.width || y >= base.height) tiles.push({ x, y });
        }
      }
      shapes.push(tiles);
    }
  }
  return shapes;
}
