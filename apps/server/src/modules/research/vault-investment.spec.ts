import { RESEARCH_LAB_ID } from '@dino-park/game-data';
import { vaultInvestment } from './vault-investment';

function setup() {
  const lab = { typeId: RESEARCH_LAB_ID, status: 'ACTIVE', level: 5 };
  const world = {
    park: { level: 42, buildings: [lab], firstSynthesis: { claimedAt: new Date() } },
    context: {
      labLevel: 5,
      completed: new Map([
        ['ops-engineering', 1],
        ['ops-entry', 2],
        ['ops-flow', 1],
      ]),
    },
  };
  const next = {
    level: 6,
    costs: { gold: 18000, wood: 200, stone: 100, metal: 10 },
    unavailableReason: '',
  };
  const technology = {
    id: 'ops-flow',
    connected: true,
    prerequisites: [],
    next: { level: 2, labLevel: 10, unavailableReason: '연구소 Lv.10 필요' },
  };
  const state = {
    gold: 43750,
    goldCapacity: 43750,
    stock: { wood: 500, stone: 500, metal: 300 },
    capacityPerMaterial: 600,
    queue: { jobs: [] },
    facilities: [{ typeId: lab.typeId, building: lab, next }],
    technologies: [technology],
  };
  const advise = (orders: unknown[] = []) =>
    vaultInvestment(
      state as unknown as Parameters<typeof vaultInvestment>[0],
      world as unknown as Parameters<typeof vaultInvestment>[1],
      orders as Parameters<typeof vaultInvestment>[2],
    );
  return { advise, next, lab, state, world };
}
function protect(key: string, gold: number) {
  return {
    status: 'pending',
    cost: 300,
    allowance: 100,
    goal: {
      key,
      title: '목표',
      gold,
      wood: key.startsWith('facility:') ? 200 : 2,
      stone: key.startsWith('facility:') ? 100 : 5,
    },
  };
}
describe('admission investment', () => {
  it('quotes the first available prerequisite using actual costs and no mutation', () => {
    const { advise, state, next } = setup();
    expect(advise()).toMatchObject({
      kind: 'facility',
      id: RESEARCH_LAB_ID,
      cost: 18000,
      remaining: 25750,
      protected: false,
    });
    next.costs.gold = 17000;
    expect(advise()?.remaining).toBe(26750);
    expect(state.gold).toBe(43750);
  });
  it('respects active work, blocked resources and unavailable builders', () => {
    const { advise, next, lab } = setup();
    for (const reason of ['목재 부족', '진행 중인 공사를 먼저 마쳐주세요.']) {
      next.unavailableReason = reason;
      expect(advise()).toBeUndefined();
    }
    next.unavailableReason = '';
    lab.status = 'UPGRADING';
    expect(advise()).toBeUndefined();
  });
  it('avoids spending protected gold and materials or diverting a hybrid goal', () => {
    const { advise, state } = setup();
    const key = 'tech:ops-flow:2';
    expect(advise([protect(key, 30000)])?.kind).toBe('wait');
    expect(advise([protect(key, 2500)])).toMatchObject({ protected: true, kind: 'facility' });
    state.stock.wood = 201;
    expect(advise([protect(key, 2500)])?.kind).toBe('wait');
    const hybrid = 'hybrid:one:two:balanced:epic';
    expect(advise([protect(hybrid, 6000)])).toMatchObject({
      protected: true,
      kind: 'hybrid',
      id: hybrid,
    });
  });
  it('does not use stale protected quotes or completed targets', () => {
    const { advise } = setup();
    expect(advise([protect('facility:' + RESEARCH_LAB_ID + ':6', 18000)])?.kind).toBe('facility');
    for (const order of [
      protect('facility:' + RESEARCH_LAB_ID + ':6', 17500),
      protect('facility:' + RESEARCH_LAB_ID + ':5', 12000),
    ])
      expect(advise([order])?.kind).toBe('wait');
  });
});
