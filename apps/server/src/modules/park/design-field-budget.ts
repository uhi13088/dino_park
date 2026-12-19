import type { FieldReport } from '@dino-park/shared';
import { readBudget } from './policy-build-budget';
import { investmentPlans } from './policy-build-investment';
import type { PolicyContext } from './policy-types';

// The protected total includes unpaid commitments. Never cap it at the
// wallet balance; filling a reserve comes before funding the next trip.
export async function fieldFunds(ctx: PolicyContext): Promise<NonNullable<FieldReport['funds']>> {
  const budget = await readBudget(ctx, investmentPlans(ctx));
  return {
    balance: ctx.gold,
    available: Math.max(0, budget.available),
    protectedGold: ctx.gold - budget.available,
    committed: budget.held,
    target: ctx.active.includes(1) ? budget.goal?.name : undefined,
  };
}
