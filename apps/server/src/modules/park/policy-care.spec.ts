import { MaterialQuality, ResearchMaterial, Rarity } from '@dino-park/shared';
import {
  FEED_FACTORY_TYPE_ID,
  getDinosaurById,
  getExperimentalHybridDesign,
} from '@dino-park/game-data';
import { lineageKey } from '../experimental-hybrid/experimental-hybrid-records';
import { reviewGenetics } from './policy-care-genetics';
import { validateLabTargets } from './policy-care-plans';
import { LabReserveDto } from './policy-care-plans.dto';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AT, world, dinosaur, building } from './park-admission.fixtures';
import { carePolicies, careAwards } from './policy-care';
import {
  mealSites,
  pickMeal,
  recordPolicyFeeding,
  mealEvidence,
  reviewMeals,
  type MealRecord,
} from './policy-care-feed';
import { compareSurveys, eggRoutes, materialRoutes } from './policy-care-field';
import { type PolicyContext, type PolicyPark } from './policy-types';
import { type ScoutWorld } from '../exploration/scout-world';

function context() {
  const park = {
    ...world(),
    userId: 'u',
    id: 'park',
    level: 1,
    leaderId: 'alex',
    resourceInventory: [],
    dinosaurCollections: [],
    scouts: [],
    user: { greatFigures: [] },
    experimentalHybridJobs: [],
    experimentalHybridRecipes: [],
    technologyResearch: [],
    growthJournal: null,
  } as unknown as PolicyPark;
  const tx = {
    storyFlag: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(),
      createMany: jest.fn(),
    },
    hatchingQueue: { findMany: jest.fn().mockResolvedValue([]) },
    experimentalHybridLineage: { findMany: jest.fn().mockResolvedValue([]) },
    repeatSynthesisJob: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  return {
    ctx: { tx, park, now: AT, gold: 9800, active: [] } as unknown as PolicyContext,
    park,
    tx,
  };
}

function publicFeeding() {
  const setup = context();
  const { tx, park, ctx } = setup;
  const flags = new Map<string, { flagId: string; value: MealRecord }>();
  tx.storyFlag.findMany.mockImplementation(async () => [...flags.values()]);
  tx.storyFlag.findUnique.mockImplementation(async ({ where }) =>
    flags.get(where.userId_flagId.flagId),
  );
  tx.storyFlag.upsert.mockImplementation(async ({ create }) => flags.set(create.flagId, create));
  ctx.active = [37];
  Object.assign(park, { growthJournal: { policy: { active: ctx.active } } });
  return {
    ...setup,
    feed: (at: number, d = park.dinosaurs[0]) => recordPolicyFeeding(ctx.tx, park, d, new Date(at)),
    latest: () => flags.get('policy:feeding:37')!.value,
    details: async () =>
      (await carePolicies(ctx)).rows.find((row) => row.id === 37)!.metrics!.join(' '),
  };
}

