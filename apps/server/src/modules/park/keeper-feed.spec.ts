import { FEED_FACTORY_TYPE_ID } from '@dino-park/game-data';
import type { PassiveProduction } from '@prisma/client';
import { AT, building, dinosaur } from './park-admission.fixtures';
import { setup } from './park-operations.fixtures';

const hour = 3_600_000;
const round = 6 * hour;

function prepare(completes: number, allowance: number) {
  const s = setup();
  s.park.isOpen = false;
  s.park.level = 10;
  s.park.dinosaurs = ['a', 'b', 'c'].map((id) => ({ ...dinosaur(id), hunger: 20 }));
  const habitat = s.park.buildings[0];
  habitat.habitatEnrichment = {
    revision: 1,
    props: [],
    owned: [],
    keeper: { startedAt: AT, usesSharedFeed: true, allowance },
  };
  s.park.buildings.push({
    ...building('mill', FEED_FACTORY_TYPE_ID, 14, 3),
    status: 'CONSTRUCTING',
    completesAt: new Date(AT + completes),
  });
  let checkpoint: PassiveProduction | null = null;
  Object.assign(s.tx, {
    productionJob: { findUnique: async () => null },
    passiveProduction: {
      findUnique: async () => checkpoint,
      upsert: async ({
        create,
        update,
      }: {
        create: PassiveProduction;
        update: Partial<PassiveProduction>;
      }) => {
        checkpoint = checkpoint ? { ...checkpoint, ...update } : { ...create };
        return checkpoint;
      },
    },
  });
  Object.assign(s.tx.resourceInventory, {
    upsert: async ({ create }: { create: { amount: number } }) => {
      expect(s.constructionStock.get('feed') ?? 0).toBe(0);
      s.constructionStock.set('feed', create.amount);
      return create;
    },
  });
  return { ...s, report: () => habitat.habitatEnrichment, checkpoint: () => checkpoint };
}

it('only draws feed ready at the round, including a factory finished during absence, before using the allowed cash', async () => {
  const offline = prepare(4.5 * hour, 100);
  const online = prepare(4.5 * hour, 100);
  for (const s of [online, offline]) {
    s.constructionStock.set('feed', 1);
    s.currency.gold = 2000;
  }
  await online.settle((5 * hour) / 1000);
  await online.settle(round / 1000);
  await online.settle((11 * hour) / 1000);
  await offline.settle((11 * hour) / 1000);
  await offline.settle((11 * hour) / 1000);
  for (const s of [online, offline]) {
    expect(s.report()).toMatchObject({
      keeper: {
        report: {
          feedSpent: 2,
          factoryFeedSpent: 1,
          goldSpent: 100,
          fed: 3,
          unfed: 0,
          completedAt: new Date(AT + round).toISOString(),
        },
      },
    });
    expect(s.checkpoint()).toMatchObject({
      checkpointAt: new Date(AT + round),
      remaining: 0,
      progress: 0.5,
    });
    expect(s.tx.dinosaur.update).toHaveBeenCalledTimes(3);
    expect(s.constructionStock.get('feed')).toBe(0);
    expect(s.tx.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ reason: '사육사 사료비', amount: -100 }),
    });
    expect(s.currency.gold).toBe(online.currency.gold);
  }
});

it('never spends reserved gold or borrows a meal that completes a millisecond after the round', async () => {
  const s = prepare(5 * hour + 1, 0);
  await s.settle((11 * hour) / 1000);
  expect(s.report()).toMatchObject({
    keeper: { report: { feedSpent: 0, goldSpent: 0, fed: 0, unfed: 3 } },
  });
  expect(s.checkpoint()).toMatchObject({ checkpointAt: new Date(AT + 5 * hour + 1) });
  expect(s.tx.transaction.create).not.toHaveBeenCalledWith({
    data: expect.objectContaining({ reason: '사육사 사료비' }),
  });
});
