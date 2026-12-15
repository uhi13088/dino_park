import { getScoutMission, SCOUT_REGIONS } from '@dino-park/game-data';
import { isGrowthSurvey } from './park-growth-evidence';

const spots = new Map(
  SCOUT_REGIONS.flatMap((r) =>
    r.spots.map((s) => [s.id, { region: r.id, stars: s.stars, missions: s.missionIds }] as const),
  ),
);
export const regionFor = (spot?: string) => (spot ? spots.get(spot)?.region : undefined);
export const surveyPrefix = (level: number) => 'survey:' + level + ':';
export const bundlePrefix = 'survey-complete:';
export function priorBundle(saved: Set<string>, level: number) {
  for (let i = level - 1; i >= 20; i--) {
    const prefix = bundlePrefix + i + ':';
    const key = [...saved].find((k) => k.startsWith(prefix));
    if (key) return key.slice(prefix.length).split('|');
  }
  return [];
}
export function surveyHint(level: number) {
  return level < 30
    ? '일반 조사 1건'
    : level < 40
      ? '★2 이상 1건 또는 재료 2지역'
      : level < 45
        ? '★3 이상 1건 또는 재료 3지역'
        : '★4 한 건, 서로 다른 ★3·★2 이상 두 건 또는 재료 4지역';
}
export function surveyResult(
  level: number,
  saved: Set<string>,
  available?: string[],
  allowRepeat = false,
) {
  const prefix = surveyPrefix(level);
  const prior = priorBundle(saved, level);
  const evidence = [...saved]
    .filter((x) => x.startsWith(prefix))
    .map((x) => {
      const [spot, mission] = x.slice(prefix.length).split('|');
      return {
        mission,
        spot,
        stars: spots.get(spot)?.stars ?? 0,
        region: regionFor(spot),
        material: getScoutMission(mission)?.reward.type === 'materials',
      };
    })
    .filter((r) => isGrowthSurvey(r.mission, r.spot));
  const star = level < 30 ? 1 : level < 40 ? 2 : level < 45 ? 3 : 4;
  // A hypothetical alternative must itself be a complete, unlocked route.
  // Check only when the candidate duplicates the previous bundle.
  const other = () => {
    const eligible = new Set(available);
    const options = [...spots].flatMap(([spot, s]) =>
      s.missions
        .filter((m) => eligible.has(m) && isGrowthSurvey(m, spot))
        .map((m) => ({
          mission: m,
          stars: s.stars,
          region: s.region,
          material: getScoutMission(m)?.reward.type === 'materials',
        })),
    );
    const changed = (ids: string[]) => [...ids].sort().join('|') !== prior.join('|');
    if (options.some((o) => o.stars >= star && changed([o.mission]))) return true;
    if (
      star === 4 &&
      options.some(
        (o) =>
          o.stars >= 3 &&
          options.some(
            (x) => x.stars >= 2 && x.mission !== o.mission && changed([x.mission, o.mission]),
          ),
      )
    )
      return true;
    const materials = options.filter((o) => o.material);
    function search(index: number, ids: string[], regions: Set<string>): boolean {
      if (ids.length === star) return changed(ids);
      return materials
        .slice(index)
        .some(
          (m, i) =>
            !regions.has(m.region) &&
            !ids.includes(m.mission) &&
            search(index + i + 1, [...ids, m.mission], new Set([...regions, m.region])),
        );
    }
    return search(0, [], new Set());
  };
  function accept(ms: string[]) {
    const result = [...ms].sort().join('|');
    if (!allowRepeat && result === prior.join('|') && other()) return;
    return result;
  }
  for (const r of evidence) {
    if (r.stars >= star && accept([r.mission])) return accept([r.mission]);
    if (star === 4 && r.stars >= 3)
      for (const s of evidence) {
        if (s.stars >= 2 && s.mission !== r.mission && accept([r.mission, s.mission]))
          return accept([r.mission, s.mission]);
      }
  }
  const mats = evidence.filter((e) => e.material);
  const match = (i: number, ids: string[], regions: Set<string>): string | undefined => {
    if (ids.length === star) return accept(ids);
    for (let k = i; k < mats.length; k++) {
      const m = mats[k];
      if (!m.region || regions.has(m.region) || ids.includes(m.mission)) continue;
      const ok = match(k + 1, [...ids, m.mission], new Set([...regions, m.region]));
      if (ok) return ok;
    }
  };
  return match(0, [], new Set());
}
