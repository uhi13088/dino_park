import {
  EARLY_PRODUCTION_RECIPES,
  passiveProductionMaterial,
  getBuildingById,
  getDinosaurById,
  getScoutMission,
  getScoutSpot,
  canUseExperimentalHybridParent,
  readExperimentalHybridIdentity,
  experimentalHybridHabitatRequirements,
  experimentalHybridStatOutcomes,
  getDinosaurWelfareSpace,
  dinosaurWelfareProfile,
  rollHybridAffinity,
  hybridAffinityStress,
} from '@dino-park/game-data';
import {
  PARK_LEADER_BENEFITS,
  RESEARCH_MATERIAL_LABELS,
  type ExperimentalHybridIdentity,
  type FieldReport,
  type ParkDesign,
  type ScoutDiscoverySnapshot,
  type ScoutReward,
} from '@dino-park/shared';
import { hybridHabitatOptions } from '../experimental-hybrid/hybrid-habitat-options';
import { getExpeditionEnergy } from '../exploration/expedition-state';
import { loadScoutWorld } from '../exploration/scout-world';
import { leoRefund, leoRoutes, routesFor } from '../exploration/leo-conditional';
import { projectProduction } from '../resources/production-quote';
import { levelEntryId } from './late-guide-progress';
import { admissionSnapshot } from './park-admission.logic';
import { rideDinosaurIssue } from './park-rides.logic';
import { speciesName } from './policy-care-field';
import { reviewGenetics } from './policy-care-genetics';
import { labDesign, labLabel, standardLab } from './policy-care-plans';
import { investmentPlans } from './policy-build-investment';
import { readBudget } from './policy-build-budget';
import { fieldFunds } from './design-field-budget';
import type { PolicyContext } from './policy-types';

