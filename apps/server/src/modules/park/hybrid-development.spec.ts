import { Rarity } from '@dino-park/shared';
import { ExperimentalHybridService } from '../experimental-hybrid/experimental-hybrid.service';
import { RepeatSynthesisService } from '../milestone-synthesis/repeat-synthesis.service';
import { levelActionId, levelEntryId, recordParkActions } from './late-guide-progress';
import { AT, building, dinosaur, world } from './park-admission.fixtures';

function setup() {
  const park = {
    ...world(),
    id: 'p',
    level: 20,
    user: { nickname: 'player' },
    buildings: [{ ...building('lab', 'research-dna-lab', 0, 0), level: 5 }],
    dinosaurs: [dinosaur('a', 'iguanodon'), dinosaur('b', 'triceratops')],
    firstSynthesis: { exhibitedAt: new Date(AT) },
    technologyResearch: [{ technologyId: 'gene-analysis', level: 2, completesAt: new Date(AT) }],
    resourceInventory: [],
    repeatSyntheses: [],
  };
  const rows = [{ goalId: levelEntryId(20), claimedAt: new Date(AT), xp: 0 }];
  const lineage = {
    id: 'lineage-1',
    focus: 'balanced',
    tier: Rarity.EPIC,
    artworkState: 'ready',
    species: { id: 'hybrid-1', nameKo: '테스트 균형형', rarity: Rarity.EPIC },
    parentSpeciesIds: ['iguanodon', 'triceratops'],
  };
  const job = {
    id: 'attempt',
    lineage,
    lineageId: lineage.id,
    recipeId: 'ankylodocus',
    success: true,
    refunds: [],
    debits: [],
    startedAt: new Date(AT - 100),
    readyAt: new Date(AT + 1),
    claimedAt: null as Date | null,
    resultDinosaurId: null as string | null,
  };
  const recipe = { source: 'discovered', learnedAt: new Date(AT - 200) };
  const prior = jest.fn(() => false);
  const jobs = {
    findFirst: jest.fn(async ({ where }) => {
      if (!where.resultDinosaurId) return job;
      return prior() || job.resultDinosaurId ? { id: 'received' } : null;
    }),
    findUnique: jest.fn(),
    update: jest.fn(async ({ data }) => Object.assign(job, data)),
  };
  const tx = {
    $queryRaw: jest.fn(),
    park: { findUniqueOrThrow: async () => park },
    dinosaur: { create: jest.fn(async ({ data }) => ({ ...data, id: 'new-dino' })) },
    dinosaurCollection: { upsert: jest.fn() },
    repeatSynthesisJob: jobs,
    experimentalHybridJob: jobs,
    hybridSurveyPlan: { findUnique: jest.fn(async () => null) },
    experimentalHybridLineage: {
      updateMany: jest.fn(),
      findUnique: async () => lineage,
      findUniqueOrThrow: async () => lineage,
    },
    experimentalHybridRecipe: {
      upsert: async () => recipe,
      findUnique: async () => recipe,
      findMany: async () => [],
    },
    currency: { findUniqueOrThrow: async () => ({ gold: 6000 }), update: jest.fn() },
    transaction: { create: jest.fn() },
    resourceInventory: { findMany: async () => [] },
    scoutAssignment: { findFirst: jest.fn() },
    parkTechnologyResearch: { findFirst: jest.fn() },
    parkGrowthClaim: {
      findMany: async () => rows,
      createMany: jest.fn(async ({ data }) => rows.push(...data)),
    },
  };
  const prisma = { $transaction: jest.fn(async (run) => run(tx)) };
  const ops = { settleInTransaction: async () => ({ settledAt: new Date(AT + 500) }) };
  const experiments = new ExperimentalHybridService(
    prisma as never,
    ops as never,
    { enabled: true } as never,
    { wake: jest.fn() } as never,
    { ownListings: jest.fn(), activeListings: () => [], pendingProceeds: () => 0 } as never,
  );
  const fixed = new RepeatSynthesisService(
    prisma as never,
    ops as never,
    {
      readStateInTransaction: async () => ({ park, state: { gold: 6000, parents: [] } }),
    } as never,
  );
  const quote = () =>
    experiments.quote('u', { parentIds: ['a', 'b'], focus: 'balanced', tier: Rarity.EPIC });
  const fresh = () => rows.map((r) => r.goalId).filter((id) => id.startsWith('growth-action:'));
  return { park, tx, job, recipe, prior, rows, experiments, fixed, quote, fresh };
}

