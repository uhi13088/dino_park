import {
  EARLY_RESOURCE_CAPACITY,
  RESEARCH_STORAGE_ID,
  getResearchFacilityUpgrade,
  getBuildingById,
  getEarlyProductionRecipe,
  getTechnology,
  SCOUT_REGIONS,
} from '@dino-park/game-data';
import type { Prisma } from '@prisma/client';

import { surveyPrefix, surveyResult, bundlePrefix, priorBundle } from './survey-outcome';
import type { FacilityUse } from './park-guest-facility-visits';
import { isGrowthSurvey } from './park-growth-evidence';

export const levelEntryPrefix = 'growth-entry:';
export const levelEntryId = (level: number) => levelEntryPrefix + level;
export const levelActionId = (level: number, route: 'operations' | 'exploration' | 'development') =>
  `growth-action:${level}:${route}`;

export const facilityResultPrefix = (level: number) => levelActionId(level, 'operations') + '|';
export async function markLocalBuild(
  tx: Prisma.TransactionClient,
  parkId: string,
  id: string,
  type: string,
  rank: number,
) {
  if (getBuildingById(type)?.category === 'decoration') return;
  const higher = await tx.building.findFirst({
    where: { parkId, typeId: type, id: { not: id }, level: { gte: rank } },
  });
  if (higher) return;
  await tx.parkGrowthClaim.createMany({
    data: [{ parkId, goalId: 'local:' + id + ':' + rank + '|' + type, xp: 0 }],
    skipDuplicates: true,
  });
}
export type GuideAction =
  | { kind: 'stored'; before: number; after: number; capacity: number }
  | { kind: 'building-use'; building: string; rank: number; at: number }
  | { kind: 'outcome'; label: string; at: number; facility?: FacilityUse }
  | {
      kind: 'application' | 'development';
      proofs: string[];
      at: number;
      label: string;
      job?: string;
    }
  | FacilityUse
  | {
      kind: 'report';
      spot: string;
      mission: string;
      completedAt: Date;
      available?: string[];
      items?: readonly MaterialUse[];
    }
  | { kind: 'research'; technology: string }
  | { kind: 'facility'; building: string; type: string; rank: number; upgrade: boolean }
  | { kind: 'harvest' | 'expand'; building: string }
  | {
      kind: 'paid';
      building: string;
      expanded: boolean;
      firstExpansion: boolean;
      firstVisit: boolean;
    }
  | { kind: 'viewing' | 'redistribution' | 'new-species-view' };

const stages = [21, 24, 28, 32, 36, 40, 45] as const;
const prefix = 'guide-step:';
export const lateGuideDone = (level: number) => prefix + level + ':done';
const spotRegions = new Map(
  SCOUT_REGIONS.flatMap((r) => r.spots.map((s) => [s.id, r.id] as const)),
);

// A caller holds the same park lock as the action being committed. Multi-part alternatives
// keep their own keys; two partial alternatives never add up to one completed mission.
export function advanceLateGuide(
  level: number,
  saved: Set<string>,
  action: GuideAction,
): string | undefined {
  for (const stage of stages) {
    const done = lateGuideDone(stage);
    if (stage > level || saved.has(done)) continue;
    const base = prefix + stage + ':';
    const pair = (group: string, id: string) => {
      const start = base + group + ':';
      if (saved.has(start + id)) return undefined;
      return [...saved].some((key) => key.startsWith(start)) ? done : start + id;
    };
    let key: string | undefined;
    switch (stage) {
      case 21:
        if (['report', 'viewing', 'redistribution'].includes(action.kind)) key = done;
        break;
      case 24:
        if (action.kind === 'research' || (action.kind === 'facility' && action.upgrade))
          key = done;
        break;
      case 28:
        if (action.kind === 'report') key = pair('spot', action.spot);
        if (action.kind === 'expand') key = base + 'habitat:' + action.building;
        if (
          action.kind === 'paid' &&
          action.expanded &&
          (action.firstExpansion || saved.has(base + 'habitat:' + action.building))
        )
          key = done;
        break;
      case 32:
        if (
          action.kind === 'viewing' ||
          (action.kind === 'research' && getTechnology(action.technology)?.family === 'care')
        )
          key = done;
        break;
      case 36:
        if (action.kind === 'research' && getTechnology(action.technology)?.family === 'ops')
          key = done;
        if (action.kind === 'facility' && action.upgrade && getEarlyProductionRecipe(action.type))
          key = base + 'producer:' + action.building;
        if (action.kind === 'harvest' && saved.has(base + 'producer:' + action.building))
          key = done;
        break;
      case 40:
        if (action.kind === 'facility' && action.upgrade) key = pair('facility', action.building);
        if (action.kind === 'report') {
          const region = spotRegions.get(action.spot);
          if (region) key = pair('region', region);
        }
        break;
      case 45:
        if (action.kind === 'expand' && !saved.has(base + 'field:exhibit'))
          key = base + 'habitat:' + action.building;
        if (action.kind === 'report' || action.kind === 'research' || action.kind === 'facility')
          key = pair('field', action.kind);
        if (
          action.kind === 'viewing' ||
          action.kind === 'redistribution' ||
          (action.kind === 'paid' &&
            (action.firstExpansion ||
              action.firstVisit ||
              (action.expanded && saved.has(base + 'habitat:' + action.building))))
        )
          key = pair('field', 'exhibit');
        break;
    }
    if (key && !saved.has(key)) return key;
  }
}

