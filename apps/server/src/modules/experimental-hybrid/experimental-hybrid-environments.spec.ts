import { experimentalHybridHabitatRequirements } from '@dino-park/game-data';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  MaterialQuality,
  Rarity,
  ResearchMaterial,
  type ExperimentalHybridSelection,
} from '@dino-park/shared';
import { AT, building, dinosaur, world } from '../park/park-admission.fixtures';
import { investmentCost } from '../park/investment-goals';
import { artPrompt } from './experimental-hybrid-art.service';
import { HybridQuoteDto } from './experimental-hybrid.controller';
import { ExperimentalHybridService } from './experimental-hybrid.service';
import { hybridHabitatOptions } from './hybrid-habitat-options';

const now = new Date(AT);
const selection: ExperimentalHybridSelection = {
  parentIds: ['a', 'b'],
  focus: 'balanced',
  tier: Rarity.EPIC,
};
const guidance = { environment: 'flight', quality: MaterialQuality.HIGH } as const;

function setup(left = 'dimorphodon', right = 'nothosaurus') {
  const park = {
    ...world(),
    id: 'park',
    level: 50,
    user: { nickname: 'player', greatFigures: [] },
    buildings: [
      { ...building('lab', 'research-dna-lab', 15, 1), level: 10 },
      { ...building('security', 'operation-security-center', 15, 8), level: 3 },
      building('dome', 'habitat-pterosaur-dome', 1, 1),
      building('pool', 'habitat-marine-aquarium', 7, 1),
      building('pen', 'habitat-carnivore', 1, 9),
      building('herd', 'habitat-hybrid-zone', 7, 9),
    ],
    dinosaurs: [dinosaur('a', left), dinosaur('b', right)].map((d) => ({ ...d, isInPark: false })),
    firstSynthesis: { exhibitedAt: now, claimedAt: now, resultDinosaurId: 'tutorial' },
    technologyResearch: ['gene-analysis', 'care-aerial', 'care-marine', 'care-giant'].map(
      (technologyId) => ({ technologyId, level: 3, completesAt: now }),
    ),
    resourceInventory: Object.values(ResearchMaterial).map((material) => ({
      material,
      quality: MaterialQuality.HIGH,
      amount: 1000,
    })),
    repeatSyntheses: [],
  };
  const tx = {
    $queryRaw: jest.fn(),
    park: { findUniqueOrThrow: jest.fn(async () => park) },
    currency: {
      findUniqueOrThrow: async () => ({ gold: 1_000_000 }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(),
    },
    transaction: { create: jest.fn() },
    building: { findMany: async () => park.buildings },
    parkTechnologyResearch: { findMany: async () => park.technologyResearch },
    hybridSurveyPlan: { findUnique: jest.fn() },
    resourceInventory: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), upsert: jest.fn() },
    experimentalHybridLineage: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    experimentalHybridJob: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 'job' }),
    },
    experimentalHybridRecipe: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    scoutAssignment: { findFirst: jest.fn() },
    parkGrowthClaim: { findMany: async () => [] },
    dinosaur: {
      findMany: async () => park.dinosaurs,
      create: jest.fn(async ({ data }) => {
        const result = { ...dinosaur('newborn', data.speciesId), ...data };
        park.dinosaurs.push(result);
        return result;
      }),
    },
    dinosaurCollection: { upsert: jest.fn() },
  };
  const service = new ExperimentalHybridService(
    { $transaction: jest.fn((run) => run(tx)) } as never,
    { settleInTransaction: async () => ({ settledAt: now }) } as never,
    { enabled: true } as never,
    { wake: jest.fn() } as never,
    { ownListings: () => new Map(), activeListings: () => [], pendingProceeds: () => 0 } as never,
  );
  return { service, tx, park };
}

