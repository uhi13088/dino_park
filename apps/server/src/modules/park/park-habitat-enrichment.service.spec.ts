import { ResourcesService } from '../resources/resources.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ParkHabitatEnrichmentService } from './park-habitat-enrichment.service';
import { ParkOperationsService } from './park-operations.service';

function fixture(wood: number) {
  const settledAt = new Date();
  const habitat = {
    id: 'meadow',
    typeId: 'habitat-grassland',
    createdAt: new Date(0),
    status: 'ACTIVE',
    positionX: 4,
    positionY: 4,
    level: 1,
    habitatEnrichment: null as unknown,
  };
  const tx = {
    park: {
      findUniqueOrThrow: jest.fn(async () => ({
        id: 'park',
        level: 10,
        buildings: [habitat],
        dinosaurs: [],
        technologyResearch: [],
      })),
    },
    currency: { findUniqueOrThrow: jest.fn(async () => ({ gold: 1000 })) },
    building: {
      update: jest.fn(async ({ data }: { data: { habitatEnrichment: unknown } }) => {
        habitat.habitatEnrichment = data.habitatEnrichment;
      }),
    },
    resourceInventory: {
      findMany: jest.fn(async () => [{ material: 'wood', amount: wood }]),
    },
  };
  const prisma = { $transaction: async (run: (input: typeof tx) => unknown) => run(tx) };
  const operations = { settleInTransaction: jest.fn(async () => ({ settledAt })) };
  const resources = { consumeMaterials: jest.fn(), spendGold: jest.fn() };
  const service = new ParkHabitatEnrichmentService(
    prisma as unknown as PrismaService,
    operations as unknown as ParkOperationsService,
    resources as unknown as ResourcesService,
  );
  return { service, resources, tx };
}

const tree = {
  revision: 0,
  props: [{ kind: 'tree' as const, x: 4, y: 4 }],
  quotedGold: 600,
  quotedMaterials: { wood: 15, stone: 0 },
};

it('debits only the material used and charges once when a purchased tree is moved', async () => {
  const { service, resources, tx } = fixture(20);
  const purchased = await service.save('user', 'meadow', tree);
  expect(purchased.revision).toBe(1);
  expect(resources.consumeMaterials).toHaveBeenCalledWith(tx, 'park', { wood: 15 });
  expect(resources.spendGold).toHaveBeenCalledWith(tx, 'user', 600, '초원 환경 조성');
  await service.save('user', 'meadow', {
    revision: 1,
    props: [{ kind: 'tree', x: 5, y: 4 }],
    quotedGold: 0,
    quotedMaterials: { wood: 0, stone: 0 },
  });
  expect(resources.consumeMaterials).toHaveBeenCalledTimes(1);
  expect(resources.spendGold).toHaveBeenCalledTimes(1);
});

it('rejects an outdated quote and shows a wood shortage before charging', async () => {
  const ready = fixture(20);
  await expect(
    ready.service.save('user', 'meadow', { ...tree, quotedMaterials: undefined }),
  ).rejects.toThrow('꾸미기 비용이 바뀌었어요.');
  expect(ready.resources.spendGold).not.toHaveBeenCalled();
  const short = fixture(12);
  const quote = await short.service.get('user', 'meadow', tree);
  expect(quote.issues).toContain('목재 3개가 부족해요.');
  await expect(short.service.save('user', 'meadow', tree)).rejects.toThrow('목재 3개가 부족해요.');
  expect(short.resources.consumeMaterials).not.toHaveBeenCalled();
  expect(short.resources.spendGold).not.toHaveBeenCalled();
});