export function lateGuideProgress(level: number, saved: Set<string>): string | undefined {
  const has = (part: string) =>
    [...saved].some((key) => key.startsWith(prefix + level + ':' + part + ':'));
  if (level === 28 && has('spot')) return '스팟 1/2곳 조사';
  if (level === 36 && has('producer')) return '생산시설 강화 완료 · 강화한 시설에서 수확하세요.';
  if (level === 40) {
    const parts = [
      has('region') && '조사 지역 1/2곳',
      has('facility') && '강화한 시설 1/2곳',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : undefined;
  }
  if (level === 45 && has('field')) {
    const kind = [...saved]
      .find((k) => k.startsWith(prefix + '45:field:'))
      ?.split(':')
      .pop();
    const label =
      kind === 'report'
        ? '조사'
        : kind === 'facility'
          ? '시설'
          : kind === 'research'
            ? '연구'
            : '전시';
    return (
      label +
      ' 완료 · ' +
      (kind === 'report' ? '연구 완료나 시설 강화' : '조사 보고서 수령') +
      '로 다른 한 분야를 채우세요.'
    );
  }
}

export async function recordParkActions(
  tx: Prisma.TransactionClient,
  park: { id: string; level: number },
  actions: readonly GuideAction[],
) {
  if (!(park.level >= 20) || !actions.length) return;
  const entry = levelEntryId(park.level);
  const operations = levelActionId(park.level, 'operations');
  const exploration = levelActionId(park.level, 'exploration');
  const development = levelActionId(park.level, 'development');
  const rows = await tx.parkGrowthClaim.findMany({
    where: {
      parkId: park.id,
      OR: [
        ...[
          prefix,
          facilityResultPrefix(park.level),
          surveyPrefix(park.level),
          bundlePrefix,
          'survey-spent:' + park.level + ':',
          'applied:',
          'result:',
          'local:',
        ].map((startsWith) => ({ goalId: { startsWith } })),
        { goalId: { in: [entry, operations, exploration, development] } },
      ],
    },
    select: { goalId: true, claimedAt: true },
  });
  const saved = new Set(rows.map((row) => row.goalId));
  const keys: string[] = [];
  const add = (key: string) => {
    if (!saved.has(key)) {
      keys.push(key);
      saved.add(key);
    }
  };
  const entered = rows.find((row) => row.goalId === entry)?.claimedAt.getTime();
  let fresh =
    saved.has(operations) ||
    saved.has(exploration) ||
    saved.has(development) ||
    rows.some((r) => r.goalId.startsWith(facilityResultPrefix(park.level)));
  for (const action of actions) {
    if (park.level >= 50 || entered === undefined) continue;
    if (action.kind === 'stored') {
      for (const key of saved) {
        if (!key.startsWith('local:') || !key.endsWith('|' + RESEARCH_STORAGE_ID)) continue;
        const rank = Number(key.split('|')[0].split(':')[2]);
        const previous =
          getResearchFacilityUpgrade(RESEARCH_STORAGE_ID, rank - 1)?.effect ??
          EARLY_RESOURCE_CAPACITY;
        const cap = getResearchFacilityUpgrade(RESEARCH_STORAGE_ID, rank)?.effect;
        if (cap !== action.capacity || action.before > previous || action.after <= previous)
          continue;
        const proof = 'applied:local:' + RESEARCH_STORAGE_ID + ':' + rank;
        if (saved.has(proof)) continue;
        add(proof);
        if (!fresh) {
          add(operations);
          add('result:' + park.level + ':직접 지은 창고의 추가 공간 첫 사용');
          fresh = true;
        }
      }
    }
    if (action.kind === 'building-use' && action.at < entered) continue;
    if (action.kind === 'harvest' || action.kind === 'building-use') {
      const candidates = [...saved].filter((k) => k.startsWith('local:' + action.building + ':'));
      const actualRank =
        action.kind === 'building-use'
          ? action.rank
          : candidates.length
            ? await tx.building
                .findFirst({
                  where: { id: action.building, parkId: park.id },
                  select: { level: true, status: true, completesAt: true },
                })
                .then((row) =>
                  row
                    ? row.level -
                      Number(
                        row.status === 'UPGRADING' &&
                          (!row.completesAt || row.completesAt.getTime() > Date.now()),
                      )
                    : 0,
                )
            : 0;
      const key = candidates.find((k) => k.split('|')[0].endsWith(':' + actualRank));
      if (key) {
        const [reference, type] = key.split('|');
        const proof = 'applied:local:' + type + ':' + reference.split(':')[2];
        if (!saved.has(proof)) {
          add(proof);
          if (!fresh) {
            add(operations);
            add('result:' + park.level + ':직접 생산한 자재로 지은 시설 첫 사용');
            fresh = true;
          }
        }
      }
    }
    if (action.kind === 'report') {
      if (action.completedAt.getTime() <= entered || !isGrowthSurvey(action.mission, action.spot))
        continue;
      add(surveyPrefix(park.level) + action.spot + '|' + action.mission);
      if (priorBundle(saved, park.level).includes(action.mission)) {
        for (const item of action.items ?? [])
          add(materialReceipt(park.level, action.mission, item));
      }
      const bundle = surveyResult(park.level, saved, action.available);
      if (!fresh && bundle) {
        add(bundlePrefix + park.level + ':' + bundle);
        add(exploration);
        fresh = true;
      }
    }
    if (
      action.kind === 'development' ||
      action.kind === 'application' ||
      action.kind === 'outcome'
    ) {
      if (action.kind !== 'outcome') {
        const unused = action.proofs.some((k) => !saved.has('applied:' + k));
        for (const proof of action.proofs) add('applied:' + proof);
        if (fresh || action.at <= entered) continue;
        // An original result wins over first technology use and repeat-survey material use.
        if (action.kind === 'development') {
          add(development);
          add('result:' + park.level + ':' + action.label);
          fresh = true;
          continue;
        }
        if (action.job && saved.has('survey-spent:' + park.level + ':' + action.job)) {
          add(bundlePrefix + park.level + ':' + priorBundle(saved, park.level).join('|'));
          add('result:' + park.level + ':다시 조사한 재료로 합성 완료');
          add(exploration);
          fresh = true;
          continue;
        }
        if (!unused) continue;
      }
      if (fresh || action.at < entered) continue;
      const use = action.kind === 'outcome' && action.facility;
      add(use ? facilityResultPrefix(park.level) + use.type + '|' + use.rank : operations);
      add('result:' + park.level + ':' + action.label);
      fresh = true;
    }
  }
  for (const action of actions) {
    const key = advanceLateGuide(park.level, saved, action);
    if (key) {
      saved.add(key);
      keys.push(key);
    }
  }
  if (keys.length)
    await tx.parkGrowthClaim.createMany({
      data: keys.map((goalId) => ({ parkId: park.id, goalId, xp: 0 })),
      skipDuplicates: true,
    });
}

type MaterialUse = { material: string; quality: number; amount: number };
const materialReceipt = (level: number, mission: string, item: MaterialUse) =>
  'survey-stock:' + level + ':' + mission + '|' + item.material + '|' + item.quality;

// Receipts certify use, never grant inventory. A quality upgrade also consumes
// the source so the same material cannot be presented again after conversion.
export async function useReportedMaterials(
  tx: Prisma.TransactionClient,
  park: { id: string; level: number },
  items: readonly MaterialUse[],
  job?: string,
) {
  if (!(park.level >= 20 && park.level < 50) || !items.length) return;
  const rows = await tx.parkGrowthClaim.findMany({
    where: {
      parkId: park.id,
      OR: [bundlePrefix, surveyPrefix(park.level), 'survey-stock:' + park.level + ':'].map(
        (startsWith) => ({ goalId: { startsWith } }),
      ),
    },
    select: { goalId: true },
  });
  const saved = new Set(rows.map((r) => r.goalId));
  const prior = priorBundle(saved, park.level);
  if (!prior.length) return;
  const used = items.flatMap((item) =>
    prior
      .map((m) => materialReceipt(park.level, m, item))
      .filter((k) => saved.has(k))
      .slice(0, item.amount),
  );
  if (!used.length) return;
  await tx.parkGrowthClaim.deleteMany({ where: { parkId: park.id, goalId: { in: used } } });
  const repeated = new Set(
    [...saved].filter(
      (k) => !k.startsWith(surveyPrefix(park.level)) || prior.includes(k.split('|')[1]),
    ),
  );
  if (job && surveyResult(park.level, repeated, [], true) === prior.join('|')) {
    await tx.parkGrowthClaim.createMany({
      data: [{ parkId: park.id, goalId: 'survey-spent:' + park.level + ':' + job, xp: 0 }],
      skipDuplicates: true,
    });
  }
}