describe('care policies, observations and conditional plans', () => {
  it('distinguishes too few keepers from empty feed stores in the same round', async () => {
    const { ctx, park } = context();
    park.level = 20;
    park.dinosaurs = Array.from({ length: 6 }, (_, i) => ({
      ...dinosaur(String(i), 'gallimimus'),
      positionX: 8 + (i % 3),
      positionY: 8 + Math.floor(i / 3),
    }));
    Object.assign(park, { resourceInventory: [{ material: 'feed', quality: 0, amount: 5 }] });
    const metrics = async (count: number) => {
      park.buildings[0].habitatEnrichment = {
        revision: 1,
        props: [],
        owned: [],
        keeper: { startedAt: AT, employed: true, count },
      };
      return (await carePolicies(ctx)).rows.find((r) => r.id === 32)!.metrics!.join(' ');
    };
    const single = await metrics(1);
    expect(single).toContain('순회 인력 부족으로 급식 대기 1마리');
    expect(single).toContain('순회 급식 부족 0마리');
    const pair = await metrics(2);
    expect(pair).not.toContain('순회 인력 부족');
    expect(pair).toContain('순회 급식 부족 1마리');
    expect(park.resourceInventory[0].amount).toBe(5);
  });

  it('forecasts shared factory output once across two rounds and recommends ready feed before emergency aid', async () => {
    const { ctx, tx, park } = context();
    const hour = 3600000;
    ctx.gold = 0;
    park.level = 10;
    park.buildings.push(
      building('other', 'habitat-grassland', 3, 8),
      building('mill', FEED_FACTORY_TYPE_ID, 14, 3),
    );
    park.dinosaurs.push({ ...dinosaur('second'), positionX: 4 });
    for (const d of park.dinosaurs) {
      d.hunger = 90;
      d.lastFedAt = new Date(AT - 4 * hour);
    }
    for (const b of park.buildings.filter((home) => home.typeId === 'habitat-grassland')) {
      b.habitatEnrichment = {
        revision: 1,
        props: [],
        owned: [],
        keeper: { startedAt: AT - 5 * hour, usesSharedFeed: true, allowance: 0 },
      };
    }
    const checkpoint = { checkpointAt: new Date(AT), progress: 0, remaining: 0 };
    Object.assign(tx, {
      productionJob: { findUnique: async () => null },
      passiveProduction: { findUnique: async () => checkpoint },
    });
    const read = async () => (await carePolicies(ctx)).rows.find((row) => row.id === 32)!;
    const initial = await read();
    expect(initial.status).toBe('urgent');
    expect(initial.metrics?.join(' ')).toContain('사료 1개 자동 수확 예상');
    expect(initial.metrics?.join(' ')).toContain('순회 급식 부족 1마리');
    checkpoint.remaining = 1;
    const ready = await read();
    expect(ready.status).toBe('ready');
    expect(ready.summary).toContain('사료 공장에서 1개를 수확');
    expect(ready.metrics?.join(' ')).toContain('순회 급식 부족 0마리');
    expect(checkpoint.remaining).toBe(1);
  });
  it('repeats only permanent visits and never pays for a missing permanent meal', async () => {
    const { ctx, park, tx } = context();
    park.level = 10;
    const hour = 3_600_000;
    park.dinosaurs[0].hunger = 20;
    const state = { revision: 1, props: [], owned: [] };
    const keeper = {
      startedAt: AT - 8 * hour,
      report: { fed: 1, completedAt: new Date(AT - 2 * hour).toISOString() },
      usesSharedFeed: true,
      allowance: 0,
    };
    const home = park.buildings[0];
    const read = async () =>
      (await carePolicies(ctx)).rows.find((r) => r.id === 32)!.metrics!.join(' ');
    home.habitatEnrichment = { ...state, keeper };
    expect(await read()).toContain('12시간 내 예정 순회 없음');
    tx.storyFlag.findUnique.mockImplementation(async ({ where }) =>
      where.userId_flagId.flagId === 'park-duty:v1'
        ? {
            value: [
              {
                id: 'grass',
                status: 'pending',
                office: '사육사',
                due: AT + 4 * hour,
                cost: 27,
                requested: AT,
                allowance: 100,
                goal: { key: 'none', gold: 0 },
              },
            ],
          }
        : null,
    );
    expect(await read()).toContain('예정 순회 1건 · 급식 가능 1마리');
    home.habitatEnrichment = { ...state, keeper: { ...keeper, employed: true } };
    const before = JSON.stringify(park);
    const metrics = await read();
    expect(metrics).toContain('예정 순회 1건 · 급식 가능 0마리');
    expect(metrics).toContain('순회 급식 부족 1마리');
    expect(JSON.stringify(park)).toBe(before);
  });
  it('predicts a deferred Alex round and the next work period using the same stock once', async () => {
    const { ctx, park } = context();
    park.level = 35;
    const hour = 3_600_000;
    park.dinosaurs[0].hunger = 20;
    park.buildings[0].habitatEnrichment = {
      revision: 1,
      props: [],
      owned: [],
      keeper: {
        employed: true,
        startedAt: AT - 8 * hour,
        deferred: true,
        usesSharedFeed: true,
        allowance: 0,
      },
    };
    Object.assign(park, { resourceInventory: [{ material: 'feed', quality: 0, amount: 1 }] });
    const before = JSON.stringify(park);
    const metrics = (await carePolicies(ctx)).rows.find((r) => r.id === 32)!.metrics!.join(' ');
    expect(metrics).toContain('예정 순회 2건 · 급식 가능 1마리');
    expect(metrics).toContain('순회 급식 부족 1마리 · 예상 잔여 사료 0개');
    expect(JSON.stringify(park)).toBe(before);
    park.resourceInventory[0].amount = 2;
    const plenty = (await carePolicies(ctx)).rows.find((r) => r.id === 32)!;
    expect(plenty.metrics!.join(' ')).toContain('급식 가능 1마리 (2회)');
    park.resourceInventory[0].amount = 0;
    const shortage = (await carePolicies(ctx)).rows.find((r) => r.id === 32)!;
    expect(shortage.metrics!.join(' ')).toContain('순회 급식 부족 1마리 (2회)');
  });
  it('gives the earlier hire the last serving when permanent visits coincide', async () => {
    const { ctx, park } = context();
    park.level = 10;
    park.buildings.push(building('other', 'habitat-grassland', 3, 8));
    park.dinosaurs.push({ ...dinosaur('second'), positionX: 4 });
    const hour = 3_600_000;
    for (const b of park.buildings.filter((h) => h.typeId === 'habitat-grassland')) {
      b.habitatEnrichment = {
        revision: 1,
        props: [],
        owned: [],
        keeper: {
          employed: true,
          startedAt: AT - 5 * hour,
          hiredAt: AT - (b.id === 'grass' ? 5 : 17) * hour,
          usesSharedFeed: true,
          allowance: 0,
        },
      };
    }
    Object.assign(park, { resourceInventory: [{ material: 'feed', quality: 0, amount: 1 }] });
    const card = (await carePolicies(ctx)).rows.find((r) => r.id === 32)!;
    expect(card.metrics!.join(' ')).toContain('순회 급식 부족 1마리');
    expect(card.target).toBe('grass');
  });
  it('refuses both forged prices and impossible experimental plans', () => {
    const p = {
      tier: Rarity.EPIC,
      focus: 'sprint',
      speciesIds: ['iguanodon', 'nothosaurus'],
      guidance: { environment: 'water', quality: MaterialQuality.HIGH },
    };
    const dto = (arg: object) =>
      validateSync(plainToInstance(LabReserveDto, arg), {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
    expect(dto(p)).toHaveLength(0);
    for (const invalid of [
      { cost: 0 },
      { focus: 'custom' },
      { tier: 'gold' },
      { guidance: { environment: 'land', quality: 0 } },
      { speciesIds: ['a', 'a'] },
    ])
      expect(dto({ ...p, ...invalid })).not.toHaveLength(0);
    expect(() =>
      validateLabTargets({
        active: [41],
        target: 'iguanodon',
        second: 'triceratops',
        labPlan: {
          tier: Rarity.EPIC,
          focus: 'balanced',
          guidance: { environment: 'water', quality: MaterialQuality.HIGH },
        },
      }),
    ).toThrow();
  });

  it('weights the eight viable affinity rolls by the chosen guidance and keeps success independent', async () => {
    const { ctx, park } = context();
    const ids = ['dimorphodon', 'nothosaurus'];
    Object.assign(park, {
      level: 50,
      firstSynthesis: { exhibitedAt: new Date(AT) },
      technologyResearch: ['care-aerial', 'care-marine', 'gene-analysis'].map((technologyId) => ({
        technologyId,
        level: 3,
        completesAt: new Date(AT),
      })),
      dinosaurs: ids.map((id) => ({ ...dinosaur(id, id), level: 5, isInPark: false })),
      buildings: [
        { ...building('lab', 'research-dna-lab', 15, 1), level: 10 },
        { ...building('security', 'operation-security-center', 15, 8), level: 7 },
        building('dome', 'habitat-pterosaur-dome', 1, 1),
      ],
    });
    Object.assign(ctx, { target: ids[0], second: ids[1] });
    const read = async () => (await carePolicies(ctx)).rows.find((r) => r.id === 23)!;
    expect((await read()).summary).toContain('적정 입주 50%');
    ctx.labPlan = {
      focus: 'sprint',
      tier: Rarity.EPIC,
      guidance: { quality: MaterialQuality.HIGH, environment: 'flight' },
    };
    const guided = await read();
    expect(guided.summary).toContain('합성 성공 50% · 성공 후 적정 입주 80%');
    ctx.labPlan.guidance!.environment = 'water';
    expect((await read()).summary).toContain('적정 입주 20%');
  });
  it.each([2, 37])('respects a manually managed home even when policy %i is active', async (id) => {
    const { ctx, tx, park } = context();
    const d = park.dinosaurs[0];
    d.hunger = 20;
    const plan = { active: [id], manual: ['grass'] };
    Object.assign(ctx, plan);
    Object.assign(park, { growthJournal: { policy: plan } });
    const rows = (await carePolicies(ctx)).rows;
    expect(rows.find((r) => r.id === id)?.status).toBe('waiting');
    await recordPolicyFeeding(ctx.tx, park, d, new Date(AT));
    expect(tx.storyFlag.upsert).not.toHaveBeenCalled();
    plan.manual.length = 0;
    await recordPolicyFeeding(ctx.tx, park, d, new Date(AT));
    expect(tx.storyFlag.upsert).toHaveBeenCalledTimes(1);
  });

  it('excludes a worsening herd admission and suggests the same animal once 16 squares are available', async () => {
    const { ctx, park } = context();
    park.dinosaurs = [
      dinosaur('a', 'edmontosaurus'),
      { ...dinosaur('b', 'edmontosaurus'), isInPark: false },
    ];
    const h = park.buildings[0];
    h.habitatTiles = [{ x: 3, y: 0 }];
    const small = (await carePolicies(ctx)).rows.find((r) => r.id === 9)!;
    expect(small.status).not.toBe('ready');
    h.habitatTiles = [
      { x: 3, y: 0 },
      { x: 3, y: 1 },
      { x: 3, y: 2 },
      { x: 0, y: 3 },
      { x: 1, y: 3 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ];
    const large = (await carePolicies(ctx)).rows.find((r) => r.id === 9)!;
    expect(large.status).toBe('ready');
    expect(large.summary).toContain('15 → 0점');
  });

  it('counts a generated hybrid by its own identity for health, risk and meal location, never as a natural collection', async () => {
    const { ctx, park } = context();
    const d = getExperimentalHybridDesign(
      getDinosaurById('iguanodon')!,
      getDinosaurById('triceratops')!,
      'balanced',
      Rarity.EPIC,
      false,
    )!;
    const species = { ...d.species, id: 'experimental-1', nameKo: '테스트 혼합종' };
    park.buildings[0] = building('hybrid', 'habitat-hybrid-zone', 8, 8);
    const animal = {
      ...dinosaur('offspring', species.id),
      hunger: 100,
      hybridSpecies: JSON.parse(
        JSON.stringify({
          species,
          parentSpeciesIds: d.parentSpeciesIds,
          focus: d.focus,
          artwork: null,
        }),
      ),
    };
    park.dinosaurs = [animal];
    const report = await carePolicies(ctx);
    expect(report.rows.find((r) => r.id === 32)?.summary).toContain(species.nameKo);
    expect(report.rows.find((r) => r.id === 2)?.target).toBe('hybrid');
    expect(report.earned).not.toContain(46);
  });

  it('keeps listing, reproduction, safe experimental housing and higher quality protection separate', async () => {
    const { ctx, park, tx } = context();
    const pair = ['iguanodon', 'triceratops'];
    const lineage = {
      id: 'record',
      parentSpeciesIds: pair,
      focus: 'balanced',
      tier: Rarity.EPIC,
      artworkState: 'ready',
      key: lineageKey(pair, 'balanced', Rarity.EPIC),
    };
    const listedAt = new Date(AT - 24 * 3600000 + 1);
    Object.assign(tx, {
      experimentalHybridLineage: { findMany: async () => [lineage] },
      experimentalHybridListing: { findMany: async () => [{ lineageId: lineage.id, listedAt }] },
    });
    Object.assign(park, {
      level: 50,
      firstSynthesis: { exhibitedAt: new Date(AT) },
      technologyResearch: [{ technologyId: 'gene-analysis', level: 3, completesAt: new Date(AT) }],
      experimentalHybridRecipes: [{ lineageId: lineage.id, source: 'archive' }],
      experimentalHybridJobs: [
        {
          sequence: 1,
          lineageId: lineage.id,
          success: true,
          claimedAt: new Date(AT),
          resultDinosaurId: 'hybrid',
          traits: { appeal: 10, speed: 10, stamina: 10, aggression: 10 },
        },
      ],
      resourceInventory: Object.values(ResearchMaterial).map((material) => ({
        material,
        quality: material === ResearchMaterial.DNA ? MaterialQuality.HIGH : MaterialQuality.MIDDLE,
        amount: 1000,
      })),
      dinosaurs: pair.map((s) => ({ ...dinosaur(s, s), isInPark: false })),
      buildings: [
        { ...building('lab', 'research-dna-lab', 1, 1), level: 15 },
        { ...building('safe', 'operation-security-center', 15, 5), level: 4 },
        { ...building('home', 'habitat-hybrid-zone', 8, 8), level: 5 },
      ],
    });
    ctx.gold = 1000000;
    const review = () =>
      reviewGenetics(ctx, {
        targets: pair,
        pending: new Set(),
        rows: [],
        routes: [
          {
            spot: 'dna1',
            name: 'DNA',
            seconds: 120,
            wait: 0,
            fuel: 0,
            gold: 50,
            guide: 1,
            odds: [],
            materials: [
              {
                material: ResearchMaterial.DNA,
                quality: MaterialQuality.MIDDLE,
                amount: 4,
                bonus: 0,
              },
            ],
          },
        ],
      });
    const rows = await review();
    expect(rows.find((r) => r.id === 35)?.status).toBe('waiting');
    expect(rows.find((r) => r.id === 41)?.status).toBe('ready');
    expect(rows.find((r) => r.id === 45)?.status).toBe('ready');
    expect(rows.find((r) => r.id === 23)?.summary).toContain('합성 성공 50%');
    expect(rows.find((r) => r.id === 50)?.summary).toContain('직접 만든 계통');
    ctx.now += 1;
    ctx.active = [20];
    const restricted = await review();
    expect(restricted.find((r) => r.id === 35)?.status).toBe('ready');
    expect(restricted.find((r) => r.id === 14)?.status).toBe('ready');
    expect(restricted.find((r) => r.id === 45)?.status).toBe('blocked');
    expect(restricted.find((r) => r.id === 50)?.status).toBe('waiting');
  });
  it('keeps all recipes available until two parents are explicitly chosen, then respects the planned experiment', async () => {
    const { ctx, park, tx } = context();
    const line = (id: string, parentSpeciesIds: string[], focus: string) => ({
      id,
      parentSpeciesIds,
      focus,
      tier: Rarity.EPIC,
      key: lineageKey(parentSpeciesIds, focus, Rarity.EPIC),
      artworkState: 'ready',
    });
    const pair = ['iguanodon', 'triceratops'];
    const lines = [
      line('other', ['parasaurolophus', 'iguanodon'], 'balanced'),
      line('chosen', pair, 'sprint'),
    ];
    tx.experimentalHybridLineage.findMany.mockResolvedValue(lines);
    Object.assign(tx, { experimentalHybridListing: { findMany: async () => [] } });
    Object.assign(park, {
      level: 50,
      firstSynthesis: { exhibitedAt: new Date(AT) },
      technologyResearch: [{ technologyId: 'gene-analysis', level: 3, completesAt: new Date(AT) }],
      experimentalHybridRecipes: lines.map((l) => ({ lineageId: l.id, source: 'archive' })),
      resourceInventory: Object.values(ResearchMaterial)
        .filter((m) => m !== ResearchMaterial.STABILIZER)
        .map((material) => ({ material, quality: MaterialQuality.MIDDLE, amount: 1000 })),
      dinosaurs: ['parasaurolophus', 'iguanodon'].map((s) => ({
        ...dinosaur(s, s),
        isInPark: false,
      })),
      buildings: [{ ...building('lab', 'research-dna-lab', 1, 1), level: 15 }],
    });
    ctx.gold = 1000000;
    const read = async (targets = [...pair].reverse()) =>
      (
        await reviewGenetics(ctx, {
          targets,
          pending: new Set(),
          rows: [],
          routes: [],
        })
      ).find((r) => r.id === 45)!;
    expect(await read()).toMatchObject({ target: 'other', status: 'ready' });
    ctx.target = 'triceratops';
    expect((await read()).target).toBe('other');
    ctx.second = 'parasaurolophus';
    const unowned = await read([ctx.target, ctx.second]);
    expect(unowned.status).toBe('waiting');
    expect(unowned.summary).toContain('연구자료가 없어요');
    expect(unowned.metrics?.join(' ')).toContain('트리케라톱스');
    ctx.second = 'iguanodon';
    expect(await read()).toMatchObject({ target: 'chosen', status: 'blocked' });
    ctx.labPlan = { focus: 'balanced', tier: Rarity.EPIC };
    const missing = await read();
    expect(missing.status).toBe('waiting');
    expect(missing.target).toBeUndefined();
    expect(missing.summary).toContain('영웅 균형형');
    expect(missing.metrics?.join(' ')).toContain('1 / 2건');
    park.dinosaurs.push({ ...dinosaur('tra', 'triceratops'), isInPark: false });
    ctx.labPlan = { focus: 'sprint', tier: Rarity.EPIC, stabilizer: true };
    expect(await read()).toMatchObject({ target: 'chosen', status: 'blocked' });
    ctx.labPlan.stabilizer = false;
    expect(await read()).toMatchObject({ target: 'chosen', status: 'ready' });
  });
  it('evaluates all 24 cards from an opening park without inventing progress or issuing commands', async () => {
    const { ctx, tx } = context();
    const report = await carePolicies(ctx);
    expect(report.rows.map((r) => r.id).sort((a, b) => a - b)).toEqual([
      2, 4, 8, 9, 10, 11, 14, 15, 20, 22, 23, 26, 27, 28, 29, 32, 35, 37, 41, 45, 46, 48, 49, 50,
    ]);
    expect(report.earned).toEqual([]);
    expect(report.rows.find((r) => r.id === 50)?.status).toBe('waiting');
    expect(JSON.stringify(report.rows)).not.toMatch(/undefined|NaN|Infinity/);
    expect(tx.storyFlag.upsert).not.toHaveBeenCalled();
  });
  it('only unlocks with a mixed meal, two distinct positive qualities of one material, recovery, or three natural sizes', () => {
    const { park } = context();
    const m = ResearchMaterial.STABILIZER;
    const lo = { material: m, quality: MaterialQuality.LOW, amount: 1 };
    const hi = { material: m, quality: MaterialQuality.HIGH, amount: 0 };
    Object.assign(park, {
      experimentalHybridRecipes: [{ source: 'market' }],
      resourceInventory: [lo, hi],
    });
    expect(careAwards(park, new Set())).toEqual([]);
    hi.amount = 1;
    Object.assign(park, {
      experimentalHybridRecipes: [{ source: 'archive' }],
      dinosaurCollections: [
        'compsognathus',
        'iguanodon',
        'brachiosaurus',
        'parasaurolophus',
        'tyrannosaurus',
        'triceratops',
      ].map((speciesId) => ({ speciesId })),
    });
    expect(careAwards(park, new Set([mealEvidence]))).toEqual([37, 41, 45, 46]);
  });
  it('chooses reachable locations, differentiates quiet vs visible, and records a qualifying feed once', async () => {
    const { ctx, park, tx } = context();
    Object.assign(park, { growthJournal: { policy: { active: [37] } } });
    const [d] = park.dinosaurs;
    const home = park.buildings[0];
    const spots = mealSites(park, home, d, AT, [{ x: 9, y: 11 }]);
    expect(spots.length).toBe(8);
    expect(pickMeal(spots, false)!.clearance).toBeGreaterThan(pickMeal(spots, true)!.clearance);
    expect(pickMeal([spots[0]], true)).toBeUndefined();
    park.dinosaurs.push({ ...dinosaur('other', 'iguanodon'), positionX: 8, positionY: 8 });
    await recordPolicyFeeding(ctx.tx, park, d, new Date(AT));
    expect(tx.storyFlag.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    expect(tx.storyFlag.upsert.mock.calls[0][0].create.value).toMatchObject({
      animal: 'para',
      id: 37,
      candidates: 7,
    });
  });
  it('counts once per animal and feed, never per preview, keeps unknown visibility separate from an empty visiting area', async () => {
    const { ctx, park, feed, latest, details, tx } = publicFeeding();
    park.dinosaurs.push({ ...dinosaur('other', 'iguanodon'), positionX: 8, positionY: 8 });
    await feed(AT);
    await feed(AT);
    await feed(AT, park.dinosaurs[1]);
    expect(latest().history![0].samples).toHaveLength(2);
    expect(await details()).toContain('관람 기회 집계 가능 0회 · 미확인 2회');
    expect(await details()).toContain('손님 수 미확인');
    expect(tx.storyFlag.upsert).toHaveBeenCalledTimes(2);
    Object.assign(park, { harborService: { traffic: { current: [] } } });
    ctx.now++;
    await feed(ctx.now);
    expect(await details()).toContain('함께 볼 수 있던 자리의 손님 0명');
    expect(await details()).toContain('관람 기회 집계 가능 1회 · 미확인 2회');
    park.dinosaurs[1].positionY++;
    expect(await details()).toContain('급식 비교 미확인');
    await feed(++ctx.now);
    expect(latest().history![0].samples).toHaveLength(1);
    ctx.now += 7 * 86400000;
    expect(await details()).toContain('급식 비교 미확인');
    await feed(ctx.now);
    expect(latest().history![0].samples).toHaveLength(1);
  });
  it('keeps exhibits separate on the same round and skips paused rounds', async () => {
    const { park, feed, latest, tx } = publicFeeding();
    park.buildings.push(building('east', 'habitat-grassland', 14, 8));
    park.dinosaurs.push({ ...dinosaur('east-para'), positionX: 15 });
    await feed(AT);
    await feed(AT, park.dinosaurs[1]);
    await feed(AT);
    expect(latest().history!.map((h) => [h.home, h.samples.length])).toEqual([
      ['east', 1],
      ['grass', 1],
    ]);
    Object.assign(park, { growthJournal: { policy: { active: [37], paused: true } } });
    await feed(AT + 1);
    expect(tx.storyFlag.upsert).toHaveBeenCalledTimes(2);
  });
  it('logs real feeds without a bowl choice outside the comparable denominator', async () => {
    const { park, feed, latest, details } = publicFeeding();
    for (const [x, y] of [
      [8, 9],
      [9, 8],
      [9, 10],
      [10, 9],
    ])
      park.dinosaurs.push({ ...dinosaur(x + '-' + y), positionX: x, positionY: y });
    await feed(AT);
    expect(latest().candidates).toBe(0);
    expect(latest().bowl).toBeUndefined();
    expect(await details()).toContain('급식 1회 · 비교 가능 0회');
    expect(await details()).not.toContain('undefined');
  });
  it('explains recurring protected feeds only for the same exhibit and prioritizes urgent food over placement advice', async () => {
    const { ctx, park, feed, latest, details } = publicFeeding();
    park.dinosaurs = [dinosaur('solo', 'edmontosaurus')];
    await feed(AT);
    await feed(++ctx.now);
    expect(await details()).not.toContain('보호 전환이 잦아요');
    await feed(++ctx.now);
    expect(latest().sheltered).toBe(true);
    const protectedMeals = await details();
    expect(protectedMeals).toContain('비교 가능 3회 중 조용한 자리로 보호 전환 3회');
    expect(protectedMeals.match(/보호 전환이 잦아요/g)).toHaveLength(1);
    park.dinosaurs[0].hunger = 99;
    expect(await details()).toContain('32·48');
    expect(await details()).not.toContain('09에서 동료');
    park.dinosaurs[0].hunger = 0;
    park.buildings[0].habitatTiles = [{ x: 3, y: 0 }];
    expect(await details()).not.toContain('보호 전환이 잦아요');
    await feed(++ctx.now);
    expect(latest().history![0].samples).toHaveLength(1);
  });
  it('keeps one protection hint until three consecutive clear choices, excluding unobserved welfare and older feeds', () => {
    const history: NonNullable<MealRecord['history']>[number] = {
      home: 'grass',
      layout: 'one',
      samples: [],
    };
    const add = (choice: (typeof history.samples)[number]['choice']) => {
      const at = AT + history.samples.length;
      history.samples.push({ at, animal: 'a', choice, observable: false });
      return reviewMeals(history, at);
    };
    add('protected');
    expect(add('protected').advisory).toBe(false);
    expect(add('none').advisory).toBe(false);
    expect(add('public').advisory).toBe(true);
    expect(add('protected')).toMatchObject({
      total: 5,
      comparable: 4,
      protectedCount: 3,
      advisory: true,
    });
    expect(add('unknown').unknown).toBe(1);
    add('public');
    expect(add('public').advisory).toBe(true);
    expect(add('public').advisory).toBe(false);
    expect(reviewMeals(history, AT + 86400000 * 8)).toMatchObject({
      total: 0,
      comparable: 0,
      advisory: false,
    });
  });
  it('breaks ties with the target only among eligible eggs of equal incubation time', async () => {
    const { ctx, park, tx } = context();
    park.dinosaurs = [];
    const egg = (speciesId: string, hatchSeconds: number) => ({
      id: speciesId,
      speciesId,
      readyToStart: true,
      completed: false,
      sourceDriveId: speciesId,
      sourceDrive: { reward: { speciesId, hatchSeconds } },
    });
    const read = async (seconds: number) => {
      tx.hatchingQueue.findMany.mockResolvedValue([
        egg('parasaurolophus', 120),
        egg('iguanodon', seconds),
      ]);
      const rows = (await carePolicies(ctx)).rows;
      return [10, 15].map((id) => rows.find((r) => r.id === id)?.target);
    };
    expect(await read(120)).toEqual(['parasaurolophus', 'parasaurolophus']);
    ctx.target = 'iguanodon';
    expect(await read(120)).toEqual(['iguanodon', 'iguanodon']);
    expect(await read(240)).toEqual(['parasaurolophus', 'parasaurolophus']);
    Object.assign(park, { dinosaurCollections: [{ speciesId: 'iguanodon' }] });
    expect(await read(120)).toEqual(['parasaurolophus', 'iguanodon']);
    ctx.target = 'nothosaurus';
    tx.hatchingQueue.findMany.mockResolvedValue([
      egg('parasaurolophus', 120),
      egg('nothosaurus', 120),
    ]);
    const { rows } = await carePolicies(ctx);
    expect(rows.find((r) => r.id === 15)?.target).toBe('parasaurolophus');
  });
  it('does not propose two eggs for a single reserved slot or send a second expedition for a held egg', async () => {
    const { ctx, tx } = context();
    Object.assign(ctx, { target: 'iguanodon', second: 'nothosaurus' });
    const egg = {
      id: 'first',
      speciesId: 'iguanodon',
      readyToStart: true,
      completed: false,
      sourceExplorationId: 'first',
    };
    Object.assign(tx, { exploration: { findMany: async () => [] } });
    tx.hatchingQueue.findMany.mockResolvedValue([egg, { ...egg, id: 'busy', readyToStart: false }]);
    let rows = (await carePolicies(ctx)).rows;
    expect(rows.find((r) => r.id === 10)?.status).toBe('waiting');
    tx.hatchingQueue.findMany.mockResolvedValue([egg]);
    rows = (await carePolicies(ctx)).rows;
    expect(rows.find((r) => r.id === 10)?.target).toBe('first');
    expect(rows.find((r) => r.id === 49)?.metrics?.join(' ')).toContain('보유 알');
  });
  it('evaluates eligible survey probabilities and respects fuel and funds without drawing a reward', () => {
    const now = new Date(AT);
    const state = {
      park: {
        level: 50,
        user: { greatFigures: [] },
        firstSynthesis: { claimedAt: now, exhibitedAt: now },
        scouts: [
          {
            id: 'scout',
            parkId: 'park',
            slot: 1,
            experience: 15,
            searchLevel: 1,
            trainingEndsAt: null,
            hiredAt: now,
          },
        ],
      },
      firstIguanodonRecorded: true,
      labLevel: 25,
      platformReady: true,
      legacyBlocked: false,
      claimed: new Set(),
      claimedDrives: new Set(),
      registered: new Set(),
      owned: new Set(),
      flags: new Set(),
      eggs: [],
      assignments: [],
      research: new Map([
        ['gene-uncommon-carnivore', 1],
        ['exp-deep-expedition', 3],
      ]),
      currency: { userId: 'u', gold: 10000, explorationEnergy: 30, energyLastRechargedAt: now },
    } as unknown as ScoutWorld;
    const routes = compareSurveys(state, now, new Set(['plesiosaurus']));
    expect(eggRoutes(routes, (s) => s === 'plesiosaurus')[0].p).toBe(10000);
    expect(routes.every((r) => r.odds.reduce((n, c) => n + c.basisPoints, 0) <= 10000)).toBe(true);
    const material = routes.find((r) => r.materials.length)?.materials[0];
    expect(material).toBeDefined();
    expect(materialRoutes(routes, { ...material!, amount: 1 })[0].expected).toBe(1);
    state.currency.explorationEnergy = 0;
    expect(compareSurveys(state, now, new Set()).every((r) => !r.fuel)).toBe(true);
    state.currency.gold = 0;
    expect(compareSurveys(state, now, new Set()).every((r) => !r.gold)).toBe(true);
  });
  it('tracks unattended urgent feeding across environments', async () => {
    const { ctx, park } = context();
    ctx.gold = 0;
    park.dinosaurs[0].hunger = 100;
    park.buildings.push(building('pool', 'habitat-marine-aquarium', 2, 2));
    park.dinosaurs.push({
      ...dinosaur('swimmer', 'nothosaurus'),
      positionX: 3,
      positionY: 3,
      hunger: 99,
    });
    const rows = (await carePolicies(ctx)).rows;
    expect(rows.find((r) => r.id === 32)?.status).toBe('urgent');
    expect(rows.find((r) => r.id === 48)?.status).toBe('ready');
    expect(rows.find((r) => r.id === 46)?.summary).toContain('주의 2마리');
    ctx.gold = 100;
    const manageable = (await carePolicies(ctx)).rows.find((r) => r.id === 32)!;
    expect(manageable.status).toBe('ready');
    expect(manageable.summary).toContain('허기');
    expect(manageable.metrics).toContain('12시간 내 예정 순회 없음');
  });
});
