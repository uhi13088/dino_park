import { admissionSnapshot } from './park-admission.logic';
import { readBudget, materialAdvice } from './policy-build-budget';
import { investmentPlans, researchAdvice, teamAdvice } from './policy-build-investment';
import { mapAdvice } from './policy-build-map';
import { transportAdvice } from './policy-build-transport';
import { vaultAdvice } from './policy-build-vault';
import type { PolicyContext, PolicyResult } from './policy-types';

export async function buildPolicies(ctx: PolicyContext): Promise<PolicyResult> {
  const snap = admissionSnapshot(ctx.park, ctx.now);
  const plans = investmentPlans(ctx);
  const budget = await readBudget(ctx, plans);
  const shuttle = snap.shuttle.state.destinations.some(
    (d) => d.route?.status === 'running' && !!d.route.estimate,
  );
  const rows = [
    budget.reading,
    await materialAdvice(ctx, plans, budget, false),
    await materialAdvice(ctx, plans, budget, true),
    await vaultAdvice(ctx, snap, plans, budget.goal, budget.nextCharge, budget.free),
    researchAdvice(plans, budget.goal),
    teamAdvice(ctx, plans, budget.goal),
    ...mapAdvice(ctx, snap, plans, budget.goal),
    ...transportAdvice(ctx, snap, budget.trips),
  ];
  for (const row of rows) {
    if (row.status !== 'ready') continue;
    const direct = budget.goal && [17, 30, 31].includes(row.id) && row.target === budget.goal.ref;
    // The target may draw on its own envelope, but never on a pending payment.
    const cost = direct ? budget.goal!.costs.gold : row.cost;
    if (direct) delete row.cost;
    if (cost && cost > budget.free) {
      row.status = 'blocked';
      row.metrics = [...(row.metrics ?? []), row.summary];
      row.summary = `잔액에서 약정액을 남기면 ${cost - budget.free}골드가 더 필요해요.`;
    }
  }
  return {
    rows,
    goals: [...plans.plans.values()].map(({ id, name }) => ({ id, name })),
    availableGold: budget.available,
    earned: [
      ...(budget.completedShift ? [42] : []),
      ...(budget.trips.returns > 0 || shuttle ? [43] : []),
    ],
  };
}
