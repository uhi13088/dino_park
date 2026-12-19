import {
  dinosaurWelfareProfile,
  experimentalHybridEnvironment,
  getDinosaurById,
} from '@dino-park/game-data';
import { qualityFlag, twoQualities } from './policy-care-inventory';
import { mealEvidence, mealRecord, type MealRecord } from './policy-care-feed';
import { homes, inspectHousing } from './policy-care-housing';
import { reviewSurveys } from './policy-care-field';
import { reviewEggs } from './policy-care-eggs';
import { careBookings } from './policy-care-rounds';
import { keeperFactories } from './keeper-feed';
import { reviewCare } from './policy-care-shifts';
import { reviewGenetics } from './policy-care-genetics';
import { loadRideTraining } from './park-ride-training';
import type { PolicyContext, PolicyResult, PolicyPark } from './policy-types';

export function careAwards(
  park: Pick<PolicyPark, 'resourceInventory' | 'dinosaurCollections' | 'experimentalHybridRecipes'>,
  records: Set<string>,
) {
  const earned: number[] = [];
  if (records.has(mealEvidence)) earned.push(37);
  if (records.has(qualityFlag) || twoQualities(park.resourceInventory)) earned.push(41);
  if (
    records.has('policy:archive') ||
    park.experimentalHybridRecipes.some((r) => r.source === 'archive')
  )
    earned.push(45);
  const sizes = new Set(
    park.dinosaurCollections.flatMap((c) => {
      const s = getDinosaurById(c.speciesId);
      return s && experimentalHybridEnvironment(s) ? [dinosaurWelfareProfile(s).size] : [];
    }),
  );
  if (sizes.size >= 3) earned.push(46);
  return earned;
}
export async function carePolicies(ctx: PolicyContext): Promise<PolicyResult> {
  const { tx, park } = ctx;
  const [receipts, training, field, factories, bookings] = await Promise.all([
    tx.storyFlag.findMany({
      where: {
        userId: park.userId,
        flagId: {
          in: [mealEvidence, mealRecord + 2, mealRecord + 37, qualityFlag, 'policy:archive'],
        },
      },
      select: { flagId: true, value: true },
    }),
    loadRideTraining(tx, park),
    reviewSurveys(ctx),
    keeperFactories(tx, park),
    careBookings(ctx),
  ]);
  const groups = homes(ctx);
  const welfare = inspectHousing(ctx, groups);
  const care = reviewCare(
    ctx,
    groups,
    receipts.flatMap((r) =>
      r.flagId.startsWith(mealRecord) ? [r.value as unknown as MealRecord] : [],
    ),
    training,
    factories,
    bookings,
  );
  const [eggs, lab] = await Promise.all([
    reviewEggs(ctx, care.claimed, welfare.preview, field),
    reviewGenetics(ctx, field),
  ]);
  return {
    rows: [...welfare.rows, ...care.rows, ...field.rows, ...eggs, ...lab],
    earned: careAwards(park, new Set(receipts.map((r) => r.flagId))),
  };
}
