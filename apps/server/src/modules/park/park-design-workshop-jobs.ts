import { BadRequestException } from '@nestjs/common';
import {
  getBuildingById,
  applyConstructionResearch,
  calculateMiraBuildingGold,
  calculateMiraBuildingSeconds,
  getGreatFigureById,
} from '@dino-park/game-data';
import type { WorkshopPlan, WorkshopPreview } from '@dino-park/shared';
import { accepts, shortened, support, profileAt, type Team } from '../great-figure/figure-support';
import { investmentPlans, type PolicyGoal } from './policy-build-investment';
import { readBudget } from './policy-build-budget';
import type { PolicyContext } from './policy-types';
import { nameOf } from './policy-care-housing';

export function scheduleOptions(ctx: PolicyContext) {
  const { park } = ctx;
  const investment = investmentPlans(ctx);
  const { context, team } = investment;
  const catalog = new Map<string, PolicyGoal>();
  catalog.set('road', {
    id: 'road',
    ref: 'road',
    name: '관람길 연결',
    level: 1,
    costs: { gold: 0, wood: 0, stone: 0, metal: 0 },
    requires: [],
    duration: () => 0,
  });
  for (const ref of ['amenity-bench', 'amenity-drinking-fountain']) {
    const type = getBuildingById(ref);
    if (!type) continue;
    const { unlockCondition: u } = type;
    const quote = applyConstructionResearch(
      context.completed,
      calculateMiraBuildingGold(ref, park.leaderId, type.baseCost ?? u.cost.gold),
      type.constructionTime ?? 60,
      u.cost.materials,
    );
    const id = 'build:' + ref + ':' + (park.buildings.filter((b) => b.typeId === ref).length + 1);
    catalog.set(id, {
      id,
      ref,
      name: type.nameKo + ' 신축',
      level: 1,
      costs: { wood: 0, stone: 0, metal: 0, ...quote.materials, gold: quote.gold },
      requires: [],
      duration: (staff) =>
        shortened(calculateMiraBuildingSeconds(ref, park, quote.seconds), support(staff, 'build')),
    });
  }
  for (const goal of investment.plans.values()) catalog.set(goal.id, goal);
  const figures = team.flatMap((f) => {
    const name = getGreatFigureById(f.figureId)?.nameKo;
    if (!name || !['study', 'build'].includes(profileAt(f).key)) return [];
    const posts = park.buildings
      .filter(
        (b) =>
          b.status === 'ACTIVE' &&
          !b.assignedGreatFigureId &&
          !team.some((t) => t.assignedBuildingId === b.id) &&
          accepts(f.figureId, b.typeId),
      )
      .map((b) => b.id);
    return [{ id: f.figureId, name, posts }];
  });
  return {
    investment,
    catalog,
    jobs: [...catalog.values()].map(({ id, name }) => ({ id, name })),
    figures,
  };
}
const time = (s: number) =>
  s === 0
    ? '즉시'
    : [
        s >= 3600 ? Math.floor(s / 3600) + '시간' : '',
        s % 3600 >= 60 ? Math.floor((s % 3600) / 60) + '분' : '',
        s % 60 ? (s % 60) + '초' : '',
      ]
        .filter(Boolean)
        .join(' ');
export async function schedulePreview(
  ctx: PolicyContext,
  p: Extract<WorkshopPlan, { feature: 36 | 42 }>,
  options: ReturnType<typeof scheduleOptions>,
): Promise<Omit<WorkshopPreview, 'feature' | 'slot' | 'zone'>> {
  const { investment, catalog, figures } = options;
  const jobs = p.jobs.map((id) => catalog.get(id));
  const { available } = await readBudget(ctx, investment);
  const free = { gold: available, ...investment.stock };
  const { team } = investment;
  const protectedGold = ctx.gold - available;
  const lines: string[] = [
    '현재 ' +
      ctx.gold.toLocaleString('ko-KR') +
      '골드 · 약정과 보호 기준 ' +
      protectedGold.toLocaleString('ko-KR') +
      '골드',
  ];
  let alternate: Team = team.map((f) => ({ ...f, assignedBuildingId: null }));
  const problems: string[] = [];
  if (p.feature === 42) {
    if (p.figure) {
      const selected = figures.find((f) => f.id === p.figure);
      if (!selected || (p.post && !selected.posts.includes(p.post)))
        throw new BadRequestException('위인이나 빈 자리를 다시 선택하세요.');
      const original = ctx.park.buildings.find(
        (b) => b.id === team.find((f) => f.figureId === p.figure)?.assignedBuildingId,
      );
      alternate = team.map((f) =>
        f.figureId === p.figure ? { ...f, assignedBuildingId: p.post ?? null } : f,
      );
      if (original)
        lines.push(selected.name + ' · ' + nameOf(original) + ' 배정을 먼저 해제해야 해요.');
    } else lines.push('비교안은 위인을 보유하고 아무도 배정하지 않았을 때예요.');
    lines.push(
      ...(['build', 'study'] as const).map(
        (key) =>
          (key === 'build' ? '공사' : '연구') +
          ' 시간 단축 ' +
          support(team, key).percent +
          '% → ' +
          support(alternate, key).percent +
          '%',
      ),
    );
  }
  let elapsed = 0,
    other = 0;
  for (const [i, job] of jobs.entries()) {
    if (!job) {
      problems.push(i + 1 + '번째는 이미 결제했거나 목록에서 빠졌어요. 새 일정을 선택하세요.');
      break;
    }
    const lacks: string[] = [];
    for (const [key, name] of [
      ['gold', '골드'],
      ['wood', '목재'],
      ['stone', '석재'],
      ['metal', '금속'],
    ] as const) {
      free[key] -= job.costs[key] ?? 0;
      // A target reserve can exceed today's balance. A free road still costs
      // nothing, and a material-only order does not draw on protected gold.
      if ((job.costs[key] ?? 0) > 0 && free[key] < 0)
        lacks.push(name + ' ' + (-free[key]).toLocaleString('ko-KR'));
    }
    elapsed += job.duration(team);
    other += job.duration(alternate);
    lines.push(
      i +
        1 +
        '. ' +
        job.name +
        ' · ' +
        job.costs.gold.toLocaleString('ko-KR') +
        '골드 · 누적 ' +
        time(elapsed) +
        (p.feature === 42 ? ' → ' + time(other) : ''),
    );
    if (!problems.length && (lacks.length || job.unavailable))
      problems.push(
        i +
          1 +
          '번째부터 보류 · ' +
          (lacks.length
            ? (protectedGold > 0 ? '약정과 보호 기준을 유지하려면 ' : '') +
              lacks.join(' · ') +
              ' 부족'
            : job.unavailable),
      );
  }
  lines.push(
    (free.gold < 0 ? '일정 후 부족액 ' : '일정 후 여유 ') +
      Math.abs(free.gold).toLocaleString('ko-KR') +
      '골드 · 목재 ' +
      free.wood +
      ' · 석재 ' +
      free.stone +
      ' · 금속 ' +
      free.metal,
  );
  return {
    title: p.feature === 42 ? '현재 배정 → 비교안' : '보호한 비용을 뺀 공사 예산',
    lines,
    issue: problems.join(' ') || undefined,
  };
}
