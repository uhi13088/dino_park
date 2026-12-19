import { Test, TestingModule } from '@nestjs/testing';
import { ResourcesService } from '../resources/resources.service';
import { DinosaurService } from './dinosaur.service';
import { ParkOperationsService } from '../park/park-operations.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { emptySafariLayout, Rarity, STEGO_BASE_COMPETITIVE_STATS } from '@dino-park/shared';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  SECURITY_CENTER_TYPE_ID,
  getDinosaurById,
  getExperimentalHybridDesign,
  habitatTypesForSpecies,
} from '@dino-park/game-data';
import type { Dinosaur } from '@prisma/client';
import { AT, building, dinosaur, world } from '../park/park-admission.fixtures';

describe('DinosaurService', () => {
  let service: DinosaurService;
  const settle = jest.fn();

  const mockPrismaService = {
    park: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
    building: { findMany: jest.fn() },
    resourceInventory: { updateMany: jest.fn() },
    transaction: { create: jest.fn() },
    storyFlag: { createMany: jest.fn(), findUnique: jest.fn(), upsert: jest.fn() },
    userGreatFigure: { findUnique: jest.fn(), update: jest.fn() },
    dinosaurCollection: { upsert: jest.fn() },
    greatFigureActivity: { createMany: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    firstSynthesisJob: { findFirst: jest.fn() },
    repeatSynthesisJob: { findFirst: jest.fn() },
    experimentalHybridJob: { findFirst: jest.fn() },
    dinosaur: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    currency: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const mockPark = {
    id: 'park-1',
    userId: 'user-1',
    name: 'Test Park',
    level: 5,
    gridSizeX: 30,
    gridSizeY: 30,
  };

  const mockDinosaur = {
    id: 'dino-1',
    parkId: 'park-1',
    speciesId: 'trex',
    nickname: 'Rex',
    level: 3,
    exp: 100,
    happiness: 80,
    hunger: 20,
    intimacy: 50,
    positionX: 10,
    positionY: 10,
    isInPark: true,
    lastFedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockCurrency = {
    id: 'currency-1',
    userId: 'user-1',
    gold: 10000,
    diamond: 100,
    dna: 50,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DinosaurService,
        { provide: ResourcesService, useValue: {} },
        { provide: ParkOperationsService, useValue: { settleInTransaction: settle } },
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<DinosaurService>(DinosaurService);

    // Reset all mocks
    jest.resetAllMocks();
    settle.mockImplementation(async () => ({ settledAt: new Date() }));
    mockPrismaService.$transaction.mockImplementation(async (operation: unknown) => {
      if (typeof operation === 'function') return operation(mockPrismaService);
      return Promise.all(operation as Promise<unknown>[]);
    });
    mockPrismaService.park.findUnique.mockResolvedValue(mockPark);
    mockPrismaService.park.update.mockResolvedValue(mockPark);
    mockPrismaService.building.findMany.mockResolvedValue([]);
    mockPrismaService.dinosaur.findMany.mockResolvedValue([]);
    mockPrismaService.greatFigureActivity.findMany.mockResolvedValue([]);
    mockPrismaService.dinosaur.updateMany.mockResolvedValue({ count: 1 });
    mockPrismaService.resourceInventory.updateMany.mockResolvedValue({ count: 0 });
    mockPrismaService.currency.updateMany.mockResolvedValue({ count: 1 });
    mockPrismaService.currency.findUniqueOrThrow.mockResolvedValue(mockCurrency);
    mockPrismaService.dinosaur.update.mockImplementation(({ data }) => ({
      ...mockDinosaur,
      ...data,
    }));
  });

  describe('getByUserId', () => {
    it('should return dinosaurs for a valid user', async () => {
      mockPrismaService.park.findUnique.mockResolvedValue(mockPark);
      mockPrismaService.dinosaur.findMany.mockResolvedValue([mockDinosaur]);

      const result = await service.getByUserId('user-1');

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('dino-1');
      expect(mockPrismaService.park.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1' } }),
      );
    });

    it('should throw NotFoundException when park not found', async () => {
      mockPrismaService.park.findUnique.mockResolvedValue(null);

      await expect(service.getByUserId('invalid-user')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getById', () => {
    it('should return dinosaur by id', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: { userId: 'user-1' },
      });

      const result = await service.getById('dino-1');

      expect(result.id).toBe('dino-1');
      expect(result.speciesId).toBe('trex');
    });

    it('should throw NotFoundException when dinosaur not found', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue(null);

      await expect(service.getById('invalid-id')).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException when user does not own dinosaur', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: { userId: 'other-user' },
      });

      await expect(service.getById('dino-1', 'user-1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('create', () => {
    it('should create a new dinosaur', async () => {
      mockPrismaService.park.findUnique.mockResolvedValue(mockPark);
      mockPrismaService.dinosaur.create.mockResolvedValue({
        ...mockDinosaur,
        id: 'new-dino',
      });

      const result = await service.create('user-1', 'trex', 5, 5, 'Baby Rex');

      expect(result.id).toBe('new-dino');
      expect(mockPrismaService.dinosaurCollection.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { parkId_speciesId: { parkId: 'park-1', speciesId: 'trex' } },
          update: {},
        }),
      );
      expect(mockPrismaService.dinosaur.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          parkId: 'park-1',
          speciesId: 'trex',
          nickname: 'Baby Rex',
          positionX: 5,
          positionY: 5,
        }),
      });
    });

    it('should throw NotFoundException when park not found', async () => {
      mockPrismaService.park.findUnique.mockResolvedValue(null);

      await expect(service.create('invalid-user', 'trex', 5, 5)).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException for invalid position', async () => {
      mockPrismaService.park.findUnique.mockResolvedValue(mockPark);

      await expect(service.create('user-1', 'trex', -1, 5)).rejects.toThrow(BadRequestException);
      await expect(service.create('user-1', 'trex', 100, 5)).rejects.toThrow(BadRequestException);
    });

    it('does not create a dinosaur on a reserved safari lane', async () => {
      mockPrismaService.park.findUnique.mockResolvedValue({
        ...mockPark,
        safariLayout: { path: [{ x: 5, y: 5 }] },
      });

      await expect(service.create('user-1', 'trex', 5, 5)).rejects.toThrow('사파리 울타리');
      expect(mockPrismaService.dinosaur.create).not.toHaveBeenCalled();
      expect(mockPrismaService.dinosaurCollection.upsert).not.toHaveBeenCalled();
    });
  });

  describe('updateNickname', () => {
    it('should update dinosaur nickname', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: { userId: 'user-1' },
      });
      mockPrismaService.dinosaur.update.mockResolvedValue({
        ...mockDinosaur,
        nickname: 'New Name',
      });

      const result = await service.updateNickname('dino-1', 'user-1', 'New Name');

      expect(result.nickname).toBe('New Name');
    });

    it('should throw BadRequestException for invalid nickname length', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: { userId: 'user-1' },
      });

      await expect(
        service.updateNickname('dino-1', 'user-1', 'This is a very long nickname'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('move', () => {
    it('should move dinosaur to new position', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: mockPark,
      });
      mockPrismaService.dinosaur.update.mockResolvedValue({
        ...mockDinosaur,
        positionX: 15,
        positionY: 15,
      });

      const result = await service.move('dino-1', 'user-1', 15, 15);

      expect(result.positionX).toBe(15);
      expect(result.positionY).toBe(15);
    });

    it('should throw BadRequestException for out of bounds position', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: mockPark,
      });

      await expect(service.move('dino-1', 'user-1', 50, 50)).rejects.toThrow(BadRequestException);
    });
  });

  describe('feed', () => {
    it('keeps three neglected dinosaurs from paying more hospital XP than preventive care', async () => {
      const doctor = { figureId: 'gf-038', level: 1, exp: 0, assignedBuildingId: 'hospital' };
      const now = new Date('2026-12-15T10:00:00Z');
      settle.mockImplementation(async () => ({ settledAt: now }));
      let saved: unknown;
      mockPrismaService.storyFlag.findUnique.mockImplementation(async () =>
        saved ? { value: structuredClone(saved) } : null,
      );
      mockPrismaService.storyFlag.upsert.mockImplementation(async ({ update }) => {
        saved = structuredClone(update.value);
      });
      mockPrismaService.greatFigureActivity.count.mockImplementation(async () =>
        Number(doctor.exp > 0),
      );
      mockPrismaService.userGreatFigure.findUnique.mockImplementation(async () => doctor);
      mockPrismaService.userGreatFigure.update.mockImplementation(async ({ data }) =>
        Object.assign(doctor, data),
      );
      for (const id of ['A', 'B', 'C']) {
        mockPrismaService.dinosaur.findUniqueOrThrow.mockResolvedValue({
          ...mockDinosaur,
          id,
          happiness: 95,
          hunger: 0,
          lastFedAt: new Date(+now - 23 * 3600000),
          park: {
            userId: 'user-1',
            buildings: [{ id: 'hospital', typeId: 'operation-vet-hospital', status: 'ACTIVE' }],
            user: { greatFigures: [doctor] },
          },
        });
        mockPrismaService.resourceInventory.updateMany.mockResolvedValueOnce({ count: 1 });
        await service.feed(id, 'user-1');
        const last = mockPrismaService.dinosaur.update.mock.calls.at(-1)?.[0].data;
        expect(last.hunger).toBe(0);
        expect(last.happiness).toBeGreaterThan(69);
        now.setTime(+now + 3600000);
      }
      expect(doctor.exp).toBe(120);
      expect(mockPrismaService.dinosaur.update).toHaveBeenCalledTimes(3);
    });

    it('consumes a shared ration before gold or recovery funding', async () => {
      mockPrismaService.dinosaur.findUniqueOrThrow.mockResolvedValue({
        ...mockDinosaur,
        hunger: 50,
        park: { userId: 'user-1', buildings: [] },
      });
      mockPrismaService.resourceInventory.updateMany.mockResolvedValueOnce({ count: 1 });
      const result = await service.feed('dino-1', 'user-1');
      expect(result).toMatchObject({ feedSpent: 1, goldSpent: 0, hunger: 0 });
      expect(mockPrismaService.resourceInventory.updateMany).toHaveBeenCalledWith({
        where: { parkId: 'park-1', material: 'feed', quality: 0, amount: { gte: 1 } },
        data: { amount: { decrement: 1 } },
      });
      expect(mockPrismaService.currency.updateMany).not.toHaveBeenCalled();
    });

    it('never substitutes gold when a keeper used the last displayed ration first', async () => {
      mockPrismaService.dinosaur.findUniqueOrThrow.mockResolvedValue({
        ...mockDinosaur,
        hunger: 50,
        park: { userId: 'user-1', buildings: [] },
      });
      mockPrismaService.resourceInventory.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(service.feed('dino-1', 'user-1', true)).rejects.toThrow(
        '사료 재고가 바뀌었어요.',
      );
      expect(mockPrismaService.currency.updateMany).not.toHaveBeenCalled();
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    });

    it('should feed dinosaur and update stats', async () => {
      const hungryDinosaur = {
        ...mockDinosaur,
        speciesId: 'parasaurolophus',
        happiness: 60,
        hunger: 50,
        park: { userId: 'user-1', buildings: [] },
      };

      mockPrismaService.dinosaur.findUniqueOrThrow.mockResolvedValue(hungryDinosaur);
      mockPrismaService.currency.findUnique.mockResolvedValue(mockCurrency);

      const result = await service.feed('dino-1', 'user-1');

      expect(result.goldSpent).toBe(100);
      expect(mockPrismaService.transaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: 'SPEND', amount: -100 }),
      });
      expect(result.hunger).toBe(0);
      expect(mockPrismaService.currency.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', gold: { gte: 100 } },
        data: { gold: { decrement: 100 } },
      });
      expect(mockPrismaService.transaction.create).toHaveBeenCalled();
      expect(mockPrismaService.greatFigureActivity.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          { userId: 'user-1', key: 'career-fed-species', subjectId: 'parasaurolophus' },
        ]),
        skipDuplicates: true,
      });
      expect(mockPrismaService.$transaction).toHaveBeenCalled();
    });

    it('should throw BadRequestException when not enough gold', async () => {
      mockPrismaService.dinosaur.findUniqueOrThrow.mockResolvedValue({
        ...mockDinosaur,
        hunger: 50,
        park: { userId: 'user-1' },
      });
      mockPrismaService.currency.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.feed('dino-1', 'user-1')).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when dinosaur is not hungry', async () => {
      mockPrismaService.dinosaur.findUniqueOrThrow.mockResolvedValue({
        ...mockDinosaur,
        hunger: 0,
        park: { userId: 'user-1' },
      });
      mockPrismaService.currency.findUnique.mockResolvedValue(mockCurrency);

      await expect(service.feed('dino-1', 'user-1')).rejects.toThrow(BadRequestException);
      expect(mockPrismaService.currency.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('removeFromPark', () => {
    it('should remove dinosaur from park', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: { userId: 'user-1' },
      });
      mockPrismaService.dinosaur.update.mockResolvedValue({
        ...mockDinosaur,
        isInPark: false,
      });

      const result = await service.removeFromPark('dino-1', 'user-1');

      expect(result.isInPark).toBe(false);
    });

    it('directs the player to Safari management for an assigned dinosaur', async () => {
      const layout = emptySafariLayout();
      layout.zones.carnivore.dinosaurIds = [mockDinosaur.id];
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        isInPark: false,
        park: { userId: 'user-1', safariLayout: { layout } },
      });

      await expect(service.removeFromPark('dino-1', 'user-1')).rejects.toThrow('사파리 관리');
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    });
  });

  describe('placeInPark', () => {
    it('should place dinosaur in park', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        isInPark: false,
        park: mockPark,
      });
      mockPrismaService.dinosaur.update.mockResolvedValue({
        ...mockDinosaur,
        isInPark: true,
        positionX: 20,
        positionY: 20,
      });

      const result = await service.placeInPark('dino-1', 'user-1', 20, 20);

      expect(result.isInPark).toBe(true);
      expect(result.positionX).toBe(20);
      expect(result.positionY).toBe(20);
    });
  });

  describe('placement validation', () => {
    beforeEach(() => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue(mockDinosaur);
    });
    it.each([
      [-1, 3],
      [1.5, 3],
      [3, 30],
    ])('rejects invalid tile (%s, %s)', async (x, y) => {
      await expect(service.placeInPark('dino-1', 'user-1', x, y)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    });
    it('rejects another dinosaur on the tile', async () => {
      mockPrismaService.dinosaur.findMany.mockResolvedValue([
        { ...mockDinosaur, id: 'other-dinosaur' },
      ]);
      await expect(service.placeInPark('dino-1', 'user-1', 10, 10)).rejects.toThrow('다른 공룡');
    });
    it('blocks the full building footprint, not just its origin', async () => {
      mockPrismaService.building.findMany.mockResolvedValue([
        { typeId: 'operation-entrance-gate', positionX: 10, positionY: 10 },
      ]);
      await expect(service.placeInPark('dino-1', 'user-1', 13, 13)).rejects.toThrow('건물이 있는');
    });
    it('allows placement inside a compatible habitat', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        speciesId: 'parasaurolophus',
      });
      mockPrismaService.building.findMany.mockResolvedValue([
        building('grass', 'habitat-grassland', 10, 10),
      ]);
      await expect(service.placeInPark('dino-1', 'user-1', 11, 11)).resolves.toMatchObject({
        positionX: 11,
        positionY: 11,
        isInPark: true,
      });
    });
    it.each(['placeInPark', 'move'] as const)(
      'blocks a T. rex in the grassland via %s',
      async (method) => {
        mockPrismaService.dinosaur.findUnique.mockResolvedValue({
          ...mockDinosaur,
          speciesId: 'tyrannosaurus-rex',
        });
        mockPrismaService.building.findMany.mockResolvedValue([
          { typeId: 'habitat-grassland', positionX: 10, positionY: 10 },
        ]);
        await expect(service[method]('dino-1', 'user-1', 12, 12)).rejects.toThrow(
          '이 공룡과 맞는 서식지를 선택해주세요.',
        );
        expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
      },
    );
    it('blocks direct creation of a T. rex inside the grassland', async () => {
      mockPrismaService.building.findMany.mockResolvedValue([
        { typeId: 'habitat-grassland', positionX: 10, positionY: 10 },
      ]);
      await expect(service.create('user-1', 'tyrannosaurus-rex', 12, 12)).rejects.toThrow(
        '이 공룡과 맞는 서식지를 선택해주세요.',
      );
      expect(mockPrismaService.dinosaur.create).not.toHaveBeenCalled();
    });
    it('rejects another owner before updating a dinosaur', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        parkId: 'other-park',
      });
      await expect(service.placeInPark('dino-1', 'user-1', 10, 10)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    });
  });

  describe('cohabitation preview and placement', () => {
    const openPark = () => ({ ...world(), id: 'park' });

    function stage(park: ReturnType<typeof openPark>, candidate: Dinosaur) {
      mockPrismaService.park.findUniqueOrThrow.mockResolvedValue(park);
      mockPrismaService.park.findUnique.mockResolvedValue(park);
      mockPrismaService.building.findMany.mockResolvedValue(park.buildings);
      mockPrismaService.dinosaur.findUnique.mockResolvedValue(candidate);
      mockPrismaService.dinosaur.findMany.mockImplementation(async () =>
        park.dinosaurs.filter(({ isInPark }) => isInPark),
      );
      mockPrismaService.dinosaur.update.mockImplementation(({ data }) => ({
        ...candidate,
        ...data,
      }));
    }

    beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
    afterEach(() => jest.useRealTimers());

    it('credits the relieved hybrid exhibit when placing a Triceratops draws actual guests into the grassland', async () => {
      const park = {
        ...openPark(),
        level: 10,
        visitorDepartures: Array<number>(43).fill(AT + 60000),
      };
      park.buildings[1].level = 2;
      park.buildings.push(
        building('deck', 'visitor-viewing-platform', 13, 8),
        building('hybrid', 'habitat-hybrid-zone', 13, 5),
      );
      Object.assign(park.dinosaurs[0], {
        happiness: 100,
        competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 3 },
      });
      park.dinosaurs.push({
        ...dinosaur('stego', 'stegoceratops'),
        positionX: 13,
        positionY: 5,
        happiness: 100,
        competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 30 },
      });
      const trike = {
        ...dinosaur('trike', 'triceratops'),
        isInPark: false,
        competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 15 },
      };
      stage(park, trike);
      await service.placeInPark('trike', 'owner', 8, 8);
      expect(mockPrismaService.storyFlag.createMany).toHaveBeenCalledWith({
        data: [{ userId: 'owner', flagId: 'park-growth-viewing-improved:hybrid', value: true }],
        skipDuplicates: true,
      });
    });

    it.each(['edmontosaurus', 'hypsilophodon'])(
      'checks herd needs before placing %s',
      async (speciesId) => {
        const park = openPark();
        const animal = { ...dinosaur('herd', speciesId), isInPark: false };
        park.dinosaurs = [animal];
        stage(park, animal);

        const estimate = await service.getExhibitPlacementPreview('owner', 'herd', { x: 8, y: 8 });
        expect(estimate.welfare).toMatchObject({
          status: 'warning',
          issues: [{ code: 'missing-companions', amount: 1, speciesId }],
          occupants: [{ speciesId, targetStress: 15 }],
        });
        expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
        await expect(service.placeInPark('herd', 'owner', 8, 8)).resolves.toMatchObject({
          isInPark: true,
        });
      },
    );

    it('passes size and sensitivity from free survey parents into a new hybrid', () => {
      const predator = getDinosaurById('mapusaurus')!;
      const grazer = getDinosaurById('hypsilophodon')!;
      const design = getExperimentalHybridDesign(predator, grazer, 'balanced', Rarity.EPIC, false);
      expect(design?.species.welfare).toEqual({
        group: 'hybrid-carnivore',
        policy: 'solitary',
        sensitivity: 'sensitive',
        size: 'giant',
        companions: 0,
      });
      for (const [id, facility] of [
        ['helicoprion', MARINE_AQUARIUM_TYPE_ID],
        ['pterodactylus', AVIARY_ID],
      ]) {
        const mixed = getExperimentalHybridDesign(
          getDinosaurById(id)!,
          grazer,
          'balanced',
          Rarity.EPIC,
          false,
        );
        expect(habitatTypesForSpecies(mixed?.species).sort()).toEqual(
          ['habitat-carnivore', facility].sort(),
        );
      }
    });

    it('keeps individual affinity when transferring from the dome to an aquarium', async () => {
      const park = openPark();
      const design = getExperimentalHybridDesign(
        getDinosaurById('pteranodon')!,
        getDinosaurById('ichthyosaurus')!,
        'balanced',
        Rarity.EPIC,
        false,
      )!;
      const species = { ...design.species, id: 'hybrid-water-air' };
      const identity = {
        species,
        parentSpeciesIds: design.parentSpeciesIds,
        focus: design.focus,
        artwork: null,
        affinity: { flight: 80, water: 20 },
      };
      const candidate = {
        ...dinosaur('individual', species.id),
        isInPark: false,
        hybridSpecies: JSON.parse(JSON.stringify(identity)),
      };
      park.dinosaurs.push(candidate);
      park.buildings.push(
        building('dome', AVIARY_ID, 2, 7),
        building('tank', MARINE_AQUARIUM_TYPE_ID, 12, 7),
        building('security', SECURITY_CENTER_TYPE_ID, 2, 2),
      );
      park.technologyResearch = [
        { technologyId: 'care-aerial', level: 1, completesAt: new Date(AT) },
      ];
      stage(park, candidate);
      const preview = await service.getExhibitPlacementPreview('owner', candidate.id, {
        x: 2,
        y: 7,
      });
      expect(preview.welfare?.occupants[0].dinosaurId).toBe(candidate.id);
      await expect(service.placeInPark(candidate.id, 'owner', 2, 7)).resolves.toMatchObject({
        isInPark: true,
        hybrid: identity,
      });
      Object.assign(candidate, { isInPark: true, positionX: 2, positionY: 7 });
      await expect(service.move(candidate.id, 'owner', 12, 7)).rejects.toThrow('해양 생물 사육');
      park.technologyResearch.push({
        technologyId: 'care-marine',
        level: 1,
        completesAt: new Date(AT),
      });
      const after = await service.getExhibitPlacementPreview('owner', candidate.id, {
        x: 12,
        y: 7,
      });
      expect(after.welfare?.occupants[0].targetStress).toBeGreaterThan(
        preview.welfare!.occupants[0].targetStress,
      );
      await expect(service.move(candidate.id, 'owner', 12, 7)).resolves.toMatchObject({
        isInPark: true,
        positionX: 12,
        positionY: 7,
        hybrid: identity,
      });
    });

    it('excludes the selected dinosaur when rearranging an occupied exhibit', async () => {
      const park = openPark();
      const igua = { ...dinosaur('igua', 'iguanodon'), positionX: 8 };
      park.dinosaurs.push(igua);
      stage(park, igua);

      const estimate = await service.getExhibitPlacementPreview('owner', 'igua', { x: 8, y: 8 });
      expect(estimate.welfare).toMatchObject({ status: 'allowed', issues: [] });
      await expect(service.move('igua', 'owner', 8, 8)).resolves.toMatchObject({ positionY: 8 });
    });

    it('rechecks minimum space when another dinosaur is added after a valid preview', async () => {
      const park = openPark();
      const trike = { ...dinosaur('trike', 'triceratops'), isInPark: false };
      park.dinosaurs.push(trike);
      stage(park, trike);

      const estimate = await service.getExhibitPlacementPreview('owner', 'trike', { x: 8, y: 8 });
      expect(estimate.welfare?.status).toBe('warning');
      park.dinosaurs.push({ ...dinosaur('igua', 'iguanodon'), positionX: 8 });
      const blocked = await service.getExhibitPlacementPreview('owner', 'trike', { x: 8, y: 8 });
      expect(blocked).toMatchObject({
        proposed: null,
        welfare: { status: 'blocked', issues: [{ code: 'minimum-space', amount: 2 }] },
      });
      await expect(service.placeInPark('trike', 'owner', 8, 8)).rejects.toThrow(
        blocked.explanation!,
      );
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    });

    it('assesses a newly synthesized lineage through its persisted identity', async () => {
      const park = openPark();
      park.buildings.push(building('hybrid', 'habitat-hybrid-zone', 13, 5));
      park.dinosaurs.push({ ...dinosaur('stego', 'stegoceratops'), positionX: 13, positionY: 5 });
      const design = getExperimentalHybridDesign(
        getDinosaurById('parasaurolophus')!,
        getDinosaurById('iguanodon')!,
        'balanced',
        Rarity.EPIC,
        false,
      )!;
      const species = { ...design.species, id: 'experimental-new-herbivore' };
      const candidate = {
        ...dinosaur('hybrid', species.id),
        isInPark: false,
        hybridSpecies: JSON.parse(
          JSON.stringify({
            species,
            parentSpeciesIds: design.parentSpeciesIds,
            focus: design.focus,
            artwork: null,
          }),
        ),
      };
      park.dinosaurs.push(candidate);
      stage(park, candidate);

      const estimate = await service.getExhibitPlacementPreview('owner', 'hybrid', { x: 14, y: 5 });
      expect(estimate.welfare).toMatchObject({
        status: 'warning',
        issues: [{ code: 'adequate-space', amount: 3 }],
        occupants: expect.arrayContaining([
          expect.objectContaining({
            speciesId: species.id,
            sensitivity: 'normal',
            missingCompanions: 0,
            targetStress: 15,
          }),
        ]),
      });
      await expect(service.placeInPark('hybrid', 'owner', 14, 5)).resolves.toMatchObject({
        speciesId: species.id,
        isInPark: true,
      });
    });
  });

  it('projects dinosaur appeal independently of unchanged visitor space', async () => {
    jest.useFakeTimers().setSystemTime(AT);
    try {
      const park = world();
      park.buildings.find(({ id }) => id === 'gate')!.level = 2;
      park.buildings.push(building('hybrid', 'habitat-hybrid-zone', 13, 5));
      park.dinosaurs.push(
        { ...dinosaur('hero', 'stegoceratops'), positionX: 13, positionY: 5 },
        { ...dinosaur('iggy', 'iguanodon'), isInPark: false },
        { ...dinosaur('trike', 'triceratops'), isInPark: false },
      );
      mockPrismaService.park.findUniqueOrThrow.mockResolvedValue(park);

      const trike = await service.getExhibitPlacementPreview('owner', 'trike', { x: 10, y: 9 });
      const iggy = await service.getExhibitPlacementPreview('owner', 'iggy', { x: 10, y: 9 });
      expect(trike.proposed!.demandPerMinute).toBeGreaterThan(iggy.proposed!.demandPerMinute);
      expect(trike.exhibit!.proposedVisitors).toBeGreaterThan(iggy.exhibit!.proposedVisitors);
      for (const choice of [trike, iggy]) {
        expect(choice.proposed).toMatchObject({ visitorsPerMinute: 22, occupancyCapacity: 44 });
        expect(choice.explanation).toContain('동시 수용 인원');
      }
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  describe('release', () => {
    it.each([
      ['firstSynthesisJob', 'triceratops'],
      ['repeatSynthesisJob', 'parasaurolophus'],
      ['repeatSynthesisJob', 'ankylosaurus'],
      ['experimentalHybridJob', 'iguanodon'],
    ] as const)(
      'protects only the selected %s parent of species %s until claim',
      async (job, speciesId) => {
        const parent = { ...mockDinosaur, speciesId, park: { userId: 'user-1' } };
        mockPrismaService.dinosaur.findUnique.mockImplementation(({ where }) => ({
          ...parent,
          id: where.id,
        }));
        let claimedAt: Date | null = null;
        mockPrismaService[job].findFirst.mockImplementation(({ where }) =>
          where.parkId === parent.parkId &&
          where.claimedAt === claimedAt &&
          where.parentIds.has === parent.id
            ? { parkId: parent.parkId }
            : null,
        );
        await expect(service.release(parent.id, 'user-1')).rejects.toThrow('합성 결과를 수령');
        expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
        expect(mockPrismaService.dinosaur.delete).not.toHaveBeenCalled();
        await expect(service.release('unselected', 'user-1')).resolves.toMatchObject({
          released: true,
        });
        expect(mockPrismaService.dinosaur.delete).toHaveBeenCalledWith({
          where: { id: 'unselected' },
        });
        claimedAt = new Date();
        await expect(service.release(parent.id, 'user-1')).resolves.toMatchObject({
          released: true,
        });
        expect(mockPrismaService.dinosaur.delete).toHaveBeenCalledWith({
          where: { id: parent.id },
        });
      },
    );

    it.each([
      ['repeatSynthesisJob', 'carnotaurus'],
      ['experimentalHybridJob', 'dimorphodon'],
      ['experimentalHybridJob', 'nothosaurus'],
    ] as const)('checks %s for %s before releasing a non-herbivore', async (job, speciesId) => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        speciesId,
        park: { userId: 'user-1' },
      });
      mockPrismaService[job].findFirst.mockResolvedValue({ parkId: mockPark.id });
      await expect(service.release(mockDinosaur.id, 'user-1')).rejects.toThrow('합성 결과를 수령');
      expect(mockPrismaService[job].findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { parkId: mockPark.id, claimedAt: null, parentIds: { has: mockDinosaur.id } },
        }),
      );
      expect(mockPrismaService.dinosaur.delete).not.toHaveBeenCalled();
    });

    it('still protects the first claimed stego until its first exhibition', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        speciesId: 'stegoceratops',
        park: { userId: 'user-1' },
      });
      mockPrismaService.firstSynthesisJob.findFirst.mockImplementation(({ where }) =>
        where.resultDinosaurId === mockDinosaur.id && where.exhibitedAt === null
          ? { parkId: mockPark.id }
          : null,
      );
      await expect(service.release(mockDinosaur.id, 'user-1')).rejects.toThrow('첫 전시를 마친 뒤');
      expect(mockPrismaService.dinosaur.delete).not.toHaveBeenCalled();
    });

    it('should release a dinosaur without changing the legacy DNA balance', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        park: { userId: 'user-1' },
      });

      const result = await service.release('dino-1', 'user-1');

      expect(result.released).toBe(true);
      expect(result.dnaReward).toBe(0);
      expect(mockPrismaService.currency.update).not.toHaveBeenCalled();
      expect(mockPrismaService.$transaction).toHaveBeenCalled();
      expect(mockPrismaService.dinosaurCollection.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: { parkId: 'park-1', speciesId: 'trex', firstCollectedAt: mockDinosaur.createdAt },
        }),
      );
    });

    it('keeps pre-existing care records by species when an animal is released', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        speciesId: 'parasaurolophus',
        park: { userId: 'user-1' },
      });
      mockPrismaService.greatFigureActivity.findMany.mockResolvedValue([
        { key: 'feed' },
        { key: 'stress-free-placement' },
      ]);

      await service.release('dino-1', 'user-1');

      expect(mockPrismaService.greatFigureActivity.createMany).toHaveBeenCalledWith({
        data: [
          { userId: 'user-1', key: 'career-fed-species', subjectId: 'parasaurolophus' },
          { userId: 'user-1', key: 'career-stress-free-species', subjectId: 'parasaurolophus' },
        ],
        skipDuplicates: true,
      });
    });
  });

  describe('calculateRevenue', () => {
    it('reports visitor attraction without direct gold generation', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue({
        ...mockDinosaur,
        speciesId: 'parasaurolophus',
      });

      const result = await service.calculateRevenue('dino-1');

      expect(result.hourlyRevenue).toBe(0);
      expect(result.popularity).toBe(3);
      expect(result.minuteRevenue).toBeDefined();
      expect(result.level).toBe(3);
    });

    it('should throw NotFoundException when dinosaur not found', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue(null);

      await expect(service.calculateRevenue('invalid-id')).rejects.toThrow(NotFoundException);
    });
  });

  describe('interact', () => {
    it('should interact with dinosaur and gain happiness/intimacy', async () => {
      const readyForInteraction = {
        ...mockDinosaur,
        lastFedAt: new Date(Date.now() - 10 * 60 * 1000), // 10 minutes ago
        park: { userId: 'user-1' },
      };

      mockPrismaService.dinosaur.findUnique.mockResolvedValue(readyForInteraction);
      mockPrismaService.$transaction.mockImplementation(async (callback) => {
        const tx = {
          greatFigureActivity: mockPrismaService.greatFigureActivity,
          dinosaur: {
            findUnique: mockPrismaService.dinosaur.findUnique,
            update: jest.fn().mockResolvedValue({
              ...readyForInteraction,
              happiness: 85,
              intimacy: 60,
              exp: 110,
            }),
          },
        };
        return callback(tx);
      });

      const result = await service.interact('dino-1', 'user-1');

      expect(result.happinessGain).toBeGreaterThan(0);
      expect(result.intimacyGain).toBeGreaterThan(0);
      expect(result.expGain).toBeGreaterThan(0);
    });

    it('should throw BadRequestException when on cooldown', async () => {
      const recentlyInteracted = {
        ...mockDinosaur,
        lastFedAt: new Date(), // Just now
        park: { userId: 'user-1' },
      };

      mockPrismaService.dinosaur.findUnique.mockResolvedValue(recentlyInteracted);

      await expect(service.interact('dino-1', 'user-1')).rejects.toThrow(BadRequestException);
    });

    it('should level up dinosaur when enough exp gained', async () => {
      const highExpDinosaur = {
        ...mockDinosaur,
        exp: 990, // Close to level up
        level: 1,
        lastFedAt: new Date(Date.now() - 10 * 60 * 1000),
        park: { userId: 'user-1' },
      };

      mockPrismaService.dinosaur.findUnique.mockResolvedValue(highExpDinosaur);

      let updateCallCount = 0;
      mockPrismaService.$transaction.mockImplementation(async (callback) => {
        const tx = {
          greatFigureActivity: mockPrismaService.greatFigureActivity,
          dinosaur: {
            findUnique: mockPrismaService.dinosaur.findUnique,
            update: jest.fn().mockImplementation(() => {
              updateCallCount++;
              if (updateCallCount === 1) {
                return Promise.resolve({
                  ...highExpDinosaur,
                  exp: 1000, // After adding expGain
                  happiness: 85,
                  intimacy: 60,
                });
              }
              // Second call is for level up
              return Promise.resolve({
                ...highExpDinosaur,
                level: 2,
                exp: 0,
              });
            }),
          },
        };
        return callback(tx);
      });

      const result = await service.interact('dino-1', 'user-1');

      expect(result.leveledUp).toBe(true);
      expect(result.newLevel).toBeGreaterThan(1);
    });
  });

  describe('checkLevelUp', () => {
    it('should level up dinosaur when enough exp', async () => {
      const highExpDinosaur = {
        ...mockDinosaur,
        exp: 2000, // High exp for level 3
        level: 3,
      };

      mockPrismaService.dinosaur.findUnique.mockResolvedValue(highExpDinosaur);
      mockPrismaService.dinosaur.update.mockResolvedValue({
        ...highExpDinosaur,
        level: 5,
        exp: 0,
      });

      const result = await service.checkLevelUp('dino-1');

      expect(result!.leveledUp).toBe(true);
      expect(result!.newLevel).toBeGreaterThan(3);
    });

    it('should not level up when insufficient exp', async () => {
      const lowExpDinosaur = {
        ...mockDinosaur,
        exp: 30, // Level 1 needs 50 exp (50 * 1^1.5 = 50)
        level: 1,
      };

      mockPrismaService.dinosaur.findUnique.mockResolvedValue(lowExpDinosaur);

      const result = await service.checkLevelUp('dino-1');

      expect(result!.leveledUp).toBe(false);
      expect(mockPrismaService.dinosaur.update).not.toHaveBeenCalled();
    });

    it('should return null when dinosaur not found', async () => {
      mockPrismaService.dinosaur.findUnique.mockResolvedValue(null);

      const result = await service.checkLevelUp('invalid-id');

      expect(result).toBeNull();
    });

    it('should handle multiple level ups', async () => {
      const veryHighExpDinosaur = {
        ...mockDinosaur,
        exp: 10000, // Enough for multiple levels
        level: 1,
      };

      mockPrismaService.dinosaur.findUnique.mockResolvedValue(veryHighExpDinosaur);
      mockPrismaService.dinosaur.update.mockResolvedValue({
        ...veryHighExpDinosaur,
        level: 5,
        exp: 500,
      });

      const result = await service.checkLevelUp('dino-1');

      expect(result!.leveledUp).toBe(true);
      expect(result!.newLevel).toBeGreaterThan(1);
    });
  });
});
