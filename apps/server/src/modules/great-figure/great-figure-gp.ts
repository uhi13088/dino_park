import { visitorCareerProgress } from '@dino-park/shared';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  CurrencyType,
  GREAT_FIGURE_CAREER_GP_REWARDS,
  GREAT_FIGURE_GP_TRACK_LABELS,
  GREAT_FIGURE_NEW_POINT_TRACKS,
  type GreatFigureCareerTrack,
  type GreatFigureNewPointTrack,
  type GreatFigurePointBalances,
  type GreatFigurePointTrack,
} from '@dino-park/shared';
import { completedCareerGpGrants } from './great-figure-career-gp';
import { completedWorkGpGrants, constructionGpGrants } from './great-figure-work-gp';

type PointGrant = {
  key: string;
  points: number;
  track: GreatFigureCareerTrack;
  repeatable?: boolean;
};
type Allocation = [track: GreatFigureNewPointTrack, points: number];

export const figurePointField = {
  general: 'greatFigurePoints',
  research: 'researchGreatFigurePoints',
  construction: 'constructionGreatFigurePoints',
  management: 'managementGreatFigurePoints',
  exploration: 'explorationGreatFigurePoints',
  husbandry: 'husbandryGreatFigurePoints',
  medical: 'medicalGreatFigurePoints',
  security: 'securityGreatFigurePoints',
  legacy: 'legacyGreatFigurePoints',
} as const satisfies Record<GreatFigurePointTrack, string>;

const tracks = Object.keys(figurePointField) as GreatFigurePointTrack[];
const allocationKeys: ReadonlySet<GreatFigureNewPointTrack> = new Set(
  GREAT_FIGURE_NEW_POINT_TRACKS,
);
const allocationPrefix = 'allocation:general:';

export const figurePointSelect = {
  greatFigurePoints: true,
  researchGreatFigurePoints: true,
  constructionGreatFigurePoints: true,
  managementGreatFigurePoints: true,
  explorationGreatFigurePoints: true,
  husbandryGreatFigurePoints: true,
  medicalGreatFigurePoints: true,
  securityGreatFigurePoints: true,
  legacyGreatFigurePoints: true,
} satisfies Prisma.CurrencySelect;

export function figurePointBalances(
  currency: Record<(typeof figurePointField)[GreatFigurePointTrack], number>,
): GreatFigurePointBalances {
  return Object.fromEntries(
    tracks.map((track) => [track, currency[figurePointField[track]]]),
  ) as GreatFigurePointBalances;
}

/** Reconcile server-verified candidates under the park and currency row locks. */
async function creditCareerPoints(
  tx: Prisma.TransactionClient,
  userId: string,
  candidates: readonly PointGrant[],
  recorded: Map<string, number>,
) {
  const newlyEarned = new Map<GreatFigureCareerTrack, number>();
  const firstGrants: { userId: string; key: string; points: number }[] = [];
  for (const { key, points, track, repeatable } of candidates) {
    const previous = recorded.get(key);
    if (previous !== undefined && (!repeatable || points <= previous)) continue;
    const increment = points - (previous ?? 0);
    if (increment <= 0) continue;
    newlyEarned.set(track, (newlyEarned.get(track) ?? 0) + increment);
    recorded.set(key, points);
    if (repeatable) {
      await tx.greatFigureGpGrant.upsert({
        where: { userId_key: { userId, key } },
        create: { userId, key, points },
        update: { points },
      });
    } else {
      firstGrants.push({ userId, key, points });
    }
  }
  if (firstGrants.length) await tx.greatFigureGpGrant.createMany({ data: firstGrants });

  const currency = newlyEarned.size
    ? await tx.currency.update({
        where: { userId },
        data: Object.fromEntries(
          [...newlyEarned].map(([track, increment]) => [figurePointField[track], { increment }]),
        ),
        select: figurePointSelect,
      })
    : await tx.currency.findUniqueOrThrow({ where: { userId }, select: figurePointSelect });
  const balances = figurePointBalances(currency);
  for (const [track, points] of newlyEarned) {
    await tx.transaction.create({
      data: {
        userId,
        type: 'REWARD',
        currencyType: CurrencyType.GREAT_FIGURE_POINT,
        amount: points,
        reason: `${GREAT_FIGURE_GP_TRACK_LABELS[track]} 정산`,
        balanceAfter: balances[track],
      },
    });
  }
  return balances;
}

/** Keep completed construction records even if removed before the first wallet visit. */
export async function retainDemolishedConstructionGp(
  tx: Prisma.TransactionClient,
  userId: string,
  building: Parameters<typeof constructionGpGrants>[0][number],
  settledAt: Date,
) {
  const candidates = constructionGpGrants([building], settledAt);
  if (!candidates.length) return;
  const recorded = await tx.greatFigureGpGrant.findMany({
    where: { userId, key: { in: candidates.map(({ key }) => key) } },
    select: { key: true, points: true },
  });
  if (recorded.length === candidates.length) return;
  await creditCareerPoints(
    tx,
    userId,
    candidates,
    new Map(recorded.map(({ key, points }) => [key, points])),
  );
}