function knownSpecies(ctx: PolicyContext, extra: string[] = []) {
  const ids = [
    ...new Set([
      ...extra,
      ...ctx.park.dinosaurs.filter((d) => !d.isRelief).map((d) => d.speciesId),
      ...ctx.park.dinosaurCollections.map((c) => c.speciesId),
    ]),
  ];
  return ids.flatMap((id) => {
    const s = getDinosaurById(id);
    return s && canUseExperimentalHybridParent(s) ? [{ id, name: s.nameKo }] : [];
  });
}
export async function expeditionReport(ctx: PolicyContext, d: ParkDesign): Promise<FieldReport> {
  const { park, now, tx } = ctx;
  const saved = d.zones.flatMap((z) => (z.program?.kind === 'leo' ? z.program.reports : []));
  const where = { scout: { parkId: park.id }, claimedAt: { not: null } };
  const [world, funds, credit, recent, display] = await Promise.all([
    loadScoutWorld(tx, park.userId, new Date(now)),
    fieldFunds(ctx),
    leoRefund(tx, park.userId),
    tx.scoutAssignment.findMany({
      where,
      orderBy: [{ claimedAt: 'desc' }, { id: 'desc' }],
      take: 60,
    }),
    saved.length ? tx.scoutAssignment.findMany({ where: { ...where, id: { in: saved } } }) : [],
  ]);
  const reports = [...new Map([...recent, ...display].map((r) => [r.id, r])).values()].map((r) => {
    const reward = r.reward as ScoutReward;
    const name =
      (getScoutSpot(r.spotId)?.name ?? '산지 미확인') +
      ' · ' +
      (reward.type === 'egg'
        ? speciesName(reward.speciesId) + ' 알'
        : reward.type === 'materials'
          ? reward.items
              .map((i) => RESEARCH_MATERIAL_LABELS[i.material] + ' ' + i.amount)
              .join(', ')
          : reward.title);
    return { id: r.id, name, detail: r.claimedAt!.toISOString() };
  });
  const scouts = park.scouts.flatMap((s) => {
    const active = world.assignments.find((a) => a.activeSlot === s.id);
    if (!active || +active.completesAt <= now) return [];
    const pending = world.assignments.find((a) => a.reservedSlot === s.id);
    const visible = getScoutMission(active.missionId)?.reward;
    const choices = (active.discovery as unknown as ScoutDiscoverySnapshot | null)?.candidates;
    const targets =
      choices?.filter((c) => c.basisPoints > 0).map((c) => c.speciesId) ??
      (visible?.type === 'egg' ? [visible.speciesId] : []);
    return [
      {
        id: s.id,
        name: '탐험가 ' + s.slot + ' · ' + (getScoutSpot(active.spotId)?.name ?? '조사 중'),
        after: active.id,
        targets,
        routes: pending ? [] : routesFor(world, active),
        hold: pending ? '이미 후속 한 건을 예약했어요.' : undefined,
      },
    ];
  });
  const energy = getExpeditionEnergy(world.currency, new Date(now));
  const snap = admissionSnapshot(park, now);
  return {
    species: knownSpecies(
      ctx,
      scouts.flatMap((s) => s.targets),
    ),
    reports,
    scouts,
    funds: {
      ...funds,
      fuel: energy.value,
      refund: credit.gold,
      fuelRefund: credit.fuel,
    },
    zones: d.zones.map((z) => {
      const p = z.program?.kind === 'leo' ? z.program : undefined;
      const notes: string[] = [],
        marks: { id: string; text: string }[] = [];
      if (p) {
        notes.push(
          speciesName(p.target) +
            ' 알 · ' +
            (p.goal === 'species' ? '미발견 종 우선' : '재료 조사 우선'),
        );
        if (p.found && p.missed)
          notes.push(
            '확보하면 ' +
              leoRoutes.get(p.found)?.mission.title +
              ' · 없으면 ' +
              leoRoutes.get(p.missed)?.mission.title,
          );
        const linked = d.link?.includes(z.id) ? d.link : [];
        const homes = d.zones
          .filter((other) => other.id === z.id || linked.includes(other.id))
          .flatMap((other) => other.buildings)
          .filter((id) => snap.exhibits.has(id));
        p.reports.forEach((id, i) => {
          const r = reports.find((row) => row.id === id);
          if (!r) return;
          notes.push(r.name);
          if (homes.length) marks.push({ id: homes[i % homes.length], text: r.name });
        });
        if (!marks.length && p.reports.length)
          notes.push('관람길과 이어진 전시가 있어야 보고서를 걸 수 있어요.');
      }
      return { id: z.id, title: '현장 탐사본부', notes, marks };
    }),
  };
}
export async function geneticReport(ctx: PolicyContext, d: ParkDesign): Promise<FieldReport> {
  const { park, now } = ctx;
  const snap = admissionSnapshot(park, now);
  const samples = park.experimentalHybridJobs.flatMap((j) => {
    if (!j.success || !j.claimedAt || j.cancelledAt) return [];
    const animal = park.dinosaurs.find((a) => a.id === j.resultDinosaurId);
    const hybrid = animal && readExperimentalHybridIdentity(animal.hybridSpecies);
    if (!animal || !hybrid) return [];
    return [
      {
        id: animal.id,
        name: (animal.nickname || hybrid.species.nameKo) + ' · ' + j.sequence + '차',
        detail: hybrid.parentSpeciesIds.map(speciesName).join(' × '),
      },
    ];
  });
  const zones: FieldReport['zones'] = [];
  for (const z of d.zones) {
    const p = z.program?.kind === 'ines' ? z.program : undefined;
    const notes: string[] = [],
      marks: { id: string; text: string }[] = [];
    const row = { id: z.id, title: '형질 연구동', notes, marks };
    zones.push(row);
    if (!p) continue;
    const plan = { ...(ctx.labPlan ?? standardLab), focus: p.focus };
    const result = labDesign(p.parents, plan);
    if (!result) {
      notes.push('원종과 연구 등급이 맞지 않아요. 부모 조합을 다시 확인해 주세요.');
      continue;
    }
    const rows = await reviewGenetics(
      { ...ctx, labPlan: plan, target: p.parents[0], second: p.parents[1] },
      { targets: p.parents, rows: [], routes: [], pending: new Set() },
    );
    const check = rows.find((r) => r.id === (p.method === 'restore' ? 45 : 23))!;
    notes.push(
      check.summary + (check.cost ? ' · ' + check.cost + '골드' : ''),
      ...(check.metrics ?? []),
    );
    const identity: ExperimentalHybridIdentity = {
      species: { ...result.species, id: 'experimental-preview' },
      parentSpeciesIds: result.parentSpeciesIds,
      focus: p.focus,
      artwork: null,
    };
    const habitats = experimentalHybridHabitatRequirements(result.species);
    for (const { typeId, environment, minimumLevel } of habitats) {
      const space = getDinosaurWelfareSpace(
        dinosaurWelfareProfile(result.species).size,
        environment,
      );
      const penalties =
        habitats.length === 1
          ? [0]
          : [0, 0.999].flatMap((side) =>
              [0, 0.999].map((shift) => {
                const random = [side, shift];
                return hybridAffinityStress(
                  {
                    ...identity,
                    affinity: rollHybridAffinity(result.species, () => random.shift()!),
                  },
                  environment,
                );
              }),
            );
      notes.push(
        (getBuildingById(typeId)?.nameKo ?? typeId) +
          ' Lv.' +
          minimumLevel +
          ' · 적정 ' +
          space.adequate +
          '칸 · 환경 스트레스 ' +
          Math.min(...penalties) +
          (Math.max(...penalties) ? '~' + Math.max(...penalties) : ''),
      );
    }
    if (habitats.length === 1) {
      const available = hybridHabitatOptions(park, identity, now);
      for (const home of available.slice(0, 2))
        notes.push(home.name + ' · ' + (home.reason ?? '예상 스트레스 ' + (home.stress ?? 0)));
      if (available.length < 2)
        notes.push('같은 환경의 서식지가 두 곳 있으면 배치를 비교할 수 있어요.');
    }
    if (park.level >= 30) {
      for (const focus of [
        p.focus,
        p.focus === 'audience' ? ('sprint' as const) : ('audience' as const),
      ]) {
        const stats = experimentalHybridStatOutcomes({ ...result, focus });
        const range = (a: typeof stats.speed) => a.map((o) => o.value).join('/');
        notes.push(
          labLabel({ ...plan, focus }) +
            ' · 매력 ' +
            range(stats.appeal) +
            ' · 속도 ' +
            range(stats.speed) +
            ' (25/50/25%)',
        );
      }
      if (z.buildings[0]) marks.push({ id: z.buildings[0], text: result.species.nameKo });
    }
    for (const id of p.samples) {
      const animal = park.dinosaurs.find((a) => a.id === id);
      const sample = samples.find((r) => r.id === id);
      if (!sample || !animal) {
        notes.push('지금 보유 중인 개체를 골라 주세요.');
        continue;
      }
      notes.push(sample.detail + ' → ' + sample.name);
      const home = [...snap.exhibits.values()].find((b) => b.dinosaurIds.includes(id));
      const linked = d.link?.includes(z.id) ? d.link : [];
      if (
        home &&
        d.zones.some(
          (t) => (z.id === t.id || linked.includes(t.id)) && t.buildings.includes(home.id),
        )
      )
        marks.push({ id: home.id, text: sample.name });
      if (park.level >= 40) {
        const issue = rideDinosaurIssue(park, snap, animal, now, []);
        notes.push(
          (home ? '관람길로 연결된 전시' : '대기 중인 개체') +
            ' · ' +
            (issue ?? '탑승 자격 충족 · 체험관은 마테오 전용'),
        );
      }
    }
  }
  return { species: knownSpecies(ctx), samples, zones };
}

