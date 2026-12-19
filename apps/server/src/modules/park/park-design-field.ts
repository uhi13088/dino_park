import { BadRequestException } from '@nestjs/common';
import {
  getDinosaurById,
  SCOUT_REGIONS,
  EARLY_PRODUCTION_RECIPES,
  canUseExperimentalHybridParent,
  readExperimentalHybridIdentity,
} from '@dino-park/game-data';
import {
  type FieldChoice,
  type DesignZone,
  type FieldReport,
  type FieldProgram,
  type ParkDesign,
} from '@dino-park/shared';
import { leoRoutes } from '../exploration/leo-conditional';
import { investmentPlans } from './policy-build-investment';
import { labDesign, standardLab } from './policy-care-plans';
import { transportReport } from './park-design-field-transport';
import { linkedStops } from './design-journey';
import { productionReport, geneticReport, expeditionReport } from './design-field-reports';
import type { PolicyContext } from './policy-types';

function reject(message = '특화 프로그램의 대상과 해금 조건을 확인해 주세요.'): never {
  throw new BadRequestException(message);
}
function list(v: unknown, limit: number) {
  if (v === undefined) return [];
  if (
    !Array.isArray(v) ||
    v.length > limit ||
    new Set(v).size !== v.length ||
    !v.every((s) => typeof s === 'string' && s.length > 0 && s.length < 160)
  )
    return reject();
  return v as string[];
}
function choice(
  raw: unknown,
  ctx: PolicyContext,
  zone: DesignZone,
  design: ParkDesign,
): FieldChoice {
  const { park } = ctx;
  const lv = park.level;
  const p = raw as FieldChoice;
  if (lv < 25 || !p || typeof p !== 'object' || p.kind !== park.leaderId) return reject();
  switch (p.kind) {
    case 'leo': {
      const { target, found, missed, goal } = p;
      const reports = list(p.reports, lv >= 50 ? 3 : lv >= 40 ? 2 : lv >= 30 ? 1 : 0);
      const regions = list(p.regions, lv >= 35 ? 3 : 0);
      if (
        typeof target !== 'string' ||
        !getDinosaurById(target) ||
        !['species', 'material'].includes(goal) ||
        (goal === 'material' && lv < 30)
      )
        reject();
      if (
        (found || missed) &&
        (!leoRoutes.has(found) || !leoRoutes.has(missed) || found === missed)
      )
        reject('서로 다른 후속 조사 두 곳을 골라 주세요.');
      if (
        regions.some((r) => !SCOUT_REGIONS.some((s) => s.id === r)) ||
        (regions.length &&
          [found, missed].some((id) => id && !regions.includes(leoRoutes.get(id)!.region.id)))
      )
        reject('순회 지역 안에서 파견 후보를 골라 주세요.');
      return {
        kind: p.kind,
        target,
        found: found || '',
        missed: missed || '',
        reports,
        regions,
        goal,
      };
    }
    case 'ines': {
      const parents = list(p.parents, 2),
        samples = list(p.samples, lv >= 35 ? 3 : 0);
      const { focus, method } = p;
      const known = new Set(
        [...park.dinosaurs.filter((d) => !d.isRelief), ...park.dinosaurCollections].map(
          (d) => d.speciesId,
        ),
      );
      if (
        !['balanced', 'audience', 'sprint'].includes(focus) ||
        (lv < 30 && focus !== 'balanced') ||
        (method !== 'explore' && (method !== 'restore' || lv < 45))
      )
        reject();
      if (
        parents.length !== 2 ||
        parents.some(
          (id) =>
            !known.has(id) ||
            !getDinosaurById(id) ||
            !canUseExperimentalHybridParent(getDinosaurById(id)!),
        ) ||
        !labDesign(parents, { ...(ctx.labPlan ?? standardLab), focus })
      )
        reject('기록된 원종 두 종과 실험 등급을 확인해 주세요.');
      const lines = samples.map(
        (id) =>
          park.experimentalHybridJobs.find(
            (j) => j.resultDinosaurId === id && j.success && j.claimedAt && !j.cancelledAt,
          )?.lineageId,
      );
      if (
        lines.some((l) => !l) ||
        new Set(lines).size !== lines.length ||
        samples.some(
          (id) =>
            !readExperimentalHybridIdentity(park.dinosaurs.find((d) => d.id === id)?.hybridSpecies),
        )
      )
        reject('직접 수령한 계통마다 한 마리씩 골라 주세요.');
      return { kind: p.kind, parents, focus, method, samples };
    }
    case 'nadia': {
      const jobs = list(p.jobs, lv >= 50 ? 3 : lv >= 35 ? 2 : 1);
      const { plant, finish, priority } = p;
      if (priority !== 'ready' && (priority !== 'protect' || lv < 45)) reject();
      const plans = investmentPlans(ctx);
      if (!jobs.length || jobs.some((id) => id.startsWith('tech:') || plans.resolve(id)?.id !== id))
        reject('완공 또는 선결제한 공사는 제외하고 현재 견적을 골라 주세요.');
      if (plant !== undefined || finish !== undefined) {
        if (
          lv < 30 ||
          !plant ||
          !finish ||
          !['wood', 'stone'].includes(finish) ||
          !zone.buildings.includes(plant) ||
          !park.buildings.some(
            (b) =>
              b.id === plant &&
              b.status === 'ACTIVE' &&
              EARLY_PRODUCTION_RECIPES.some((r) => r.buildingTypeId === b.typeId),
          )
        )
          reject('이 구역에서 가동 중인 생산시설과 마감을 함께 골라 주세요.');
      }
      return { kind: p.kind, jobs, priority, ...(plant && { plant, finish }) };
    }
    case 'yujin': {
      const { travel, full } = p;
      if (!['walk', 'shuttle'].includes(travel)) reject();
      const stops = list(p.stops, lv >= 50 ? 3 : lv >= 40 || travel === 'walk' ? 2 : 1);
      const allowed = linkedStops(design, zone.id, lv >= 40);
      const valid = (id: string) =>
        allowed.has(id) &&
        park.buildings.some((b) => b.id === id && b.typeId.startsWith('habitat-'));
      if (
        !stops.length ||
        !zone.buildings.includes(stops[0]) ||
        !stops.every(valid) ||
        (full !== undefined && (lv < 35 || !valid(full) || stops.includes(full)))
      )
        reject('첫 정류장은 이 구역에, 이후 경유지는 이 구역 또는 연결 구역에 둬 주세요.');
      return { kind: p.kind, travel, stops, ...(full && { full }) };
    }
    default:
      return reject();
  }
}
export async function validateFieldProgram(
  raw: unknown,
  ctx: PolicyContext,
  zone: DesignZone,
  design: ParkDesign,
): Promise<FieldProgram> {
  const current = choice(raw, ctx, zone, design);
  if ((raw as FieldProgram).other !== undefined && ctx.park.level < 45)
    reject('두 번째 운영안은 Lv.45에 열려요.');
  const other =
    (raw as FieldProgram).other === undefined
      ? undefined
      : choice((raw as FieldProgram).other, ctx, zone, design);
  const ids = [...new Set([current, other].flatMap((p) => (p?.kind === 'leo' ? p.reports : [])))];
  if (
    ids.length &&
    (await ctx.tx.scoutAssignment.count({
      where: { id: { in: ids }, scout: { parkId: ctx.park.id }, claimedAt: { not: null } },
    })) !== ids.length
  )
    reject('직접 수령한 보고서만 전시할 수 있어요.');
  return { ...current, ...(other && { other }) };
}
export async function fieldReport(ctx: PolicyContext, design: ParkDesign): Promise<FieldReport> {
  if (ctx.park.level >= 25)
    switch (ctx.park.leaderId) {
      case 'yujin':
        return transportReport(ctx, design);
      case 'leo':
        return expeditionReport(ctx, design);
      case 'ines':
        return geneticReport(ctx, design);
      case 'nadia':
        return productionReport(ctx, design);
    }
  return { zones: [] };
}
