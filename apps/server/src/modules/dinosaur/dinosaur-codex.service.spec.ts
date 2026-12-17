import { NotFoundException } from '@nestjs/common';
import { DinosaurOrigin, MaterialQuality, Rarity, ResearchMaterial } from '@dino-park/shared';
import {
  DINOSAUR_DATA,
  FREE_SURVEY_SPOTS,
  SYNTHESIS_RECIPES,
  getDinosaurById,
  getExperimentalHybridDesign,
} from '@dino-park/game-data';
import { PrismaService } from '../../prisma/prisma.service';
import { DinosaurCodexService } from './dinosaur-codex.service';

function setup() {
  const firstDate = new Date('2026-01-01T00:00:00Z');
  const laterDate = new Date('2026-02-01T00:00:00Z');
  const registered = new Map([['iguanodon', firstDate]]);
  const tx = {
    park: { findUnique: jest.fn().mockResolvedValue({ id: 'park-1' }) },
    hatchingQueue: { findMany: jest.fn().mockResolvedValue([]) },
    experimentalHybridLineage: { findMany: jest.fn().mockResolvedValue([]) },
    dinosaur: {
      findMany: jest.fn().mockResolvedValue([
        { speciesId: 'parasaurolophus', createdAt: firstDate },
        { speciesId: 'parasaurolophus', createdAt: laterDate },
        { speciesId: 'unknown-old-species', createdAt: laterDate },
      ]),
    },
    dinosaurCollection: {
      createMany: jest.fn().mockImplementation(({ data }) => {
        for (const item of data as { speciesId: string; firstCollectedAt: Date }[]) {
          if (!registered.has(item.speciesId))
            registered.set(item.speciesId, item.firstCollectedAt);
        }
        return { count: data.length };
      }),
      findMany: jest
        .fn()
        .mockImplementation(() =>
          [...registered].map(([speciesId, firstCollectedAt]) => ({ speciesId, firstCollectedAt })),
        ),
    },
  };
  const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
  return {
    service: new DinosaurCodexService(prisma as unknown as PrismaService),
    tx,
    registered,
    firstDate,
  };
}