const materials = ['wood', 'stone', 'metal'] as const;
const units = { wood: '목재', stone: '석재', metal: '금속' };
export async function productionReport(ctx: PolicyContext, d: ParkDesign): Promise<FieldReport> {
  const { park, now } = ctx;
  const plans = investmentPlans(ctx);
  const budget = await readBudget(ctx, plans);
  const jobs = [...plans.plans.values()]
    .filter((j) => !j.id.startsWith('tech:'))
    .map((j) => ({
      id: j.id,
      name: j.name,
      detail:
        j.costs.gold + '골드 · ' + materials.map((k) => units[k] + ' ' + j.costs[k]).join(' · '),
    }));
  const plants = await Promise.all(
    park.buildings.flatMap((b) => {
      const recipe = EARLY_PRODUCTION_RECIPES.find((r) => r.buildingTypeId === b.typeId);
      if (
        !recipe ||
        (b.status !== 'ACTIVE' && !(recipe.material === 'feed' && b.status === 'UPGRADING'))
      )
        return [];
      return [
        (async () => {
          const running = park.productionJobs.filter((j) => j.buildingId === b.id && !j.claimedAt);
          let ready = running.filter((j) => +j.readyAt <= now).reduce((n, j) => n + j.quantity, 0);
          const pending = running
            .filter((j) => +j.readyAt > now)
            .reduce((n, j) => n + j.quantity, 0);
          if (passiveProductionMaterial(b.typeId) && !running.length) {
            const point = await ctx.tx.passiveProduction.findUnique({
              where: { buildingId: b.id },
            });
            if (point)
              ready = Math.round(
                projectProduction(
                  recipe,
                  point,
                  new Date(now),
                  park.technologyResearch,
                  {
                    ...park,
                    growthClaims: park.growthClaims.filter(
                      (c) => c.goalId === levelEntryId(PARK_LEADER_BENEFITS.nadiaMetalLevel),
                    ),
                  },
                  b,
                ).storedLots * recipe.batchQuantity,
              );
          }
          return {
            id: b.id,
            name:
              (getBuildingById(b.typeId)?.nameKo ?? b.typeId) +
              ' (' +
              b.positionX +
              ', ' +
              b.positionY +
              ')',
            detail:
              '수확 대기 ' +
              ready +
              ' · 생산 중 ' +
              pending +
              (budget.order?.buildingId === b.id ? ' · 예약 ' + budget.order.lots + '회' : ''),
          };
        })(),
      ];
    }),
  );
  const stock = { ...plans.stock };
  const assigned = new Set<string>();
  const zones: FieldReport['zones'] = [];
  for (const zone of d.zones) {
    const p = zone.program?.kind === 'nadia' ? zone.program : undefined;
    const notes: string[] = [],
      marks: { id: string; text: string }[] = [];
    zones.push({ id: zone.id, title: '자재 가공소', notes, marks });
    if (!p) continue;
    notes.push(
      '창고 ' +
        materials.map((k) => units[k] + ' ' + plans.stock[k]).join(' · ') +
        ' · 각 ' +
        plans.context.capacityPerMaterial +
        '개까지',
    );
    notes.push(
      '약정 ' + budget.held + '골드 · 사용 가능 ' + Math.max(0, budget.available) + '골드',
    );
    const plant = plants.find((b) => b.id === p.plant && zone.buildings.includes(b.id));
    if (plant) notes.push(plant.name + ' · ' + plant.detail);
    const queue = p.jobs.flatMap((id) => plans.resolve(id) ?? []);
    if (queue.length !== p.jobs.length)
      notes.push('완공·선결제했거나 견적이 바뀐 공사는 제외했어요.');
    if (p.priority === 'ready')
      queue.sort((a, b) => Number(!!a.unavailable) - Number(!!b.unavailable));
    for (const j of queue) {
      if (assigned.has(j.id)) {
        notes.push(j.name + ' · 다른 구역에서 이미 반영했어요.');
        continue;
      }
      assigned.add(j.id);
      const lack: string[] = [];
      for (const k of materials) {
        const n = j.costs[k] ?? 0;
        if (n > stock[k]) lack.push(units[k] + ' ' + (n - stock[k]));
        stock[k] = Math.max(0, stock[k] - n);
      }
      notes.push(
        j.name +
          ' · ' +
          (lack.length ? '부족 ' + lack.join(', ') : (j.unavailable ?? '자재 충족')) +
          ' · ' +
          j.costs.gold +
          '골드',
      );
      if (park.level >= 40 && plant && lack.length)
        marks.push({ id: plant.id, text: lack.join(', ') + ' 부족' });
    }
    if (plant && park.level >= 50) marks.push({ id: plant.id, text: plant.detail });
  }
  return { plants, jobs, zones };
}