function readLegacyAllocation(input: unknown): Allocation[] {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('분야별로 나눌 GP를 확인해주세요.');

  const allocation: Allocation[] = [];
  for (const [key, points] of Object.entries(input)) {
    const track = key as GreatFigureNewPointTrack;
    if (
      !allocationKeys.has(track) ||
      typeof points !== 'number' ||
      !Number.isSafeInteger(points) ||
      points < 0
    )
      throw new BadRequestException('배분할 수 있는 분야와 정수 GP를 확인해주세요.');
    if (points > 0) allocation.push([track, points]);
  }
  if (!allocation.length) throw new BadRequestException('배분할 GP를 입력해주세요.');
  return allocation;
}

/** Spend all carried common points once. Exact retries preserve the original transfer. */
export async function allocateLegacyGreatFigurePoints(
  tx: Prisma.TransactionClient,
  userId: string,
  input: unknown,
) {
  const allocation = readLegacyAllocation(input);
  const recorded = await tx.greatFigureGpGrant.findMany({
    where: { userId, key: { startsWith: allocationPrefix } },
    select: { key: true, points: true },
  });
  if (recorded.length) {
    const previous = new Map(recorded.map(({ key, points }) => [key, points]));
    if (
      previous.size === allocation.length &&
      allocation.every(([track, points]) => previous.get(allocationPrefix + track) === points)
    )
      return;
    throw new BadRequestException('공용 GP는 이미 배분했어요.');
  }

  const { greatFigurePoints } = await tx.currency.findUniqueOrThrow({
    where: { userId },
    select: { greatFigurePoints: true },
  });
  const total = allocation.reduce((sum, [, points]) => sum + points, 0);
  if (greatFigurePoints <= 0) throw new BadRequestException('배분할 공용 GP가 없어요.');
  if (!Number.isSafeInteger(total) || total !== greatFigurePoints)
    throw new BadRequestException('보유 공용 GP 전부와 배분 합계가 같아야 해요.');

  const currency = await tx.currency.update({
    where: { userId },
    data: {
      greatFigurePoints: { decrement: total },
      ...Object.fromEntries(
        allocation.map(([track, increment]) => [figurePointField[track], { increment }]),
      ),
    },
    select: figurePointSelect,
  });
  await tx.greatFigureGpGrant.createMany({
    data: allocation.map(([track, points]) => ({ userId, key: allocationPrefix + track, points })),
  });
  const balances = figurePointBalances(currency);
  const reason = '기존 공용 GP 배분';
  await tx.transaction.createMany({
    data: [
      {
        userId,
        type: 'SPEND',
        currencyType: CurrencyType.GREAT_FIGURE_POINT,
        amount: -total,
        reason,
        balanceAfter: balances.general,
      },
      ...allocation.map(([track, points]) => ({
        userId,
        type: 'EARN' as const,
        currencyType: CurrencyType.GREAT_FIGURE_POINT,
        amount: points,
        reason: `${reason} · ${GREAT_FIGURE_GP_TRACK_LABELS[track]}`,
        balanceAfter: balances[track],
      })),
    ],
  });
}

/** Reconcile durable career work. Common GP already in the account is carried separately. */
export async function syncGreatFigurePoints(
  tx: Prisma.TransactionClient,
  userId: string,
  park: { id: string; totalVisitors: number },
) {
  const at = new Date();
  const [recorded, workGrants, careerGrants] = await Promise.all([
    tx.greatFigureGpGrant.findMany({ where: { userId }, select: { key: true, points: true } }),
    completedWorkGpGrants(tx, park.id, at),
    completedCareerGpGrants(tx, userId, park, at),
  ]);
  const grants = new Map(recorded.map(({ key, points }) => [key, points]));
  // Old saves already received 10 GP per 100. Keep it and credit only new progress.
  const prior = grants.get('management:visitors') ?? 0;
  const terms = GREAT_FIGURE_CAREER_GP_REWARDS.management;
  const visitor = careerGrants.find((c) => c.key === 'management:visitors');
  // Freeze the original ledger at its previous high water mark. Track only the
  // post-threshold delta separately so archived credits are never paid twice.
  if (visitor && park.totalVisitors > terms.earlyVisitors) {
    const paidThrough = Math.max(
      terms.earlyVisitors,
      (prior / terms.visitorPoints) * terms.visitorInterval,
    );
    const delta = visitor.points - visitorCareerProgress(paidThrough).points;
    visitor.points = visitorCareerProgress(terms.earlyVisitors).points;
    if (delta > 0)
      careerGrants.push({
        track: 'management',
        key: 'management:visitors:later',
        points: delta,
        repeatable: true,
      });
  }
  const balances = await creditCareerPoints(tx, userId, [...workGrants, ...careerGrants], grants);

  return {
    points: balances.general,
    balances,
    legacyAllocationAvailable: balances.general > 0,
    paidVisitors: park.totalVisitors,
    securityProgress: {
      safeSpecies: [...grants.keys()].filter((k) => k.startsWith('security:safe-species:')).length,
      checked: grants.has('security:safety:first'),
      nextCenter: GREAT_FIGURE_CAREER_GP_REWARDS.security.centerMilestones.find(
        (m) => !grants.has('security:center:' + m.minimumLevel),
      )?.minimumLevel,
    },
    nextVisitorRewardIn: visitorCareerProgress(park.totalVisitors).nextIn,
  };
}