describe('dinosaur codex', () => {
  it('shows both real facilities and their levels without counting a new natural species', async () => {
    const { service, tx, registered, firstDate } = setup();
    const design = getExperimentalHybridDesign(
      getDinosaurById('quetzalcoatlus')!,
      getDinosaurById('mosasaurus')!,
      'balanced',
      Rarity.EPIC,
      true,
    )!;
    const id = 'hybrid-mixed';
    registered.set(id, firstDate);
    tx.experimentalHybridLineage.findMany.mockResolvedValue([
      {
        id,
        species: { ...design.species, id },
        focus: design.focus,
        parentSpeciesIds: design.parentSpeciesIds,
        artworkWidth: design.artworkWidth,
        artworkState: 'ready',
      },
    ]);
    const result = await service.getByUserId('user-1');
    expect(result.entries.find((entry) => entry.speciesId === id)).toMatchObject({
      experimental: true,
      origin: DinosaurOrigin.HYBRID,
      habitatNames: expect.arrayContaining(['해양관 Lv.15 이상', '익룡 돔 Lv.15 이상']),
      recipe: { parentSpeciesIds: design.parentSpeciesIds },
    });
    expect(result.summary.discoveredNaturalSpecies).toBe(2);
  });

  it('retains a collected experimental lineage and its recipe after release', async () => {
    const { service, tx, registered, firstDate } = setup();
    const design = getExperimentalHybridDesign(
      getDinosaurById('iguanodon')!,
      getDinosaurById('triceratops')!,
      'sprint',
      Rarity.EPIC,
      true,
    )!;
    const id = 'hybrid-test-lineage';
    registered.set(id, firstDate);
    tx.experimentalHybridLineage.findMany.mockResolvedValue([
      {
        id,
        species: { ...design.species, id },
        focus: design.focus,
        parentSpeciesIds: design.parentSpeciesIds,
        artworkWidth: design.artworkWidth,
        artworkState: 'ready',
      },
    ]);
    const result = await service.getByUserId('user-1');
    expect(result.entries.find((entry) => entry.speciesId === id)).toMatchObject({
      experimental: true,
      imageUrl: '/api/experimental-hybrids/art/' + id,
      recipe: { goldCost: 4000, ingredients: design.cost.ingredients },
      collection: {
        discovered: true,
        collected: true,
        ownedCount: 0,
        firstCollectedAt: firstDate.toISOString(),
      },
    });
    expect(result.entries).toHaveLength(DINOSAUR_DATA.length + 1);
    expect(result.summary).toMatchObject({
      totalSpecies: DINOSAUR_DATA.length,
      collectedSpecies: 2,
    });
  });
  it('counts an egg once at discovery and registers it only on hatch collection', async () => {
    const { service, tx, registered, firstDate } = setup();
    registered.set('parasaurolophus-lux', firstDate);
    registered.set('stegoceratops', firstDate);
    tx.hatchingQueue.findMany.mockResolvedValue([
      { speciesId: 'helicoprion' },
      { speciesId: 'helicoprion' },
      { speciesId: 'iguanodon' },
    ]);
    const pending = await service.getByUserId('user-1');
    expect(tx.hatchingQueue.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', completed: false, speciesId: { not: null } },
      select: { speciesId: true },
    });
    expect(pending.entries.find((d) => d.speciesId === 'helicoprion')?.collection).toEqual({
      discovered: true,
      collected: false,
      firstCollectedAt: null,
      ownedCount: 0,
    });
    expect(pending.entries.find((d) => d.speciesId === 'ichthyotitan')?.collection).toMatchObject({
      discovered: false,
      collected: false,
    });
    expect(registered.has('helicoprion')).toBe(false);
    expect(pending.summary).toMatchObject({
      discoveredNaturalSpecies: 3,
      collectedNaturalSpecies: 2,
      collectedSpecies: 4,
    });

    // The hatch receipt survives release, even when there is no egg or living individual.
    tx.hatchingQueue.findMany.mockResolvedValue([]);
    registered.set('helicoprion', firstDate);
    const collected = await service.getByUserId('user-1');
    expect(collected.entries.find((d) => d.speciesId === 'helicoprion')?.collection).toEqual({
      discovered: true,
      collected: true,
      firstCollectedAt: firstDate.toISOString(),
      ownedCount: 0,
    });
    expect(collected.summary).toMatchObject({
      discoveredNaturalSpecies: 3,
      collectedNaturalSpecies: 3,
      collectedSpecies: 5,
    });
  });
  it('lists all 200 survey species once and keeps all 15 variants and hybrids separate', async () => {
    const { service } = setup();
    const { entries } = await service.getByUserId('user-1');
    const natural = entries.filter((entry) => entry.origin === DinosaurOrigin.NATURAL);
    const outcomes = FREE_SURVEY_SPOTS.flatMap((spot) => spot.candidates.map((c) => c.speciesId));
    expect(entries).toHaveLength(215);
    expect(natural).toHaveLength(200);
    expect(new Set(natural.map((entry) => entry.speciesId))).toEqual(new Set(outcomes));
    const additions = natural.filter((entry) => entry.acquisition.title === '자유 조사 · 알 부화');
    expect(additions).toHaveLength(132);
    for (const entry of additions) {
      expect(entry.acquisition.description).toContain('탐색력 Lv.');
      expect(entry.recipe).toBeNull();
      expect(entry.hatchTimeMs).toBeGreaterThan(0);
      expect(entry.habitatNames.length).toBeGreaterThan(0);
    }
    expect(additions.find((d) => d.speciesId === 'helicoprion')?.acquisition.description).toContain(
      '깊은 바다 · 해저 협곡',
    );
  });
  it('counts unique collected species independently of current owned dinosaurs', async () => {
    const { service, tx, firstDate } = setup();
    const result = await service.getByUserId('user-1');
    expect(result.summary).toEqual({
      totalSpecies: DINOSAUR_DATA.length,
      discoveredNaturalSpecies: 2,
      collectedNaturalSpecies: 2,
      collectedSpecies: 2,
      ownedSpecies: 1,
      ownedDinosaurs: 2,
      unlistedOwnedCount: 1,
    });
    expect(
      result.entries.find((entry) => entry.speciesId === 'parasaurolophus')?.collection,
    ).toEqual({
      discovered: true,
      collected: true,
      ownedCount: 2,
      firstCollectedAt: firstDate.toISOString(),
    });
    expect(result.entries.find((entry) => entry.speciesId === 'iguanodon')?.collection).toEqual({
      discovered: true,
      collected: true,
      ownedCount: 0,
      firstCollectedAt: firstDate.toISOString(),
    });
    expect(tx.park.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true },
    });
    expect(tx.dinosaur.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { parkId: 'park-1', isRelief: false } }),
    );
    expect(tx.dinosaurCollection.findMany).toHaveBeenCalledWith({ where: { parkId: 'park-1' } });
  });

  it('backfills existing ownership once and preserves the first date on repeat reads', async () => {
    const { service, tx, registered, firstDate } = setup();
    await service.getByUserId('user-1');
    const size = registered.size;
    await service.getByUserId('user-1');
    expect(registered.size).toBe(size);
    expect(registered.get('parasaurolophus')).toEqual(firstDate);
    expect(tx.dinosaurCollection.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.arrayContaining([
          { parkId: 'park-1', speciesId: 'parasaurolophus', firstCollectedAt: firstDate },
        ]),
      }),
    );
  });

  it('does not query another park or silently show a fabricated empty collection', async () => {
    const { service, tx } = setup();
    tx.park.findUnique.mockResolvedValue(null);
    await expect(service.getByUserId('missing')).rejects.toThrow(NotFoundException);
    expect(tx.dinosaur.findMany).not.toHaveBeenCalled();
  });

  it('limits variants and hybrids to epic or legendary and guarantees the first designated synthesis', async () => {
    const { service } = setup();
    const { entries } = await service.getByUserId('user-1');
    const synthetic = entries.filter((entry) => entry.origin !== DinosaurOrigin.NATURAL);
    expect(synthetic.length).toBeGreaterThan(0);
    for (const entry of synthetic) {
      expect([Rarity.EPIC, Rarity.LEGENDARY]).toContain(entry.rarity);
    }
    for (const speciesId of ['ankylodocus', 'stegoceratops', 'carnoraptor']) {
      expect(entries.find((entry) => entry.speciesId === speciesId)).toMatchObject({
        rarity: Rarity.EPIC,
        origin: DinosaurOrigin.HYBRID,
      });
    }
    expect(entries.find((entry) => entry.speciesId === 'stegoceratops')?.recipe).toMatchObject({
      successRate: 0.5,
      guaranteedAttempt: 5,
      firstSynthesisRule: { successRate: 1, guaranteedAttempt: 1 },
      goldCost: 4000,
      durationMs: 30 * 60 * 1000,
    });
    expect(
      entries.filter((entry) => entry.recipe?.firstSynthesisRule).map((entry) => entry.speciesId),
    ).toEqual(['stegoceratops']);
    expect(entries.find((entry) => entry.speciesId === 'parasaurolophus')).toMatchObject({
      rarity: Rarity.COMMON,
      origin: DinosaurOrigin.NATURAL,
    });
  });

  it('exposes Lux as a variant and the latest legendary recipe with real catalog parents', async () => {
    const { service } = setup();
    const result = await service.getByUserId('user-1');
    const lux = result.entries.find((entry) => entry.speciesId === 'parasaurolophus-lux');
    expect(lux).toMatchObject({
      rarity: Rarity.EPIC,
      origin: DinosaurOrigin.VARIANT,
      recipe: { successRate: 0.5, parentSpeciesIds: ['parasaurolophus'] },
      collection: { collected: false, ownedCount: 0 },
    });
    expect(
      lux?.recipe?.ingredients.find((item) => item.material === ResearchMaterial.MUTATION_CELL),
    ).toMatchObject({ quality: MaterialQuality.MIDDLE, amount: 2 });
    const indominus = result.entries.find((entry) => entry.speciesId === 'indominus-rex');
    expect(indominus).toMatchObject({
      rarity: Rarity.LEGENDARY,
      origin: DinosaurOrigin.HYBRID,
      recipe: {
        successRate: 0.1,
        guaranteedAttempt: 8,
        goldCost: null,
        durationMs: null,
        status: 'draft',
      },
    });
    expect(
      indominus?.recipe?.ingredients.every((item) => item.quality === MaterialQuality.HIGH),
    ).toBe(true);
    expect(new Set(DINOSAUR_DATA.map((species) => species.id)).size).toBe(DINOSAUR_DATA.length);
    for (const recipe of SYNTHESIS_RECIPES) {
      expect(getDinosaurById(recipe.resultSpeciesId)).toBeDefined();
      recipe.parentSpeciesIds.forEach((id) => expect(getDinosaurById(id)).toBeDefined());
      expect(recipe.ingredients.every((item) => [1, 2, 3].includes(item.quality))).toBe(true);
    }
  });
});
