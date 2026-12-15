import { getTechnology } from '@dino-park/game-data';
import type { ParkInvestmentAdvice, ResearchStateResponse } from '@dino-park/shared';
import { projectInvestment } from '../park/park-project-advice';
import type { duties } from '../park/park-duty';
import type { readResearch } from './read-research';

type Order = Awaited<ReturnType<typeof duties>>[number];
type Goal = Order['goal'];

export function availableInvestment(gold: number, orders: Order[]) {
  const pending = orders.filter((o) => o.status === 'pending');
  const goals = pending.map((o) => o.goal).filter((g) => g.key !== 'none');
  const balance = gold - pending.reduce((n, o) => n + o.cost + o.allowance, 0);
  return { goals, balance };
}

// Resolve prerequisites with the same path as the Lv.50 project guide. Check the
// resulting step against the live quote (including slots and builders) before linking.
export function vaultInvestment(
  state: ResearchStateResponse,
  world: Awaited<ReturnType<typeof readResearch>>,
  orders: Order[],
): ParkInvestmentAdvice | undefined {
  const { context, park } = world;
  const { goals, balance } = availableInvestment(state.gold, orders);
  const wait = (reason: string): ParkInvestmentAdvice => ({
    kind: 'wait',
    id: '',
    title: '',
    protected: true,
    reason,
  });
  function plan(id: string, goal?: Goal): ParkInvestmentAdvice | undefined {
    const step = projectInvestment(
      {
        park,
        labLevel: context.labLevel,
        research: context.completed,
        currency: { gold: state.gold },
      },
      { goldCapacity: state.goldCapacity, capacityPerMaterial: state.capacityPerMaterial },
      id,
    );
    if (!step) return;
    const f = state.facilities.find((x) => x.typeId === step.building);
    const t = state.technologies.find((x) => x.id === step.technology);
    const quote = f?.next ?? t?.next;
    if (
      !quote ||
      (f && f.building?.status !== 'ACTIVE') ||
      (t && state.queue.jobs.some((j) => j.technologyId === t.id))
    )
      return;
    if (quote.unavailableReason) return;
    const key = [t ? 'tech' : 'facility', step.technology ?? step.building, quote.level].join(':');
    const direct = goal?.key === key;
    const reserves = goals.filter((g) => g.key !== key);
    const price = quote.costs.gold;
    if (price <= 0 || balance - price < Math.max(0, ...reserves.map((g) => g.gold))) return;
    if (
      reserves.some(
        (g) =>
          state.stock.wood - quote.costs.wood < g.wood ||
          state.stock.stone - quote.costs.stone < g.stone,
      )
    )
      return;
    if (
      direct &&
      (goal.gold !== price || goal.wood !== quote.costs.wood || goal.stone !== quote.costs.stone)
    )
      return;
    const target = getTechnology(id);
    const reason = direct
      ? '보호 중인 목표예요. 사용하면 해당 근무 예약이 중단될 수 있어요.'
      : goal
        ? goal.title + '에 먼저 필요해요.'
        : t && t.id === id
          ? (target?.description ?? '다음 단계 연구를 시작할 수 있어요.')
          : target
            ? target.name + ' 연구에 먼저 필요해요.'
            : '다음 연구 단계를 열 수 있어요.';
    return {
      kind: t ? 'tech' : 'facility',
      id: t?.id ?? f!.typeId,
      title: step.label,
      reason,
      protected: !!goal,
      cost: price,
      remaining: state.gold - price,
    };
  }
  for (const goal of goals) {
    const [kind, id, level] = goal.key.split(':');
    if (kind === 'hybrid')
      return {
        kind: 'hybrid',
        id: goal.key,
        title: '합성 조건',
        protected: true,
        reason: goal.title + '의 보호 중인 합성 비용과 재료를 확인하세요.',
      };
    const quote =
      kind === 'tech'
        ? state.technologies.find((t) => t.id === id)?.next
        : state.facilities.find((f) => f.typeId === id)?.next;
    if (quote?.level !== Number(level)) continue;
    const action = plan(id, goal);
    if (action) return action;
  }
  if (goals.length)
    return wait('예약 근무의 투자금을 보호하고 있어요. 목표와 필요 자재를 확인하세요.');
  const candidates = state.technologies.filter(
    (t) => t.connected && t.next && t.prerequisites.every((p) => p.completedLevel >= p.level),
  );
  const next = candidates.find((t) => t.next!.labLevel > context.labLevel);
  if (next) {
    const lab = plan(next.id);
    if (lab) return lab;
  }
  for (const t of candidates) {
    if (t.next?.unavailableReason || !t.next?.costs.gold) continue;
    const action = plan(t.id);
    if (action) return action;
  }
}
