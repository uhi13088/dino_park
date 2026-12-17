import type { ScoutMission } from '@dino-park/shared';
import { getTechnology } from '../research/progression';
import {
  SCOUT_MISSIONS,
  SCOUT_REGIONS,
  discoveryEgg,
  getScoutMission,
  getScoutFuelCost,
} from './scout-catalog';
import ecology from './ecosystem.generated.json';

export const SCOUT_TRAINING = [
  { level: 2, labLevel: 5, gold: 2000, seconds: 30 * 60 },
  { level: 3, labLevel: 15, gold: 10000, seconds: 3 * 3600 },
] as const;

function researchRank(id: string, level: number) {
  const tech = getTechnology(id);
  if (!tech?.ranks[level - 1]) throw new Error('Missing discovery research ' + id);
  return { id, level, name: tech.name };
}
export const FREE_SURVEY_STAGES = [
  { id: '', level: 0, name: '기본' },
  researchRank('exp-field-mapping', 1),
  researchRank('exp-frontier-routes', 2),
  researchRank('exp-deep-expedition', 2),
] as const;
export const FREE_SURVEY_TRACKING = researchRank('exp-objective-choice', 2);
export function scoutDiscoveryResearchLevel(research: ReadonlyMap<string, number>) {
  let stage = 0;
  for (const [i, { id, level }] of FREE_SURVEY_STAGES.entries()) {
    if ((research.get(id) ?? 0) >= level) stage = i;
  }
  return stage;
}

// All eligibility checks and costs use the repeatable outcome, never the tutorial discount.
const repeatable = new Map<string, ScoutMission>();
for (const mission of SCOUT_MISSIONS) {
  if (mission.reward.type === 'egg' && !mission.gate?.once)
    repeatable.set(mission.reward.speciesId, mission);
}
for (const [id, , , group, rarity] of ecology.additions) {
  if (repeatable.has(id)) throw new Error('Duplicate free survey egg ' + id);
  repeatable.set(id, discoveryEgg(id, group, rarity));
}
function eggFor(id: string) {
  const m = repeatable.get(id);
  if (!m) throw new Error('Missing egg ' + id);
  return m;
}
export const FREE_SURVEY_SPOTS = SCOUT_REGIONS.filter((area) => area.type === 'discovery').flatMap(
  (area) =>
    area.spots.map(({ id, stars, missionIds }) => {
      const original = missionIds.map((key) => {
        const m = getScoutMission(key);
        if (m?.reward.type !== 'egg') throw new Error('Invalid survey target at ' + id);
        return eggFor(m.reward.speciesId);
      });
      const base = original.reduce((a, b) => (a.gold <= b.gold ? a : b));
      const ids = (ecology.spots as Record<string, string[]>)[id];
      const weights = ecology.slots[stars - 1];
      if (!ids || ids.length !== weights.length || new Set(ids).size !== ids.length)
        throw new Error('Invalid species at ' + id);
      return {
        spotId: id,
        stars,
        gold: base.gold,
        seconds: base.seconds,
        fuel: getScoutFuelCost(id, missionIds[0]),
        // A tutorial/recovery target opens the site after the first hero even if its egg is owned.
        access: original.some((m) => m.gate?.registered) ? [] : original,
        candidates: ids.map((speciesId, i) => {
          const [searchLevel, stage, weight] = weights[i];
          return { speciesId, mission: eggFor(speciesId), searchLevel, stage, weight };
        }),
      };
    }),
);
const byId = new Map(FREE_SURVEY_SPOTS.map((s) => [s.spotId, s]));
export function getFreeSurveySpot(spotId: string) {
  return byId.get(spotId);
}

// Allocate exact basis points with largest remainders and deterministic slot-order ties.
export function surveyBasisPoints(
  slots: readonly (readonly number[])[],
  skill: number,
  research: number,
  excluded: readonly number[] = [],
  focus = -1,
): number[] {
  const weights = slots.map(([s, r, w], i) =>
    skill >= s && research >= r && !excluded.includes(i) ? w : 0,
  );
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return weights;
  const track = weights[focus] > 0 && weights[focus] * 10 < total;
  const mass = track ? 9000 : 10000;
  const denom = track ? total - weights[focus] : total;
  const numerators = weights.map((w, i) => (track && i === focus ? 1000 * denom : w * mass));
  const result = numerators.map((n) => Math.floor(n / denom));
  const residual = 10000 - result.reduce((a, b) => a + b, 0);
  const order = numerators.map((n, i) => [i, n % denom]).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [index] of order.slice(0, residual)) result[index]++;
  return result;
}

export function freeSurveyOdds(
  spotId: string,
  searchLevel: number,
  stage: number,
  excluded: readonly string[] = [],
  focusId?: string,
): number[] {
  const spot = getFreeSurveySpot(spotId);
  if (!spot) return [];
  const omit = spot.candidates.flatMap((c, i) => (excluded.includes(c.speciesId) ? [i] : []));
  const focus = spot.candidates.findIndex((c) => c.speciesId === focusId);
  return surveyBasisPoints(ecology.slots[spot.stars - 1], searchLevel, stage, omit, focus);
}