describe('free hybrid parent environments', () => {
  it('protects upper-grade stock only for the planned experiment and re-prices it on actual start', async () => {
    const { park, tx, service } = setup();
    const policy = {
      active: [41],
      target: 'dimorphodon',
      second: 'nothosaurus',
      labPlan: { focus: 'balanced', tier: Rarity.EPIC },
      secondLabPlan: {
        speciesIds: ['iguanodon', 'triceratops'],
        tier: Rarity.EPIC,
        focus: 'sprint',
      },
    };
    Object.assign(park, { growthJournal: { policy } });
    const initial = await service.quote('user', selection);
    const dna = park.resourceInventory.find((i) => i.material === ResearchMaterial.DNA)!;
    const required = initial.ingredients.find((i) => i.material === ResearchMaterial.DNA)!.amount;
    dna.amount = required;
    const constrained = await service.quote('user', selection);
    expect(constrained.blockers.join(' ')).toContain('다음 실험');
    await expect(
      service.start('user', {
        ...selection,
        qualityApproval: initial.qualityException!.signature,
        requestId: 'blocked',
      }),
    ).rejects.toThrow('다음 실험');
    expect(tx.currency.updateMany).not.toHaveBeenCalled();
    expect(tx.resourceInventory.updateMany).not.toHaveBeenCalled();
    expect((await service.quote('user', { ...selection, focus: 'sprint' })).blockers).toEqual([]);
    dna.amount = 1000;
    expect((await service.quote('user', selection)).blockers).toEqual([]);
  });
  it.each([20, 41])('requires fresh approval for upper grades under policy %i', async (id) => {
    const { service, tx, park } = setup();
    Object.assign(park, { growthJournal: { policy: { active: [id] } } });
    const input = { ...selection, requestId: 'experiment' };
    const quote = await service.quote('user', input);
    expect(quote.qualityException?.items.length).toBeGreaterThan(0);
    expect(quote.qualityException?.signature).toMatch(/^[a-f0-9]{64}$/);
    tx.experimentalHybridLineage.findUnique.mockResolvedValue({
      ...quote.design!,
      id: 'lineage',
      artworkState: 'ready',
      tier: selection.tier,
    });
    await expect(service.start('user', input)).rejects.toThrow('상위 재료');
    await expect(
      service.start('user', { ...input, qualityApproval: 'a'.repeat(64) }),
    ).rejects.toThrow('상위 재료');
    expect(tx.currency.updateMany).not.toHaveBeenCalled();
    await service.start('user', { ...input, qualityApproval: quote.qualityException!.signature });
    expect(tx.experimentalHybridJob.create).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['iguanodon', 'triceratops', ['herd'], 'ground plane'],
    ['pterodactylus', 'rhamphorhynchus', ['dome'], 'Glide calmly'],
    ['nothosaurus', 'ichthyosaurus', ['pool'], 'Swim horizontally'],
    ['iguanodon', 'dimorphodon', ['dome', 'pen'], 'folded membranous wings'],
    ['iguanodon', 'nothosaurus', ['pen', 'pool'], 'webbed limbs'],
    ['dimorphodon', 'nothosaurus', ['dome', 'pool'], 'also function as flippers'],
  ] as const)(
    'quotes %s × %s with every compatible building and one coherent pose',
    async (left, right, ids, pose) => {
      const { service, tx } = setup(left, right);
      const state = await service.state('user');
      expect(state.parents.map((p) => p.speciesId)).toEqual([left, right]);
      const quote = await service.quote('user', selection);
      expect(quote.blockers).toEqual([]);
      expect(quote.habitats?.map((h) => h.id).sort()).toEqual(ids);
      expect(quote.habitats?.every((h) => h.tile)).toBe(true);
      const reverse = await service.surveyQuote(
        tx as never,
        'user',
        { ...selection, parentIds: ['b', 'a'] },
        now,
      );
      expect(reverse.design).toEqual(quote.design);
      expect(reverse.ingredients).toEqual(quote.ingredients);
      expect(reverse.gold).toBe(quote.gold);
      const species = quote.design!.species;
      const prompt = artPrompt({
        name: species.nameKo,
        parentNames: [left, right],
        lineageId: 'test',
        environments: experimentalHybridHabitatRequirements(species).map((r) => r.environment),
        size: species.size,
        focus: selection.focus,
        tier: selection.tier,
      });
      expect(prompt).toContain(pose);
    },
  );

  it('distinguishes missing care research from a synthesis blocker', async () => {
    const { service, park } = setup();
    park.technologyResearch = park.technologyResearch.filter(
      (r) => r.technologyId !== 'care-aerial',
    );
    const quote = await service.quote('user', selection);
    expect(quote.blockers).toEqual([]);
    expect(quote.habitats).toMatchObject([
      { id: 'pool', tile: expect.any(Object) },
      { id: 'dome', status: 'blocked', reason: expect.stringContaining('익룡 사육') },
    ]);
  });

  it('compares the newborn’s own stress when a sibling of the same lineage lives in the dome', async () => {
    const { service, park } = setup();
    const { design } = await service.quote('user', selection);
    const identity = { ...design!, affinity: { flight: 10, water: 90 } };
    const sibling = {
      ...dinosaur('sibling', identity.species.id),
      positionX: 1,
      positionY: 1,
      hybridSpecies: JSON.parse(
        JSON.stringify({ ...identity, affinity: { flight: 90, water: 10 } }),
      ),
    };
    const newborn = {
      ...dinosaur('candidate', identity.species.id),
      isInPark: false,
      hybridSpecies: JSON.parse(JSON.stringify(identity)),
    };
    park.dinosaurs.push(sibling, newborn);
    expect(
      hybridHabitatOptions(park, identity, AT, newborn).every((h) =>
        h.reason?.includes('보안 여유'),
      ),
    ).toBe(true);
    park.buildings.find((b) => b.id === 'security')!.level = 7;
    const options = hybridHabitatOptions(park, identity, AT, newborn);
    expect(options).toMatchObject([
      { id: 'pool', stress: 0 },
      { id: 'dome', stress: 40, reason: expect.stringContaining('적응도') },
    ]);
  });

  it('validates the guidance fields and does not accept user-supplied odds', () => {
    const errors = (guidance: unknown) =>
      validateSync(
        plainToInstance(
          HybridQuoteDto,
          { ...selection, guidance },
          { enableImplicitConversion: true },
        ),
        { whitelist: true, forbidNonWhitelisted: true },
      );
    expect(errors(guidance)).toHaveLength(0);
    for (const invalid of [
      null,
      [guidance],
      { ...guidance, chance: 100 },
      { ...guidance, quality: 1 },
      { ...guidance, environment: 'lava' },
    ])
      expect(errors(invalid)).not.toHaveLength(0);
  });

  it.each([
    [Rarity.EPIC, 97],
    [Rarity.LEGENDARY, 98],
  ] as const)(
    'applies Ines once after technology to %s, including the protected budget and actual debit',
    async (tier, remaining) => {
      const { service, tx, park } = setup('brachiosaurus', 'argentinosaurus');
      const input = { ...selection, tier, requestId: 'job' };
      const before = await service.quote('user', input);
      park.technologyResearch.push({
        technologyId: 'gene-synthesis-budget',
        level: 3,
        completesAt: now,
      });
      const tech = await service.quote('user', input);
      expect(tech.gold).toBeLessThan(before.gold);
      Object.assign(park, { leaderId: 'ines' });
      const discounted = await service.quote('user', input);
      const gold = Math.ceil((tech.gold * remaining) / 100);
      expect(discounted).toMatchObject({
        gold,
        leaderGoldSaved: tech.gold - gold,
        durationSeconds: tech.durationSeconds,
        successChance: tech.successChance,
        guaranteedAttempt: tech.guaranteedAttempt,
        ingredients: tech.ingredients,
      });
      expect(
        (await investmentCost(tx as never, 'user', now, 'hybrid:a:b:balanced:' + tier))?.gold,
      ).toBe(gold);
      tx.experimentalHybridLineage.findUnique.mockResolvedValue({
        ...discounted.design!,
        id: 'lineage',
        artworkState: 'ready',
        tier,
      });
      await service.start('user', input);
      expect(tx.experimentalHybridJob.create.mock.calls[0][0].data.goldCost).toBe(gold);
      expect(tx.currency.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user', gold: { gte: gold } },
        data: { gold: { increment: -gold } },
      });
    },
  );

  it('requires an exact cell grade, allows only inherited environments and keeps gold and stats unchanged', async () => {
    const { service, tx } = setup();
    const plain = await service.quote('user', selection);
    const paid = await service.quote('user', { ...selection, guidance });
    expect(paid).toMatchObject({
      gold: plain.gold,
      estimatedStats: plain.estimatedStats,
      successChance: plain.successChance,
      guidance: { ...guidance, chance: 77, labBonus: 2, researchBonus: 5, materialBonus: 20 },
    });
    expect(
      paid.ingredients.find((i) => i.material === ResearchMaterial.MUTATION_CELL),
    ).toMatchObject({
      quality: MaterialQuality.HIGH,
      amount: 1,
      failureRefund: 0,
      available: 1000,
    });
    const missing = { ...selection, guidance: { ...guidance, quality: MaterialQuality.MIDDLE } };
    const quote = await service.quote('user', missing);
    expect(quote.blockers).toContain('중급 변이세포 1개가 더 필요해요.');
    await expect(service.start('user', { ...missing, requestId: 'job' })).rejects.toThrow(
      '중급 변이세포',
    );
    expect(tx.resourceInventory.updateMany).not.toHaveBeenCalled();
    await expect(
      service.quote('user', { ...selection, guidance: { ...guidance, environment: 'land' } }),
    ).rejects.toThrow('환경');
    await expect(
      setup('dimorphodon', 'pterodactylus').service.quote('user', { ...selection, guidance }),
    ).rejects.toThrow('환경');
    const key = 'hybrid:a:b:balanced:epic';
    const protect = (suffix: string) => investmentCost(tx as never, 'user', now, key + suffix);
    expect((await protect(''))?.gold).toBe(plain.gold);
    expect((await protect(':flight:3'))?.gold).toBe(paid.gold);
    expect(await protect(':land:3')).toBeUndefined();
  });

  it('counts only the selected parents and a DNA specialist working in a completed lab', async () => {
    const { service, park } = setup();
    const guided = () => service.quote('user', { ...selection, guidance });
    const before = await guided();
    const team = [{ figureId: 'gf-001', level: 1, assignedBuildingId: null as string | null }];
    Object.assign(park.user, { greatFigures: team });
    Object.assign(park.dinosaurs[0], { level: 5 });
    expect((await guided()).guidance).toMatchObject({ chance: 79, parentBonus: 2, figureBonus: 0 });
    team[0].assignedBuildingId = 'lab';
    team[0].figureId = 'gf-004';
    expect((await guided()).guidance?.chance).toBe(79);
    team[0].figureId = 'gf-010';
    team[0].level = 10;
    const after = await guided();
    expect(after.guidance).toMatchObject({ chance: 80, parentBonus: 2, figureBonus: 1 });
    expect(after.successChance).toEqual(before.successChance);
    expect(after.guaranteedAttempt).toEqual(before.guaranteedAttempt);
    expect((await service.quote('user', selection)).guidance).toBeUndefined();
  });

  it.each([true, false])(
    'freezes odds and preserves cell protection on replay with stabilizer %s',
    async (stabilizer) => {
      const { service, tx, park } = setup();
      const input = { ...selection, guidance, stabilizer, requestId: 'job' };
      const quote = await service.quote('user', input);
      const lineage = {
        ...quote.design!,
        id: 'lineage',
        artworkState: 'ready',
        tier: selection.tier,
      };
      tx.experimentalHybridLineage.findUnique.mockResolvedValue(lineage);
      await service.start('user', input);
      const { data: job } = tx.experimentalHybridJob.create.mock.calls[0][0];
      expect(job.traits.guidance).toEqual(quote.guidance);
      const cell = {
        material: ResearchMaterial.MUTATION_CELL,
        quality: MaterialQuality.HIGH,
        amount: 1,
      };
      expect(job.debits).toContainEqual(cell);
      expect(quote.ingredients.find((i) => i.material === cell.material)?.failureRefund).toBe(
        stabilizer ? 1 : 0,
      );
      if (stabilizer) expect(job.refunds).toContainEqual(cell);
      else expect(job.refunds).not.toContainEqual(cell);
      park.buildings[0].level = 15;
      tx.experimentalHybridJob.findUnique.mockImplementation(({ where }) =>
        where.parkId_requestId ? job : null,
      );
      await service.start('user', input);
      expect(tx.currency.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.experimentalHybridJob.create).toHaveBeenCalledTimes(1);
      await expect(service.start('user', { ...input, guidance: undefined })).rejects.toThrow(
        '이미',
      );
      tx.experimentalHybridJob.findFirst.mockResolvedValue({
        ...job,
        lineage: { ...lineage, artworkState: 'failed' },
        success: true,
        readyAt: now,
      });
      await service.claim('user', 'job');
      expect(tx.resourceInventory.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ create: { ...cell, parkId: park.id } }),
      );
    },
  );

  it.each(['dimorphodon', 'azhdarcho-magnus', 'stegoceratops'])(
    'rejects duplicate or non-natural %s without looking up a recipe',
    async (invalid) => {
      const { service, tx } = setup('dimorphodon', invalid);
      const quote = await service.quote('user', selection);
      expect(quote).toMatchObject({ design: null, successChance: 0 });
      expect(tx.experimentalHybridLineage.findUnique).not.toHaveBeenCalled();
      await expect(service.surveyQuote(tx as never, 'user', selection, now)).rejects.toThrow(
        quote.blockers[0],
      );
    },
  );

  it('rolls affinity only for the claimed individual, keeping its recipe reusable and neutral', async () => {
    const { service, tx } = setup();
    const { design, guidance: odds } = await service.quote('user', { ...selection, guidance });
    expect(design).not.toHaveProperty('affinity');
    const lineage = {
      ...design!,
      id: 'lineage',
      species: { ...design!.species, id: 'new-species' },
      tier: Rarity.EPIC,
      artworkState: 'ready',
    };
    const stats = { appeal: 65, stamina: 55, speed: 60, aggression: 50 };
    tx.experimentalHybridLineage.findUniqueOrThrow.mockResolvedValue(lineage);
    const job = {
      id: 'job',
      lineage,
      lineageId: lineage.id,
      success: true,
      startedAt: now,
      readyAt: now,
      claimedAt: null,
      traits: { ...stats, guidance: odds },
    };
    tx.experimentalHybridJob.findFirst.mockImplementation(({ where }) =>
      where.resultDinosaurId ? null : job,
    );
    tx.experimentalHybridJob.update.mockImplementation(({ data }) => Object.assign(job, data));
    const recipe = { source: 'discovered', learnedAt: now, lineage, lineageId: lineage.id };
    tx.experimentalHybridRecipe.upsert.mockResolvedValue(recipe);
    tx.experimentalHybridRecipe.findMany.mockResolvedValue([recipe]);
    expect((await service.state('user')).job?.design).not.toHaveProperty('affinity');
    const state = await service.claim('user', job.id);
    expect(state.job?.design.affinity).toMatchObject({
      flight: expect.any(Number),
      water: expect.any(Number),
    });
    expect(state.documents[0].lineage).not.toHaveProperty('affinity');
    expect(state.job?.stats).toEqual(stats);
    expect(tx.dinosaur.create.mock.calls[0][0].data.competitiveStats).toEqual(stats);
    expect(state.firstViewing?.habitats.map((h) => h.id).sort()).toEqual(['dome', 'pool']);
    expect((await service.claim('user', job.id)).job?.design).toEqual(state.job?.design);
    expect(tx.dinosaur.create).toHaveBeenCalledTimes(1);
  });
});
