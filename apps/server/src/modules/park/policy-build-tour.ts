import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  PARK_SAFARI,
  isSafariRouteUsable,
  safariLegMilliseconds,
  type ParkSafariResponse,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';

export const SAFARI_TRIPS = 'policy-safari:v1';
export type TripAction = { stage: 'depart' | 'return' | 'finish'; revision: number; id?: string };
export type TripHistory = {
  departures: number;
  returns: number;
  observedStops: number;
  lastReturnAt?: number;
  trip?: {
    id: string;
    course: string;
    phase: 'depart' | 'return' | 'finish';
    at: number;
    stops: number;
  };
};
export const readTrips = (data: unknown): TripHistory => {
  const history = data as TripHistory | null;
  return history &&
    Number.isSafeInteger(history.departures) &&
    Number.isSafeInteger(history.returns) &&
    Number.isSafeInteger(history.observedStops)
    ? history
    : { departures: 0, returns: 0, observedStops: 0 };
};

export function nextTrip(
  history: TripHistory,
  request: TripAction,
  current: ParkSafariResponse,
  now: number,
): TripHistory {
  const trip = history.trip;
  const tour = current.tour;
  if (
    request.revision !== current.revision ||
    current.parkLevel < PARK_SAFARI.unlockParkLevel ||
    !tour ||
    !isSafariRouteUsable(current.layout, current.bounds, current.blockedTiles, tour.path)
  )
    throw new ConflictException('현재 길과 정차 지점이 달라졌어요. 지도를 다시 확인하세요.');
  const course = createHash('sha256')
    .update(JSON.stringify([current.revision, tour.path, current.layout]))
    .digest('hex');
  if (request.stage === 'depart')
    return {
      ...history,
      departures: history.departures + 1,
      trip: {
        id: randomUUID(),
        course,
        phase: 'depart',
        at: now,
        stops: Number(!!tour.views[0]?.sightings.length),
      },
    };
  if (!trip || trip.id !== request.id || trip.course !== course)
    throw new ConflictException('운행 중인 지프와 경로를 다시 확인하세요.');
  if (request.stage === trip.phase) return history;
  if (
    (request.stage === 'return' ? trip.phase !== 'depart' : trip.phase !== 'return') ||
    now - trip.at < safariLegMilliseconds(tour.path)
  )
    throw new BadRequestException('아직 다음 정차 지점에 도착하지 않았어요.');
  if (request.stage === 'return')
    return {
      ...history,
      trip: {
        ...trip,
        phase: 'return',
        at: now,
        stops: trip.stops + Number(!!tour.views[1]?.sightings.length),
      },
    };
  return {
    ...history,
    returns: history.returns + 1,
    observedStops: history.observedStops + trip.stops,
    lastReturnAt: now,
    trip: { ...trip, phase: 'finish', at: now },
  };
}

export async function trackTour(
  tx: Prisma.TransactionClient,
  userId: string,
  request: TripAction,
  current: ParkSafariResponse,
  now: number,
) {
  const key = { userId, flagId: SAFARI_TRIPS };
  const where = { userId_flagId: key };
  const prior = await tx.storyFlag.findUnique({ where });
  const history = nextTrip(readTrips(prior?.value), request, current, now);
  const value = history as Prisma.InputJsonObject;
  await tx.storyFlag.upsert({ where, create: { ...key, value }, update: { value } });
  return { id: history.trip!.id, returns: history.returns, stops: history.trip!.stops };
}