describe('hybrid development as a fresh promotion result', () => {
  it.each([
    ['discovered', '새 하이브리드 개발'],
    ['archive', '연구자료 첫 재현'],
    ['market', '연구자료 첫 재현'],
  ])(
    'credits the first successful %s receipt once, before technology and survey use',
    async (source, label) => {
      const { park, tx, job, recipe, rows, experiments, quote, fresh } = setup();
      recipe.source = source;
      rows.push({ goalId: 'survey-spent:20:attempt', claimedAt: new Date(AT), xp: 0 });
      expect(await quote()).toMatchObject({ registered: true, alreadyDeveloped: false });
      await experiments.claim('u', job.id);
      expect(fresh()).toEqual([levelActionId(20, 'development')]);
      expect(rows.map((r) => r.goalId)).toEqual(
        expect.arrayContaining([
          'applied:gene-analysis:2',
          'result:20:' + label + ' · 영웅 테스트 균형형',
        ]),
      );
      expect(rows.every((r) => r.xp === 0)).toBe(true);
      expect(await quote()).toMatchObject({ alreadyDeveloped: true });
      await recordParkActions(tx as never, park, [{ kind: 'outcome', at: AT + 5, label: 'test' }]);
      park.level = 21;
      rows.push({ goalId: levelEntryId(21), claimedAt: new Date(AT + 6), xp: 0 });
      await experiments.claim('u', job.id);
      expect(tx.dinosaur.create).toHaveBeenCalledTimes(1);
      expect(fresh()).toEqual([levelActionId(20, 'development')]);
    },
  );

  it('does not reclassify an original started before buying the document', async () => {
    const { experiments, job, recipe, rows } = setup();
    recipe.source = 'market';
    recipe.learnedAt = new Date(AT);
    await experiments.claim('u', job.id);
    expect(rows.some((r) => r.goalId.includes('새 하이브리드 개발'))).toBe(true);
  });

  it.each(['failed', 'refunded', 'old', 'boundary', 'previous', 'already-earned'])(
    'does not grant fresh development for %s results',
    async (test) => {
      const { tx, job, prior, rows, experiments, fresh } = setup();
      if (test === 'failed') job.success = false;
      if (test === 'refunded') job.lineage.artworkState = 'failed';
      if (test === 'old') job.readyAt = new Date(AT - 1);
      if (test === 'boundary') job.readyAt = new Date(AT);
      if (test === 'previous') {
        prior.mockReturnValue(true);
        rows.push({ goalId: 'applied:gene-analysis:2', claimedAt: new Date(AT), xp: 0 });
      }
      if (test === 'already-earned') {
        rows.push({ goalId: levelActionId(20, 'operations'), claimedAt: new Date(AT), xp: 0 });
      }
      await experiments.claim('u', job.id);
      expect(fresh()).toEqual(test === 'already-earned' ? [levelActionId(20, 'operations')] : []);
      if (test === 'failed' || test === 'refunded') {
        expect(tx.dinosaur.create).not.toHaveBeenCalled();
        expect(rows).toHaveLength(1);
      } else {
        expect(job.resultDinosaurId).toBe('new-dino');
        expect(tx.experimentalHybridJob.findFirst).toHaveBeenCalledWith({
          where: {
            parkId: 'p',
            lineageId: job.lineageId,
            success: true,
            claimedAt: { not: null },
            cancelledAt: null,
            resultDinosaurId: { not: null },
          },
          select: { id: true },
        });
      }
    },
  );

  it('discounts a registered lineage and repeat Stegoceratops only once for Ines', async () => {
    const { park, job, quote, fixed } = setup();
    job.recipeId = 'stegoceratops';
    job.claimedAt = new Date(AT);
    const original = await quote();
    expect(original.registered).toBe(true);
    Object.assign(park, { leaderId: 'ines' });
    expect(await quote()).toMatchObject({ gold: Math.ceil(original.gold * 0.97) });
    expect(await fixed.status('u', job.recipeId)).toMatchObject({
      recipe: { goldCost: 3880 },
      leaderGoldSaved: 120,
    });
  });

  it('credits another lineage even after the same technology has been used', async () => {
    const { job, experiments, fresh, rows } = setup();
    rows.push({ goalId: 'applied:gene-analysis:2', claimedAt: new Date(AT), xp: 0 });
    await experiments.claim('u', job.id);
    expect(fresh()).toEqual([levelActionId(20, 'development')]);
  });

  it.each(['ankylodocus', 'carnoraptor'])(
    'counts the first fixed hybrid %s only once',
    async (recipeId) => {
      const { job, fixed, fresh, rows, park, prior } = setup();
      job.recipeId = recipeId;
      expect(await fixed.status('u', recipeId)).toMatchObject({ alreadyDeveloped: false });
      expect(await fixed.claim('u', job.id)).toMatchObject({ alreadyDeveloped: true });
      expect(fresh()).toEqual([levelActionId(20, 'development')]);
      park.level++;
      rows.push({ goalId: levelEntryId(21), claimedAt: new Date(AT + 2), xp: 0 });
      prior.mockReturnValue(true);
      Object.assign(job, {
        id: 'new',
        readyAt: new Date(AT + 3),
        claimedAt: null,
        resultDinosaurId: null,
      });
      await fixed.claim('u', job.id);
      expect(fresh()).toEqual([levelActionId(20, 'development')]);
    },
  );

  it.each(['stegoceratops', 'parasaurolophus-lux'])(
    'excludes %s from fixed development',
    async (recipeId) => {
      const { job, fixed, fresh } = setup();
      job.recipeId = recipeId;
      expect((await fixed.claim('u', job.id)).alreadyDeveloped).toBeUndefined();
      expect(fresh()).not.toContain(levelActionId(20, 'development'));
    },
  );

  it('does not use a failed fixed attempt for technology or survey credit', async () => {
    const { job, fixed, fresh, rows } = setup();
    job.success = false;
    rows.push({ goalId: 'survey-spent:20:attempt', claimedAt: new Date(AT), xp: 0 });
    await fixed.claim('u', job.id);
    expect(fresh()).toEqual([]);
    expect(rows).toHaveLength(2);
  });
});
