import { ParkOperationsService } from './park-operations.service';
import { ParkHarborService } from './park-harbor.service';
import { ParkShuttleService } from './park-shuttle.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ResourcesService } from '../resources/resources.service';
import { AT, world } from './park-admission.fixtures';
import type { ParkRideVenue } from '@prisma/client';

export function setup() {
  const park = {
    ...world(),
    id: 'park',
    userId: 'user',
    level: 1,
    exp: 0,
    economySettledAt: new Date(AT),
    onlineUntil: new Date(AT + 3600000),
    visitorRemainder: 0,
    visitorDepartures: [] as number[],
    maintenanceRemainder: 0,
    totalVisitors: 0,
    totalAdmissionGold: 0,
    recoveryIntroVisitors: 0,
    recoveryLoan: null as { principal: number } | null,
    firstVisitorsRewarded: false,
    leaderId: null as string | null,
    rideVenues: [] as ParkRideVenue[],
  };
  const currency = { gold: 10000 };
  const constructionStock = new Map<string, number>();
  const storyFlags = new Set<string>();
  const patch = (target: object, data: Record<string, unknown>) => {
    for (const [field, value] of Object.entries(data)) {
      (target as Record<string, unknown>)[field] =
        value && typeof value === 'object' && 'increment' in value
          ? Number((target as Record<string, unknown>)[field]) + Number(value.increment)
          : value;
    }
    return target;
  };
  const tx = {
    $queryRaw: jest.fn(),
    park: {
      findUnique: jest.fn(async () => park),
      findUniqueOrThrow: jest.fn(async () => park),
      update: jest.fn(async ({ data }) => patch(park, data)),
    },
    currency: {
      findUniqueOrThrow: jest.fn(async () => currency),
      update: jest.fn(async ({ data }) => patch(currency, data)),
      updateMany: jest.fn(async ({ where, data }) => {
        if (currency.gold < where.gold.gte) return { count: 0 };
        currency.gold -= data.gold.decrement;
        return { count: 1 };
      }),
    },
    transaction: { create: jest.fn() },
    parkTechnologyResearch: { findMany: jest.fn().mockResolvedValue([]) },
    parkGrowthClaim: { findMany: jest.fn().mockResolvedValue([]), createMany: jest.fn() },
    firstSynthesisJob: { findUnique: jest.fn().mockResolvedValue(null) },
    resourceInventory: {
      findUnique: jest.fn().mockResolvedValue({ produced: 0 }),
      findMany: jest.fn(async () =>
        [...constructionStock].map(([material, amount]) => ({ material, amount })),
      ),
      updateMany: jest.fn(async ({ where, data }) => {
        const available = constructionStock.get(where.material) ?? 0;
        if (available < where.amount.gte) return { count: 0 };
        constructionStock.set(where.material, available - data.amount.decrement);
        return { count: 1 };
      }),
    },
    parkRideVenue: {
      update: jest.fn(async ({ where, data }) => {
        const found = park.rideVenues.find(({ id }) => id === where.id);
        return found ? patch(found, data) : null;
      }),
    },
    greatFigureActivity: { createMany: jest.fn() },
    storyFlag: {
      findMany: jest.fn(async ({ where }) =>
        (where.flagId?.in ?? [...storyFlags])
          .filter((id: string) => storyFlags.has(id))
          .map((flagId: string) => ({ flagId })),
      ),
      createMany: jest.fn(async ({ data }) => {
        for (const { flagId } of data) storyFlags.add(flagId);
      }),
    },
    building: {
      update: jest.fn(async ({ where, data }) => {
        const found = park.buildings.find(({ id }) => id === where.id);
        return found ? patch(found, data) : null;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        park.buildings.filter((b) => where.id.in.includes(b.id)).forEach((b) => patch(b, data));
      }),
    },
    dinosaur: {
      update: jest.fn(async ({ where, data }) => {
        const found = park.dinosaurs.find(({ id }) => id === where.id);
        return found ? patch(found, data) : null;
      }),
    },
  };
  const prisma = { $transaction: jest.fn(async (callback) => callback(tx)) };
  const service = new ParkOperationsService(prisma as unknown as PrismaService);
  const resources = new ResourcesService(prisma as unknown as PrismaService, service);
  const shuttle = new ParkShuttleService(prisma as unknown as PrismaService, service, resources);
  const harbor = new ParkHarborService(prisma as unknown as PrismaService, service, resources);
  const settle = (seconds: number) =>
    service.settleInTransaction(tx as never, 'user', false, new Date(AT + seconds * 1000));
  return { service, harbor, shuttle, settle, tx, park, currency, constructionStock, storyFlags };
}
