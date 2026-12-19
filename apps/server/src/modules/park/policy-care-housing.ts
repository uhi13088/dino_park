import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  dinosaurWelfareIssueMessage,
  getBuildingById,
  minimumHabitatLevel,
  resolveDinosaurSpecies,
  experimentalHybridEnvironmentForHabitat,
  getDinosaurWelfareSpace,
} from '@dino-park/game-data';
import { BuildingCategory, type DinosaurWelfareAssessment } from '@dino-park/shared';
import type { Building, Dinosaur } from '@prisma/client';
import { assessPlacement } from '../dinosaur/dinosaur.service';
import {
  habitatPlacementWelfare,
  placementWelfareProfile,
} from '../dinosaur/dinosaur-welfare-placement.logic';
import {
  activeAt,
  authoredRoadReservedTiles,
  aviaryLimits,
  clippedHabitatTiles,
  footprint,
  parkExhibitRiskPoints,
  parkSecurity,
  dinosaurExhibitRiskPoints,
} from './park-admission.logic';
import { worldEnrichment, tileId } from './park-habitat-enrichment.logic';
import { habitatFenceCuts } from './park-fence-state';
import { safariContainsDinosaur } from './park-safari-state';
import { residentsOf, position, warning } from './policy-care-feed';
import type { PolicyContext, PolicyReading } from './policy-types';

