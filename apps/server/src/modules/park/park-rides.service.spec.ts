import { PARK_DINOSAUR_RIDES } from '@dino-park/shared';
import { BuildingStatus, type ParkRideVenue } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ResourcesService } from '../resources/resources.service';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import type { ParkOperationsService } from './park-operations.service';
import { ParkRidesService } from './park-rides.service';

const date = new Date(AT);
const input = { dinosaurId: 'para', positionX: 14, positionY: 7 };

function fixture() {
  const park = {
    ...world(),
    id: 'park',
    userId: 'owner',
    level: 3,
    leaderId: null as string | null,
    rideVenues: [] as ParkRideVenue[],
  };
  let gold = 2000;
  let saved: unknown;
  const tx = {
    storyFlag: {
      findMany: jest.fn(async () => (saved ? [{ value: structuredClone(saved) }] : [])),
      upsert: jest.fn(async ({ update }) => {
        saved = structuredClone(update.value);
      }),
    },
    park: {
      findUniqueOrThrow: jest.fn(async () => ({
        ...park,
        buildings: [...park.buildings],
        rideVenues: [...park.rideVenues],
      })),
      update: jest.fn(async ({ data }: { data: { leaderId: string } }) => {
        Object.assign(park, data);
        return park;
      }),
    },
    currency: { findUniqueOrThrow: jest.fn(async () => ({ gold })) },
    building: {
      create: jest.fn(async ({ data }: { data: Partial<ReturnType<typeof building>> }) => {
        const created = {
          ...building('ride-building', PARK_DINOSAUR_RIDES.buildingTypeId, 0, 0),
          ...data,
        };
        park.buildings.push(created);
        return created;
      }),
    },
    parkRideVenue: {
      create: jest.fn(
        async ({
          data,
        }: {
          data: Pick<ParkRideVenue, 'parkId' | 'buildingId' | 'dinosaurId' | 'speciesId'>;
        }) => {
          const created: ParkRideVenue = {
            id: 'venue',
            enabled: true,
            totalGold: 0,
            offlineThirds: 0,
            totalRiders: 0,
            nextAvailableAt: null,
            pendingReadyAt: null,
            pendingDinosaurId: null,
            pendingPrice: null,
            waitingDinosaurId: null,
            waitingUntil: null,
            createdAt: date,
            updatedAt: date,
            ...data,
          };
          park.rideVenues.push(created);
          return created;
        },
      ),
      update: jest.fn(async ({ data }: { data: Partial<ParkRideVenue> }) => {
        Object.assign(park.rideVenues[0], data);
        return park.rideVenues[0];
      }),
    },
  };
  const db = { $transaction: (action: (client: typeof tx) => Promise<unknown>) => action(tx) };
  const operations = {
    settleInTransaction: jest.fn(async () => ({ settledAt: date })),
    positionFree: jest.fn(() => true),
  };
  const resources = {
    spendGold: jest.fn(async (_tx: typeof tx, _user: string, amount: number) => {
      gold -= amount;
    }),
  };
  const service = new ParkRidesService(
    db as unknown as PrismaService,
    operations as unknown as ParkOperationsService,
    resources as unknown as ResourcesService,
  );
  return { service, park, tx, operations, resources };
}

it('locks selection and books the standard building and debit once on a repeated placement', async () => {
  const { service, park, tx, resources } = fixture();
  await expect(service.get('owner')).resolves.toMatchObject({ leaderId: null, venueLimit: 1 });
  await expect(service.construct('owner', input)).rejects.toThrow('마테오');
  await service.setLeader('owner', 'mateo');
  await service.setLeader('owner', 'mateo');
  await expect(service.setLeader('owner', 'alex')).rejects.toThrow('이미 선택');
  expect(tx.park.update).toHaveBeenCalledTimes(1);
  await expect(service.get('owner')).resolves.toMatchObject({ constructionGold: 600 });

  const started = await service.construct('owner', input);
  expect(started).toMatchObject({
    gold: 1400,
    constructionGold: 1500,
    venues: [{ speciesId: 'parasaurolophus', ticketGold: 10, status: BuildingStatus.CONSTRUCTING }],
  });
  await expect(service.construct('owner', input)).resolves.toMatchObject(started);
  await expect(service.construct('owner', { ...input, positionY: 6 })).rejects.toThrow('같은 종');
  expect(resources.spendGold).toHaveBeenCalledTimes(1);
  expect(tx.building.create).toHaveBeenCalledTimes(1);
  expect(tx.parkRideVenue.create).toHaveBeenCalledTimes(1);
  park.rideVenues.length = 0;
  await expect(service.get('owner')).resolves.toMatchObject({ constructionGold: 1500 });
});

