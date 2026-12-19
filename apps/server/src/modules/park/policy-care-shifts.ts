import { resolveDinosaurSpecies } from '@dino-park/game-data';
import {
  DANGER_HAPPINESS_THRESHOLD,
  DANGER_HUNGER_THRESHOLD,
  FEEDING_GOLD_COST,
} from '@dino-park/shared';
import {
  admissionSnapshot,
  currentDinosaurState,
  dinosaurCareBoundaries,
  type AdmissionDinosaur,
} from './park-admission.logic';
import { readBranch } from './park-branch-state';
import type { KeeperFactories } from './keeper-feed';
import { forecastKeeperRounds } from './policy-care-rounds';
import { KEEPER_SHIFT, readHabitatEnrichment } from './park-habitat-enrichment.logic';
import { candidateForRide, rideDinosaurIssue } from './park-rides.logic';
import { trainingView, type RideTraining } from './park-ride-training';
import {
  mealLayout,
  mealSites,
  pickMeal,
  reviewMeals,
  warning,
  type MealRecord,
} from './policy-care-feed';
import { nameOf, type Homes } from './policy-care-housing';
import type { PolicyContext, PolicyReading } from './policy-types';

const hour = 3600000;
function nextWarning(ctx: PolicyContext, d: AdmissionDinosaur, start: number, until: number) {
  for (const at of [
    start,
    ...dinosaurCareBoundaries(d, ctx.park, start, until).sort((a, b) => a - b),
  ]) {
    const care = currentDinosaurState(d, at, ctx.park);
    if (care.hunger > DANGER_HUNGER_THRESHOLD || care.happiness < DANGER_HAPPINESS_THRESHOLD)
      return at;
  }
  return Infinity;
}

