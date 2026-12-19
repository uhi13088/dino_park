import { ResourcesService } from '../resources/resources.service';
import { PrismaService } from '../../prisma/prisma.service';
import { dinosaur } from './park-admission.fixtures';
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
  const dinosaurs: ReturnType<typeof dinosaur>[] = [];
  const tx = {
    park: {
      findUniqueOrThrow: jest.fn(async () => ({
        id: 'park',
        level: 10,
        buildings: [habitat],
        dinosaurs,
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
  return { service, resources, tx, habitat, settledAt, dinosaurs };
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

it('shows the deferred keeper round and clears it once this shift has fed the animals', async () => {
  const { service, habitat, settledAt } = fixture(20);
  const startedAt = settledAt.getTime() - 6 * 3600000;
  const keeper = { startedAt, deferred: true };
  const state = { revision: 1, props: [], owned: [], keeper };
  habitat.habitatEnrichment = state;
  expect((await service.get('user', 'meadow')).keeper).toMatchObject({
    gold: 30,
    nextRoundAt: new Date(startedAt + 9 * 3600000).toISOString(),
  });
  habitat.habitatEnrichment = { ...state, keeper: { ...keeper, report: { fed: 1 } } };
  expect((await service.get('user', 'meadow')).keeper.nextRoundAt).toBeNull();
});

function staffedMeadow() {
  const s = fixture(20);
  for (let i = 0; i < 6; i++) {
    s.dinosaurs.push({
      ...dinosaur(String(i)),
      positionX: 4 + (i % 3),
      positionY: 4 + Math.floor(i / 3),
      createdAt: new Date(0),
      lastFedAt: new Date(0),
    });
  }
  const change = (revision: number, count: number) =>
    s.service.assignKeeper('user', 'meadow', revision, undefined, count);
  return { ...s, change };
}

it('gives advice without hiring, then hires or reduces one keeper without changing the patrol', async () => {
  const { service, resources, tx, change, dinosaurs, settledAt, habitat } = staffedMeadow();
  const quote = await service.get('user', 'meadow');
  expect(quote.keeper.staffing).toMatchObject({ count: 0, recommended: 2 });
  expect(tx.building.update).not.toHaveBeenCalled();
  const first = await change(0, 1);
  expect(first.keeper.staffing).toMatchObject({ count: 1, recommended: 2 });
  const hiredAt = settledAt.getTime();
  settledAt.setTime(hiredAt + 3600_000);
  const second = await change(1, 2);
  expect(second.keeper.staffing).toMatchObject({ count: 2, recommended: 2, addEffect: null });
  expect(second.keeper.nextRoundAt).toBe(first.keeper.nextRoundAt);
  expect(habitat.habitatEnrichment).toMatchObject({ keeper: { startedAt: hiredAt, hiredAt } });
  dinosaurs.splice(0);
  const empty = await service.get('user', 'meadow');
  expect(empty.keeper.staffing).toMatchObject({ count: 2, recommended: 0 });
  const minus = await change(2, 1);
  expect(minus.keeper.nextRoundAt).toBe(first.keeper.nextRoundAt);
  const none = await change(3, 0);
  expect(none.keeper).toMatchObject({
    employed: false,
    nextRoundAt: null,
    staffing: { count: 0, recommended: 0 },
  });
  await expect(change(4, 1)).rejects.toThrow('공룡을 배치');
  expect(resources.spendGold).not.toHaveBeenCalled();
  expect(tx.building.update).toHaveBeenCalledTimes(4);
});

it('rejects bulk changes, mixed payloads, excess hires, stale and invalid headcounts', async () => {
  const { service, tx, change } = staffedMeadow();
  await expect(change(0, 2)).rejects.toThrow('한 명씩');
  for (const n of [-1, 0.5, NaN]) await expect(change(0, n)).rejects.toThrow('사육사 인원');
  await expect(service.assignKeeper('user', 'meadow', 0, true, 1)).rejects.toThrow('사육사 인원');
  await change(0, 1);
  await expect(change(0, 1)).rejects.toThrow('초원 상태');
  await change(1, 2);
  await expect(change(2, 3)).rejects.toThrow('모든 공룡');
  await expect(change(2, 0)).rejects.toThrow('한 명씩');
  await expect(service.assignKeeper('user', 'meadow', 2, false)).rejects.toThrow('한 명씩');
  expect(tx.building.update).toHaveBeenCalledTimes(2);
});

it('preserves completed meals on a count change and limits prepaid transfers to one', async () => {
  const { change, habitat, settledAt } = staffedMeadow();
  const startedAt = settledAt.getTime() - 7 * 3600_000;
  const report = { fed: 6, completedAt: new Date(startedAt + 6 * 3600_000).toISOString() };
  habitat.habitatEnrichment = { revision: 0, props: [], owned: [], keeper: { startedAt, report } };
  const hire = await change(0, 1);
  expect(hire.keeper.staffing).toMatchObject({ count: 1, recommended: 1, addEffect: null });
  await expect(change(1, 2)).rejects.toThrow('선결제');
  expect((await change(1, 0)).keeper.activeUntil).toBe(hire.keeper.activeUntil);
  habitat.habitatEnrichment = {
    revision: 3,
    props: [],
    owned: [],
    keeper: { startedAt, report, employed: true },
  };
  const resized = await change(3, 2);
  expect(resized.keeper.report).toEqual(report);
  expect(resized.keeper.nextRoundAt).toEqual(new Date(startedAt + 18 * 3600_000).toISOString());
});
