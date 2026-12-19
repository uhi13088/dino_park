import {
  EARLY_SYNTHESIS_SAFETY_FLAG,
  MaterialQuality,
  PARK_LEADER_IDS,
  Rarity,
  ResearchMaterial,
  type ExperimentalHybridQuote,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { getStorageLimits } from '../economy/park-storage-limits';
import {
  advanceSurvey,
  createSurvey,
  paySurveyRefunds,
  surveyEstimate,
  surveyStatus,
} from './hybrid-survey';
import type { ScoutWorld } from './scout-world';
const start = new Date('2026-12-14T00:00:00Z');
const after = (minutes: number) => new Date(start.getTime() + minutes * 60000);
const { DNA, CULTURE, CATALYST } = ResearchMaterial;
function fixture() {
  const w = {
    park: {
      id: 'p',
      userId: 'u',
      level: 25,
      leaderId: null,
      firstSynthesis: { claimedAt: start, exhibitedAt: start },
      scouts: [{ id: 's', experience: 0 }],
      hybridSurveys: [],
    },
    currency: { gold: 10000 },
    assignments: [],
    eggs: [],
    claimed: new Set(['dna1', 'dna2', 'culture', 'catalyst', 'trike', 'stego']),
    claimedDrives: new Set(),
    registered: new Set(['iguanodon']),
    owned: new Set(['iguanodon']),
    flags: new Set([EARLY_SYNTHESIS_SAFETY_FLAG]),
    platformReady: true,
    labLevel: 5,
    research: new Map(),
  } as unknown as ScoutWorld;
  const quote = {
    selection: { parentIds: ['a', 'b'], focus: 'balanced', tier: Rarity.EPIC },
    gold: 6000,
    ingredients: [DNA, CULTURE, CATALYST].map((material, i) => ({
      material,
      amount: [20, 2, 1][i],
      quality: MaterialQuality.MIDDLE,
      available: 0,
    })),
  } as ExperimentalHybridQuote;
  const stock: { material: ResearchMaterial; amount: number }[] = [];
  let sequence = 0;
  const tx = {
    currency: {
      update: jest.fn(async ({ data }) => ({
        gold: (w.currency.gold += data.gold.increment ?? -data.gold.decrement),
      })),
    },
    transaction: { create: jest.fn() },
    building: { findMany: async () => [] },
    parkTechnologyResearch: { findMany: async () => [] },
    hybridSurveyPlan: {
      create: async ({ data }: { data: object }) => ({ id: 'plan', refund: 0, ...data }),
      update: jest.fn(async ({ data }) => {
        const p = w.park.hybridSurveys[0];
        if (data.refund?.decrement) p.refund -= data.refund.decrement;
        else Object.assign(p, data);
      }),
    },
    scoutAssignment: {
      create: async ({ data }: { data: object }) => ({ id: 'a' + sequence++, ...data }),
      update: jest.fn(),
    },
    resourceInventory: { findMany: async () => stock },
  } as unknown as Prisma.TransactionClient;
  const preview = () => surveyEstimate(w, quote, 's');
  const order = (signature = preview().signature) =>
    createSurvey(tx, w, start, quote, 's', 'order', signature);
  return { w, quote, tx, stock, preview, order };
}

describe('one experimental hybrid material survey', () => {
  it('binds guidance to the survey selection while keeping mutation cells out of basic trips', async () => {
    const { preview, order, quote, w } = fixture();
    const original = preview();
    quote.selection.guidance = { environment: 'flight', quality: MaterialQuality.MIDDLE };
    const guided = preview();
    expect(guided.trips).toEqual(original.trips);
    expect(guided.signature).not.toEqual(original.signature);
    quote.selection.guidance.environment = 'water';
    await expect(order(guided.signature)).rejects.toThrow('견적');
    await order();
    expect(surveyStatus(w, start).hybridSurvey?.selection.guidance).toEqual(
      quote.selection.guidance,
    );
    const cellsOnly = fixture();
    cellsOnly.quote.ingredients = [
      { ...quote.ingredients[0], material: ResearchMaterial.MUTATION_CELL, amount: 1 },
    ];
    expect(cellsOnly.preview()).toMatchObject({
      trips: [],
      blockedReason: expect.stringContaining('변이 분화구'),
    });
  });

  it('rejects a material survey while the selected scout is in training', async () => {
    const { w, preview, order } = fixture();
    w.park.scouts[0].trainingEndsAt = new Date(start.getTime() + 60000);
    expect(preview().blockedReason).toContain('훈련');
    await expect(order()).rejects.toThrow('훈련');
  });
  it.each([...PARK_LEADER_IDS])('uses real repeat terms and caps even with %s', (leader) => {
    const { w, quote, preview } = fixture();
    w.park.leaderId = leader;
    const estimated = preview();
    expect(estimated.blockedReason).toBeUndefined();
    expect(estimated.trips).toHaveLength(7);
    expect(estimated.seconds).toBe(leader === 'leo' ? 13_230 : 245 * 60);
    expect(estimated.gold).toBe(estimated.trips.reduce((n, t) => n + t.gold, 0));
    if (leader !== 'leo') expect(estimated.gold).toBe(1900);
    quote.ingredients[0].amount = 24;
    expect(preview().trips).toHaveLength(7);
    expect(preview().remaining).toHaveLength(1);
  });
  it.each([1, 2, 3])(
    'keeps DNA surveys available with precision collection Lv.%i',
    async (rank) => {
      const { w, quote, tx, preview, order } = fixture();
      w.labLevel = 15;
      w.research.set('exp-collection', rank);
      quote.ingredients = [quote.ingredients[0]];
      const plan = preview();
      expect(plan.blockedReason).toBeUndefined();
      expect(plan.trips.map((trip) => trip.amount)).toEqual([4, 4, 4, 4, 4]);
      expect(plan.remaining).toEqual([]);
      await order();
      await advanceSurvey(tx, w, after(300));
      expect(w.assignments).toHaveLength(5);
      for (const report of w.assignments) {
        expect(report.reward).toEqual({
          type: 'materials',
          items: [
            { material: DNA, quality: MaterialQuality.MIDDLE, amount: 4 },
            { material: DNA, quality: MaterialQuality.LOW, amount: rank },
          ],
        });
      }
    },
  );
  it('reprices the missing amount after failure and rejects stale confirmation', async () => {
    const { quote, preview, order, w } = fixture();
    const before = preview();
    quote.ingredients[0].available = 16;
    quote.ingredients[1].available = 1;
    expect(preview()).toMatchObject({ gold: 900, seconds: 85 * 60 });
    await expect(order(before.signature)).rejects.toThrow('견적');
    expect(w.currency.gold).toBe(10000);
  });
  it('does not take first rewards, a busy scout, relief credit or an unaffordable order', () => {
    const { w, preview } = fixture();
    w.currency.gold = 1899;
    expect(preview().blockedReason).toContain('준비비');
    w.currency.gold = 1900;
    w.park.recoveryOpening = { dinosaurId: 'd', habitatId: null, startedAt: 100 };
    expect(preview().blockedReason).toContain('일반 운영');
    w.park.recoveryOpening = null;
    w.assignments.push({ scoutId: 's', reservedSlot: 's' } as ScoutWorld['assignments'][number]);
    expect(preview().blockedReason).toContain('보고서');
    w.assignments.length = 0;
    w.claimed.clear();
    expect(preview().trips).toHaveLength(0);
  });
  it('continues through logout and only closes after all reports are received', async () => {
    const { w, order, tx } = fixture();
    await order();
    await advanceSurvey(tx, w, after(300));
    expect(surveyStatus(w, after(300)).hybridSurvey).toMatchObject({
      started: 7,
      ready: 7,
      reserved: 0,
      endsAt: after(245).toISOString(),
    });
    expect(await advanceSurvey(tx, w, after(301))).toBe(false);
    expect(w.assignments).toHaveLength(7);
    w.assignments.length = 0;
    await advanceSurvey(tx, w, after(302));
    expect(surveyStatus(w, after(302)).hybridSurvey).toBeUndefined();
    expect(w.currency.gold).toBe(8100);
  });
  it('cancels only unstarted trips and returns overflow once when there is room', async () => {
    const { w, order, tx } = fixture();
    await order();
    await advanceSurvey(tx, w, after(41));
    await advanceSurvey(tx, w, after(41), 'plan');
    await advanceSurvey(tx, w, after(41), 'plan');
    expect(surveyStatus(w, after(41))).toMatchObject({
      surveyRefund: 1400,
      hybridSurvey: { started: 2, ready: 1, reserved: 0, skipped: 5 },
    });
    const cap = getStorageLimits([]).goldCapacity;
    w.currency.gold = cap - 50;
    await paySurveyRefunds(tx, w, after(41));
    expect(w.currency.gold).toBe(cap);
    expect(surveyStatus(w, after(41)).surveyRefund).toBe(1350);
    expect(await paySurveyRefunds(tx, w, after(41))).toBe(false);
    w.currency.gold -= 1350;
    await paySurveyRefunds(tx, w, after(42));
    expect(w.currency.gold).toBe(cap);
    expect(await paySurveyRefunds(tx, w, after(43))).toBe(false);
  });
  it('skips only the covered material when stock arrives and does not charge for it', async () => {
    const { w, order, tx, stock } = fixture();
    await order();
    stock.push({ material: DNA, amount: 16 });
    await advanceSurvey(tx, w, after(300));
    expect(surveyStatus(w, after(300))).toMatchObject({
      surveyRefund: 1000,
      hybridSurvey: { started: 3, ready: 3, reserved: 0, skipped: 4 },
    });
    await paySurveyRefunds(tx, w, after(300));
    expect(w.currency.gold).toBe(9100);
  });
  it('continues an approved trip plan when new survey purchases are disabled', async () => {
    const prior = process.env.HYBRID_SURVEY_ENABLED;
    const { tx, order, w } = fixture();
    await order();
    try {
      process.env.HYBRID_SURVEY_ENABLED = 'false';
      expect(fixture().preview().blockedReason).toContain('개별 조사');
      await advanceSurvey(tx, w, after(300));
      expect(surveyStatus(w, after(300)).hybridSurvey?.ready).toBe(7);
    } finally {
      if (prior === undefined) delete process.env.HYBRID_SURVEY_ENABLED;
      else process.env.HYBRID_SURVEY_ENABLED = prior;
    }
  });
  it('stops unstarted trips on entering recovery and preserves the first report', async () => {
    const { tx, order, w } = fixture();
    await order();
    w.park.recoveryOpening = { dinosaurId: 'd', habitatId: null, startedAt: after(5).getTime() };
    await advanceSurvey(tx, w, after(6));
    expect(surveyStatus(w, after(41))).toMatchObject({
      surveyRefund: 1650,
      hybridSurvey: { started: 1, ready: 1, reserved: 0, skipped: 6 },
    });
  });
  it('keeps the accepted schedule on promotion and cannot exceed the original shortage', async () => {
    const { tx, order, w, quote, stock } = fixture();
    quote.ingredients[0].available = 12;
    stock.push({ material: DNA, amount: 12 });
    await order();
    stock[0].amount = 0;
    w.park.level++;
    w.park.scouts[0].experience = 15;
    await advanceSurvey(tx, w, after(200));
    expect(surveyStatus(w, after(200)).hybridSurvey).toMatchObject({
      started: 4,
      ready: 4,
      endsAt: after(125).toISOString(),
      prepaid: 1150,
    });
  });
  it('counts claimed materials in stock only once and never schedules stabilizer or high grade jobs', async () => {
    const { tx, order, w, quote, stock } = fixture();
    quote.ingredients[1].quality = MaterialQuality.HIGH;
    quote.ingredients[2].material = ResearchMaterial.STABILIZER;
    await order();
    await advanceSurvey(tx, w, after(41));
    w.assignments.shift();
    stock.push({ material: DNA, amount: 4 });
    await advanceSurvey(tx, w, after(300));
    expect(surveyStatus(w, after(300))).toMatchObject({
      surveyRefund: 0,
      hybridSurvey: { total: 5, started: 5, ready: 4, skipped: 0 },
    });
  });
});