export function reviewCare(
  ctx: PolicyContext,
  groups: Homes,
  records: MealRecord[],
  training: RideTraining,
  factories: KeeperFactories,
  bookings: Parameters<typeof forecastKeeperRounds>[4],
) {
  const { park, now } = ctx;
  const full = admissionSnapshot(park, now);
  const site = readBranch(park.harborService);
  const branch = site ? admissionSnapshot(park, now, undefined, site) : null;
  const claimed = new Set([...full.exhibitedDinosaurIds, ...(branch?.exhibitedDinosaurIds ?? [])]);
  const rows: PolicyReading[] = [];
  let rests = 0,
    shows = 0,
    rides = 0,
    trainable = 0;
  const currentStock =
    park.resourceInventory.find((s) => s.material === 'feed' && s.quality === 0)?.amount ?? 0;
  const ready = factories.ready(now);
  const { stock, factorySpent, rounds, covered, shortage, meals, misses, unstaffed } =
    forecastKeeperRounds(ctx, groups, factories, currentStock, bookings);
  const missedAnimals = [...misses.values()].reduce((sum, ids) => sum + ids.size, 0);
  const mealCount = (animals: number, visits: number) =>
    animals + '마리' + (visits > animals ? ' (' + visits + '회)' : '');
  const risks = groups
    .filter((g) => g.residents.length)
    .map((g) => {
      const snap = branch?.exhibits.has(g.b.id) ? branch : full;

      const staffingGap = unstaffed.get(g.b.id)?.size ?? 0;
      const missedIds = new Set([...(misses.get(g.b.id) ?? []), ...(unstaffed.get(g.b.id) ?? [])]);
      const missed = missedIds.size;
      let due = Infinity,
        count = 0;
      const warnings: { name: string; hunger: number; happiness: number }[] = [];
      const until = now + KEEPER_SHIFT.hours * hour;
      const environment = snap.enrichment.get(g.b.id)?.stress ?? 0;
      for (const d of [...g.residents].sort((a, b) => a.id.localeCompare(b.id))) {
        const occupant = g.current?.occupants.find((o) =>
          o.dinosaurId ? o.dinosaurId === d.id : o.speciesId === d.speciesId,
        );
        const stress = !occupant || warning(occupant, environment);
        const state = currentDinosaurState(d, now, park);
        const nowDanger =
          state.hunger > DANGER_HUNGER_THRESHOLD || state.happiness < DANGER_HAPPINESS_THRESHOLD;
        if (nowDanger)
          warnings.push({ ...state, name: resolveDinosaurSpecies(d)?.nameKo ?? d.speciesId });
        if (stress || nowDanger) rests++;
        else if (claimed.has(d.id)) {
          shows++;
          if (park.leaderId === 'mateo' && snap === full && candidateForRide(d)) {
            if (!rideDinosaurIssue(park, snap, d, now, training.completed)) rides++;
            if (trainingView(park, snap, d, now, training)?.status === 'available') trainable++;
          }
        }
        let deadline = nextWarning(ctx, d, now, until);
        for (const after of meals.get(d.id) ?? []) {
          const at = after.lastFedAt.getTime();
          if (deadline < at) break;
          deadline = nextWarning(ctx, after, at, until);
        }
        if (Number.isFinite(deadline) || stress || missedIds.has(d.id)) count++;
        due = Math.min(due, deadline);
      }
      warnings.sort((a, b) => b.hunger - a.hunger || a.happiness - b.happiness);
      return { ...g, due, missed, staffingGap, count, snap, warnings };
    });
  const priority = [...risks].sort(
    (a, b) =>
      a.due - b.due || b.missed - a.missed || b.count - a.count || a.b.id.localeCompare(b.b.id),
  );
  // A low mood is an actionable warning, not an emergency that suppresses every other card.
  const emergency =
    !currentStock && !ready && ctx.gold < FEEDING_GOLD_COST
      ? priority.find((g) => g.warnings[0]?.hunger > DANGER_HUNGER_THRESHOLD)
      : undefined;
  const first = emergency ?? priority.find((g) => Number.isFinite(g.due) || g.missed);
  const delta = (g: (typeof priority)[number]) =>
    g.due === now
      ? '발생 중'
      : Number.isFinite(g.due)
        ? Math.ceil((g.due - now) / 60000) + '분'
        : '12시간 내 없음';
  const live = first?.warnings[0];
  const manual = !live?.hunger
    ? '행복을 회복하도록 돌봐주세요.'
    : emergency
      ? '사료 보급이나 구호 지원을 확인하세요.'
      : currentStock
        ? '사료 1개로 직접 먹일 수 있어요.'
        : ready
          ? '사료 공장에서 ' + ready + '개를 수확해 직접 먹일 수 있어요.'
          : '직접 급식비는 ' + FEEDING_GOLD_COST + '골드예요.';
  rows.push({
    id: 32,
    status: emergency ? 'urgent' : first ? 'ready' : 'waiting',
    estimated: !live,
    target: first?.b.id,
    summary: live
      ? live.name + ' · 허기 ' + live.hunger + ' · 행복 ' + live.happiness + '. ' + manual
      : first
        ? nameOf(first.b) +
          (first.missed
            ? ' · 순회 급식 부족 ' + first.missed + '마리. '
            : ' · 허기·행복 경고까지 ' + delta(first) + '. ') +
          (first.staffingGap
            ? '순회 때 모두 챙기기 어려워요. 놓친 공룡은 직접 먹여 주세요.'
            : first.missed
              ? '사료 공장 생산량을 확인하거나 직접 먹여 주세요.'
              : '직접 돌봄을 먼저 확인하세요.')
        : '12시간 내 추가 급식 경고가 없어요.',
    metrics: [
      '현재 경고 ' +
        risks.reduce((s, g) => s + g.warnings.length, 0) +
        '마리 · 허기 80 초과 또는 행복 30 미만',
      '현재 사료 ' + currentStock + '개' + (ready ? ' · 공장 수확 가능 ' + ready + '개' : ''),
      ...(park.buildings.some((b) => readHabitatEnrichment(b)?.keeper?.employed)
        ? ['상시 사육사는 사료가 모자라도 골드를 대신 쓰지 않아요.']
        : []),
      ...(rounds
        ? [
            '예정 순회 ' + rounds + '건 · 급식 가능 ' + mealCount(meals.size, covered),
            ...(factorySpent
              ? ['순회 시각까지 생산분 중 사료 ' + factorySpent + '개 자동 수확 예상']
              : []),
            ...(unstaffed.size
              ? [
                  '순회 인력 부족으로 급식 대기 ' +
                    [...unstaffed.values()].reduce((n, ids) => n + ids.size, 0) +
                    '마리',
                ]
              : []),
            '순회 급식 부족 ' +
              mealCount(missedAnimals, shortage) +
              ' · 예상 잔여 사료 ' +
              stock +
              '개',
          ]
        : ['12시간 내 예정 순회 없음']),
    ],
  });
  const environments = [
    ...new Set(
      priority
        .filter((g) => Number.isFinite(g.due) || g.missed || g.count)
        .map((g) => g.environment),
    ),
  ];
  const next = priority.find((g) => Number.isFinite(g.due) || g.missed || g.count);
  rows.push({
    id: 48,
    status: environments.length >= 2 ? 'ready' : 'waiting',
    target: next?.b.id,
    estimated: true,
    summary:
      environments.length >= 2 && next
        ? nameOf(next.b) + '부터 돌봐주세요. 기존 순회는 유지하고 초원 밖은 직접 관리해요.'
        : '두 환경에 동시에 돌봄이 필요할 때 순서를 정해요.',
    metrics: environments.map((e) => {
      const rows = priority.filter((g) => g.environment === e);
      return (
        nameOf(rows[0].b) +
        ' · 주의 ' +
        rows.reduce((s, g) => s + g.count, 0) +
        '마리 · 허기·행복 경고 ' +
        delta(rows[0])
      );
    }),
  });
  rows.push({
    id: 46,
    status: rests ? 'ready' : shows ? 'done' : 'waiting',
    summary: '주의 ' + rests + '마리는 휴식을 우선해요. 공개 관찰 가능 ' + shows + '마리예요.',
    metrics:
      park.leaderId === 'mateo'
        ? ['훈련 가능 ' + trainable + '마리', '탑승 조건 충족 ' + rides + '마리']
        : ['탑승 체험 운영은 마테오 전용이에요.'],
  });
  const needsQuiet = (g: (typeof priority)[number]) =>
    !g.current ||
    g.current.status === 'blocked' ||
    g.current.occupants.some((o) => warning(o, g.snap.enrichment.get(g.b.id)?.stress));
  // Choose provisional bowls only for hungry groups. The real choice is made at the feed action.
  for (const id of [2, 37]) {
    let option: PolicyReading | undefined;
    for (const g of priority) {
      if (ctx.manual?.includes(g.b.id)) continue;
      const d = g.residents.find((d) => currentDinosaurState(d, now, park).hunger > 0);
      if (!d) continue;
      const sites = mealSites(park, g.b, d, now, g.snap.access.get(g.b.id) ?? []);
      const sheltered = needsQuiet(g);
      const bowl = pickMeal(sites, id === 37 && !sheltered, park.leaderId === 'alex');
      if (!bowl) continue;
      option = {
        id,
        target: g.b.id,
        status: 'ready',
        estimated: true,
        summary:
          resolveDinosaurSpecies(d)?.nameKo +
          ' 급식 · ' +
          (id === 37 && !sheltered && bowl.visible
            ? '관람 가능 지점 ' + bowl.visible + '곳'
            : '조용한 자리 우선') +
          ' · 이동 ' +
          bowl.walk +
          '칸',
        metrics: [
          '접근 가능 ' + sites.length + '곳',
          '관람면 거리 ' + bowl.clearance + '칸',
          '인접 개체 ' + bowl.near + '마리',
        ],
      };
      break;
    }
    const last = records.find((r) => r.id === id);
    const histories =
      id === 37
        ? (last?.history ?? []).flatMap((h) => {
            const g = priority.find((group) => group.b.id === h.home);
            if (
              !g ||
              ctx.manual?.includes(h.home) ||
              h.layout !== mealLayout(park, g.b, g.residents, g.snap.access.get(h.home) ?? [])
            )
              return [];
            const stats = reviewMeals(h, now);
            if (!stats.total) return [];
            const alert =
              stats.advisory &&
              ctx.active.includes(37) &&
              !ctx.paused &&
              !!g.current &&
              needsQuiet(g);
            return [{ g, stats, alert }];
          })
        : [];
    const hasLast = !!last && (!last.history || histories[0]?.g.b.id === last.history[0]?.home);
    const row: PolicyReading = option ?? {
      id,
      status: hasLast && last.bowl ? 'done' : 'waiting',
      summary: hasLast
        ? last.bowl
          ? '마지막 급식에는 ' + last.candidates + '곳 중 한 곳을 골랐어요.'
          : '마지막 급식은 접근할 자리가 두 곳 미만이라 비교하지 못했어요.'
        : '급식이 필요하고 접근 가능한 자리가 두 곳 이상일 때 적용해요.',
    };
    if (hasLast && last.bowl)
      row.metrics = [
        ...(row.metrics ?? []),
        '지난 급식 이동 ' + last.walk + '칸 · 가시 지점 ' + last.visible + '곳',
        last.witnesses == null
          ? '지난 급식 때 종과 먹이 그릇을 함께 볼 수 있던 자리의 손님 수 미확인'
          : '지난 급식 때 종과 먹이 그릇을 함께 볼 수 있던 자리의 손님 ' + last.witnesses + '명',
      ];
    // Show one explanation, separate from the provisional choice above. Do not queue
    // repeat notifications or replace the existing emergency and care priorities.
    const report =
      histories.find((h) => h.alert) ??
      histories.find((h) => h.g.b.id === option?.target) ??
      histories[0];
    if (report) {
      const { g, stats, alert } = report;
      const attention = g.missed || g.warnings.some((w) => w.hunger > DANGER_HUNGER_THRESHOLD);
      row.metrics = [
        ...(row.metrics ?? []),
        nameOf(g.b) +
          ' (' +
          g.b.positionX +
          ', ' +
          g.b.positionY +
          ') · 최근 7일 급식 ' +
          stats.total +
          '회 · 비교 가능 ' +
          stats.comparable +
          (stats.comparable
            ? '회 중 조용한 자리로 보호 전환 ' + stats.protectedCount + '회'
            : '회 · 그릇을 놓을 수 있는 자리가 두 곳 미만이었어요.') +
          (stats.unknown ? ' · 보호 사유 미확인 ' + stats.unknown + '회' : ''),
        '관람 기회 집계 가능 ' +
          stats.observable +
          '회 · 미확인 ' +
          (stats.total - stats.observable) +
          '회',
        ...(alert
          ? [
              attention
                ? '급식이 늦거나 사료가 부족해요. 32·48에서 돌봄 순서를 먼저 확인하세요.'
                : '보호 전환이 잦아요. 02로 조용히 먹이고 09에서 동료, 26에서 공간을 확인해 보세요.',
            ]
          : []),
      ];
    } else if (id === 37 && last) {
      row.metrics = [...(row.metrics ?? []), '같은 구성의 최근 7일 급식 비교 미확인'];
    }
    rows.push(row);
  }
  return { rows, claimed };
}
