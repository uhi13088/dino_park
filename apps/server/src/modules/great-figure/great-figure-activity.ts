import type { Prisma } from '@prisma/client';

export const FIGURE_ACTIVITY = {
  feed: 'feed',
  herbivoreFeed: 'herbivore-feed',
  interact: 'interact',
  stressFree: 'stress-free-placement',
  builtFacility: 'built-facility',
  forestAdmission: 'forest-admission',
  themedAdmission: 'themed-admission',
  careerFedSpecies: 'career-fed-species',
  careerInteractedSpecies: 'career-interacted-species',
  careerStressFreeSpecies: 'career-stress-free-species',
  careerSafeSpecies: 'career-safe-species',
  careerSafeCenterLevel: 'career-safe-center-level',
} as const;

export type FigureActivity = {
  key: (typeof FIGURE_ACTIVITY)[keyof typeof FIGURE_ACTIVITY];
  subjectId: string;
};

export async function recordFigureActivities(
  tx: Prisma.TransactionClient,
  userId: string,
  activities: readonly FigureActivity[],
) {
  if (!activities.length) return;
  await tx.greatFigureActivity.createMany({
    data: activities.map((activity) => ({ userId, ...activity })),
    skipDuplicates: true,
  });
}