it('rejects unsupported dinosaurs, crowded footprints and unhealthy placements before spending', async () => {
  const { service, park, operations, resources } = fixture();
  park.leaderId = 'mateo';
  operations.positionFree.mockReturnValueOnce(false);
  await expect(service.construct('owner', input)).rejects.toThrow('겹치지');
  park.dinosaurs[0].hunger = 70;
  await expect(service.construct('owner', input)).rejects.toThrow('급식이나 교감');
  park.dinosaurs[0].hunger = 0;
  park.dinosaurs.push(dinosaur('unsupported', 'tyrannosaurus-rex'));
  await expect(service.construct('owner', { ...input, dinosaurId: 'unsupported' })).rejects.toThrow(
    '이 종',
  );
  park.roadLayout = [];
  await expect(service.construct('owner', input)).rejects.toThrow('관람길');
  expect(resources.spendGold).not.toHaveBeenCalled();
});

it('cancels an unsettled ride when pausing and keeps the dinosaur rest timer', async () => {
  const { service, park } = fixture();
  park.leaderId = 'mateo';
  await service.construct('owner', input);
  const pendingReadyAt = new Date(AT + 30_000);
  const nextAvailableAt = new Date(AT + 60_000);
  Object.assign(park.rideVenues[0], {
    pendingReadyAt,
    nextAvailableAt,
    pendingDinosaurId: 'para',
    pendingPrice: 10,
  });
  await expect(service.update('owner', 'venue', { enabled: false })).resolves.toMatchObject({
    venues: [
      { enabled: false, currentRideEndsAt: null, nextAvailableAt: nextAvailableAt.toISOString() },
    ],
  });
});

it('requires individual training and only charges once for a safe, eligible dinosaur', async () => {
  const { service, park, resources } = fixture();
  park.leaderId = 'mateo';
  const dino = park.dinosaurs[0];
  dino.speciesId = 'muttaburrasaurus';
  await expect(service.train('owner', dino.id)).rejects.toThrow('Lv.10');
  park.level = 10;
  dino.speciesId = 'stegosaurus';
  await expect(service.train('owner', dino.id)).rejects.toThrow('안장');
  dino.speciesId = 'muttaburrasaurus';
  await expect(service.construct('owner', input)).rejects.toThrow('훈련');
  const state = await service.train('owner', dino.id);
  expect(state.dinosaurs[0].training).toMatchObject({
    status: 'training',
    remainingSeconds: 1800,
    gold: 300,
  });
  dino.hunger = 61;
  const repeat = await service.train('owner', dino.id);
  expect(repeat.dinosaurs[0].training?.status).toBe('paused');
  expect(resources.spendGold).toHaveBeenCalledTimes(1);
});

it('reports walking time only for operating venues guided by policy 38', async () => {
  const { service, park } = fixture();
  park.leaderId = 'mateo';
  await service.construct('owner', input);
  const venue = park.rideVenues[0];
  Object.assign(park.buildings.find((b) => b.id === venue.buildingId)!, {
    status: 'ACTIVE',
    completesAt: null,
  });
  const policy = { active: [38], paused: false, manual: [] as string[] };
  Object.assign(park, { growthJournal: { policy } });
  const route = async () => (await service.get('owner')).venues[0].walkingRoute;
  expect(await route()).toMatchObject({ shortest: expect.any(Number), visit: 120, total: 1 });
  policy.manual.push(venue.buildingId);
  expect(await route()).toBeUndefined();
  policy.manual = [];
  policy.paused = true;
  expect(await route()).toBeUndefined();
});