export const nameOf = (b: Building) => getBuildingById(b.typeId)?.nameKo ?? b.typeId;
export function homes({ park, now }: PolicyContext) {
  return park.buildings
    .filter(
      (b) => getBuildingById(b.typeId)?.category === BuildingCategory.DINOSAUR && activeAt(b, now),
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((b) => {
      const cuts = habitatFenceCuts(park.fenceLayout, b.id);
      const residents = residentsOf(park, b, now);
      const current = residents.length
        ? habitatPlacementWelfare(b, residents, residents[0], now, cuts)
        : undefined;
      const environment = experimentalHybridEnvironmentForHabitat(b.typeId) ?? 'land';
      const props = worldEnrichment(b);
      const clipped = clippedHabitatTiles(b, park.fenceLayout);
      const tiles = footprint(b);
      const taken = new Set([
        ...props.map(tileId),
        ...residents.map((d) => tileId(position(d))),
        ...clipped,
      ]);
      const tile = tiles.find((t) => !taken.has(tileId(t)));
      const adequate = residents.reduce((sum, d) => {
        const profile = placementWelfareProfile(d, environment);
        return sum + (profile ? getDinosaurWelfareSpace(profile.size, environment).adequate : 0);
      }, 0);
      const flight = aviaryLimits(b, now);
      const usable =
        flight?.flightPoints ??
        tiles.length - clipped.size / 2 - props.filter((p) => p.kind !== 'tree').length;
      const unit = environment === 'flight' ? '비행점' : '칸';
      const gap = adequate - usable;
      return { b, current, residents, environment, usable, gap, unit, flight, tile };
    });
}
export type Homes = ReturnType<typeof homes>;
const occupant = (
  w: DinosaurWelfareAssessment | undefined,
  d: Pick<Dinosaur, 'id' | 'speciesId'>,
) => w?.occupants.find((o) => (o.dinosaurId ? o.dinosaurId === d.id : o.speciesId === d.speciesId));

// Preview stored eggs through the same checks as a newly hatched animal before placement.
export function pendingEgg(id: string, speciesId: string, ctx: PolicyContext): Dinosaur {
  const now = new Date(ctx.now);
  return {
    id: 'egg:' + id,
    parkId: ctx.park.id,
    speciesId,
    isInPark: false,
    isRelief: false,
    positionX: 0,
    positionY: 0,
    hybridSpecies: null,
    competitiveStats: null,
    nickname: null,
    hunger: 0,
    happiness: 100,
    careProgress: null,
    intimacy: 0,
    level: 1,
    exp: 0,
    createdAt: now,
    lastFedAt: now,
    updatedAt: now,
  };
}

export function inspectHousing(ctx: PolicyContext, groups: Homes) {
  const { park, now } = ctx;
  const reserved = authoredRoadReservedTiles(park, now);
  const remaining =
    (parkSecurity(park.buildings, now)?.riskCapacity ?? 0) - parkExhibitRiskPoints(park, now);
  const security = (d: Dinosaur) => Math.max(0, dinosaurExhibitRiskPoints(d) - remaining);
  const preview = (d: Dinosaur) => {
    const species = resolveDinosaurSpecies(d);
    if (!species || d.isInPark || d.isRelief) return [];
    return groups
      .filter((h) => minimumHabitatLevel(species, h.b.typeId))
      .map((h) => {
        const w = h.tile && assessPlacement(park, d, h.tile, now, reserved);
        const isBlocked = !w || w.status === 'blocked';
        let saved = 0,
          increase = 0,
          currentMax = 0;
        if (!isBlocked)
          for (const other of h.residents) {
            const before = occupant(h.current, other),
              after = occupant(w, other);
            if (!before || !after) {
              saved = 0;
              increase = Infinity;
              break;
            }
            saved += before.missingCompanions - after.missingCompanions;
            currentMax = Math.max(currentMax, before.targetStress);
            increase = Math.max(increase, after.targetStress - before.targetStress);
          }
        const safe = !isBlocked && increase === 0;
        const stress = !isBlocked ? Math.max(...w.occupants.map((o) => o.targetStress)) : undefined;
        const gap =
          w?.issues.find((i) => i.code === 'adequate-space' || i.code === 'minimum-space')
            ?.amount ?? 0;
        const reason = !h.tile
          ? '빈자리가 필요해요.'
          : w?.issues[0]
            ? dinosaurWelfareIssueMessage(w.issues[0])
            : '';
        return { d, h, w, safe, saved, currentMax, increase, stress, gap, reason };
      });
  };
  // We never borrow a companion from another group. Inspect only waiting individuals.
  const waiting = park.dinosaurs
    .filter((d) => !d.isInPark && !d.isRelief && !safariContainsDinosaur(park.safariLayout, d.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const candidates = [
    ...new Map(waiting.map((d) => [d.hybridSpecies ? d.id : d.speciesId, d])).values(),
  ];
  const options = candidates.flatMap(preview);
  const preferred = (a: (typeof options)[number], b: (typeof options)[number]) =>
    a.gap - b.gap ||
    (a.stress ?? Infinity) - (b.stress ?? Infinity) ||
    a.d.id.localeCompare(b.d.id);
  const enough = options.filter((o) => o.safe).sort(preferred);
  const friend = options
    .filter((o) => o.saved > 0)
    .sort((a, b) => Number(b.safe) - Number(a.safe) || b.saved - a.saved || preferred(a, b))[0];
  const maxWarning = groups.filter((h) => h.current?.occupants.some((o) => warning(o))).length;
  const need = groups
    .filter((h) => h.gap > 0)
    .sort((a, b) => b.gap / (b.usable + b.gap) - a.gap / (a.usable + a.gap))[0];
  const special = groups.filter((h) => [AVIARY_ID, MARINE_AQUARIUM_TYPE_ID].includes(h.b.typeId));
  const specialOpts = options
    .filter((o) => special.includes(o.h))
    .sort((a, b) => Number(b.safe) - Number(a.safe) || preferred(a, b));
  const entry = specialOpts[0];
  const risks = candidates.map(security).filter((v) => v > 0);
  const danger = remaining < 0 || !!risks.length;
  const unit = (o: typeof friend) => o.h.unit;
  const rows: PolicyReading[] = [
    {
      id: 9,
      status: friend ? (friend.safe ? 'ready' : 'blocked') : 'waiting',
      estimated: true,
      summary: friend
        ? resolveDinosaurSpecies(friend.d)?.nameKo +
          ' 합사 시 최고 스트레스 ' +
          friend.currentMax +
          ' → ' +
          friend.stress +
          '점. ' +
          (friend.safe
            ? '동료 부족이 ' + friend.saved + '마리 줄어요.'
            : '기존 무리가 더 불편해져요. 공간을 먼저 넓혀주세요.')
        : '동료 부족을 줄일 수 있는 대기 개체를 찾고 있어요.',
      target: friend?.h.b.id,
      metrics: friend
        ? [
            '적정 부족 ' + friend.gap + unit(friend),
            '기존 개체 악화 최대 ' + friend.increase + '점',
          ]
        : ['배치 주의 전시 ' + maxWarning + '곳'],
    },
    {
      id: 11,
      status: remaining < 0 ? 'urgent' : danger ? 'blocked' : 'done',
      summary: danger
        ? '보안 여유가 부족해요. 위험종 입주 전 보안센터를 확인하세요.'
        : '현재 위험종은 보안 한도를 지키고 있어요.',
      metrics: [
        '위험 점수 ' +
          parkExhibitRiskPoints(park, now) +
          ' / ' +
          (parkSecurity(park.buildings, now)?.riskCapacity ?? 0),
        '추가 보안이 필요한 대기 후보 ' + risks.length + '건',
        ...(risks.length ? ['최소 ' + Math.min(...risks) + '점 부족'] : []),
      ],
    },
    {
      id: 26,
      status: need || enough.length ? 'ready' : groups.length ? 'done' : 'waiting',
      estimated: true,
      summary: need
        ? nameOf(need.b) + '의 적정 공간이 ' + need.gap + need.unit + ' 모자라요.'
        : enough.length
          ? resolveDinosaurSpecies(enough[0].d)?.nameKo +
            ' · ' +
            nameOf(enough[0].h.b) +
            ' 입주 시 적정 부족 ' +
            enough[0].gap +
            unit(enough[0]) +
            '예요.'
          : '현재 입주 개체에 필요한 추가 공간이 없어요.',
      target: need?.b.id ?? enough[0]?.h.b.id,
      metrics: [
        '기존 개체 악화 없는 안 ' + enough.length + '건',
        ...(enough.length ? ['입주 후 최고 ' + enough[0].stress + '점'] : []),
      ],
    },
    {
      id: 27,
      status: entry ? (entry.safe ? 'ready' : 'blocked') : 'waiting',
      estimated: true,
      target: entry?.h.b.id,
      summary: entry
        ? resolveDinosaurSpecies(entry.d)?.nameKo +
          ' · ' +
          nameOf(entry.h.b) +
          ' ' +
          (entry.safe ? '입주 가능' : entry.reason || '기존 무리가 더 불편해져요.')
        : '입주할 익룡이나 해양종과 시설을 함께 확인해요.',
      metrics: [
        '입주 가능 ' + specialOpts.filter((o) => o.safe).length + '건',
        '보안 여유 ' + remaining + '점',
        ...special.slice(0, 4).map((h) => nameOf(h.b) + ' 여유 ' + -h.gap + h.unit),
      ],
    },
  ];
  return { rows, preview };
}
