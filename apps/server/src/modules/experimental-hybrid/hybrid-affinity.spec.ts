import {
  getDinosaurById,
  getExperimentalHybridDesign,
  hybridGuidanceOdds,
  rollHybridAffinity,
} from '@dino-park/game-data';
import { MaterialQuality, Rarity } from '@dino-park/shared';

describe('dominant environment after a successful synthesis', () => {
  const design = (a: string, b: string) =>
    getExperimentalHybridDesign(
      getDinosaurById(a)!,
      getDinosaurById(b)!,
      'balanced',
      Rarity.EPIC,
      false,
    )!.species;
  const mixed = design('dimorphodon', 'nothosaurus');
  const high = { environment: 'water', quality: MaterialQuality.HIGH } as const;
  it.each([
    [1, 1, 0, 60],
    [2, 1, 1, 62],
    [4, 2, 4, 63],
    [5, 2, 5, 65],
    [5, 5, 9, 66],
    [25, 25, 10, 67],
  ])('parent levels %i and %i, geneticist %i, total %i', (a, b, g, expected) => {
    const experience = { parentLevels: [a, b] as const, geneticistLevel: g };
    const middle = { ...high, quality: MaterialQuality.MIDDLE };
    expect(hybridGuidanceOdds(mixed, middle, 5, new Map(), experience)?.chance).toBe(expected);
    const completed = new Map([['gene-analysis', 3]]);
    expect(hybridGuidanceOdds(mixed, middle, 15, completed, experience)?.chance).toBe(
      expected + 10,
    );
    expect(hybridGuidanceOdds(mixed, high, 15, completed, experience)).toMatchObject({
      chance: 80,
      parentBonus: 0,
      figureBonus: 0,
    });
    expect(hybridGuidanceOdds(mixed, undefined, 15, completed, experience)).toBeUndefined();
  });
  it.each([
    [5, 2, MaterialQuality.MIDDLE, 60],
    [6, 2, MaterialQuality.HIGH, 70],
    [7, 2, MaterialQuality.MIDDLE, 61],
    [10, 3, MaterialQuality.HIGH, 77],
    [15, 3, MaterialQuality.MIDDLE, 70],
    [25, 3, MaterialQuality.HIGH, 80],
  ] as const)(
    'lab %i, analysis %i, quality %i gives %i%% conditional odds',
    (lab, analysis, quality, expected) => {
      const odds = hybridGuidanceOdds(
        mixed,
        { ...high, quality },
        lab,
        new Map([['gene-analysis', analysis]]),
      );
      expect(odds?.chance).toBe(expected);
      const shares = new Map<number, number>();
      for (let i = 0; i < 100; i++) {
        for (let j = 0; j < 4; j++) {
          const draws = [i / 100, j / 4];
          const share = rollHybridAffinity(mixed, () => draws.shift()!, odds)!;
          expect(share.flight! + share.water!).toBe(100);
          shares.set(share.water!, 1 + (shares.get(share.water!) ?? 0));
        }
      }
      expect([60, 70, 80, 90].map((x) => shares.get(x))).toEqual(Array(4).fill(expected));
      expect([10, 20, 30, 40].map((x) => shares.get(x))).toEqual(Array(4).fill(100 - expected));
    },
  );
  it('keeps an unguided split even at maximum research and rejects unrelated guidance', () => {
    const research = new Map([['gene-analysis', 3]]);
    expect(hybridGuidanceOdds(mixed, undefined, 25, research)).toBeUndefined();
    expect(
      hybridGuidanceOdds(mixed, { ...high, environment: 'land' }, 25, research),
    ).toBeUndefined();
    expect(rollHybridAffinity(mixed, () => 0.4999)!.flight).toBeGreaterThan(50);
    expect(rollHybridAffinity(mixed, () => 0.5)!.water).toBeGreaterThan(50);
    const sea = design('ichthyosaurus', 'nothosaurus');
    expect(hybridGuidanceOdds(sea, high, 25, research)).toBeUndefined();
    const draw = jest.fn();
    expect(rollHybridAffinity(sea, draw)).toBeUndefined();
    expect(draw).not.toHaveBeenCalled();
  });
});
