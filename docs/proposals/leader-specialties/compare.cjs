// 서버 모듈만 로드한다. 서버를 기동하거나 DB에 연결하지 않는다.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const dist = path.resolve(
  process.env.DINO_SERVER_DIST || path.join(__dirname, '../../../apps/server/dist'),
);
const load = createRequire(path.join(dist, 'main.js'));
const server = (name) => load('./modules/' + name);
const data = load('@dino-park/game-data');
const shared = load('@dino-park/shared');
const { AT, world, building, dinosaur } = server('park/park-admission.fixtures');
const { currentDinosaurState, restoreAlexMood, admissionSnapshot, admissionDiagnosis } = server(
  'park/park-admission.logic',
);
const { journal, OutcomeLedger } = server('park/park-outcomes');
const { branchRoadGold, shiftGold } = server('park/park-leader-effects');
const { KEEPER_SHIFT } = server('park/park-habitat-enrichment.logic');
const { ICE_CREAM_CLEANER } = server('park/park-ice-cream.logic');
const { ParkRideSettlement } = server('park/park-ride-settlement');
const { productionLotLimit, nadiaBatchSeconds } = server('resources/resources.service');
const { travelTerms } = server('exploration/hybrid-survey');
const { discoveryMission } = server('exploration/scout-discovery');
const { support, shortened } = server('great-figure/figure-support');
const { failureRefunds } = server('experimental-hybrid/experimental-hybrid-records');
const { quoteResearchRank } = server('research/technology-progress');
const hour = 3_600_000;
const level = (leaderId, level = 50) => ({ leaderId, level });
const maxTech = new Map(data.TECHNOLOGY_CATALOG.map((t) => [t.id, t.ranks.length]));

function alex() {
  const p = { ...world(), ...level('alex', 20), leaderSelectedAt: new Date(AT) };
  const para = p.dinosaurs[0];
  para.happiness = 100;
  const care = [null, 'alex'].map((leaderId) =>
    currentDinosaurState(para, AT + 12 * hour, { ...p, leaderId }),
  );
  assert.deepEqual(care, [
    { hunger: 60, happiness: 76 },
    { hunger: 51, happiness: 80 },
  ]);
  const save = journal(null);
  let at = AT;
  function advance(stress, ms) {
    const snap = admissionSnapshot(p, at);
    snap.enrichment.set('grass', { ...snap.enrichment.get('grass'), stress });
    const ledger = new OutcomeLedger(save, p.level, at);
    ledger.begin(p, snap, at, 24, new Set(snap.exhibits.keys()), true);
    at += ms;
    ledger.end(at, at);
    return ledger.recoveredResidents();
  }
  para.happiness = 80;
  assert.deepEqual(advance(20, 1000), []);
  assert.deepEqual(advance(0, hour - 1), []);
  assert.deepEqual(advance(0, 1), ['para']);
  const before = currentDinosaurState(para, at, p).happiness;
  para.careProgress = restoreAlexMood(para, p, at);
  const gain = currentDinosaurState(para, at, p).happiness - before;
  assert.equal(gain, 5);
  advance(20, 1000);
  assert.deepEqual(advance(0, hour), []);
  return { care, gain, keeper: shiftGold(p, 'keeper', KEEPER_SHIFT.gold) };
}

function sora(leaderId) {
  const p = { ...world(), ...level(leaderId, 20) };
  p.buildings[1].level = 2;
  const deck = building('deck', 'visitor-viewing-platform', 10, 11);
  p.buildings.push(deck);
  const first = admissionDiagnosis(admissionSnapshot(p, AT), deck, AT, 24).exhibits[0];
  Object.assign(deck, { positionX: 13, positionY: 8 });
  p.buildings.push(building('hybrid', 'habitat-hybrid-zone', 13, 5));
  for (const [dino, appeal] of [
    [p.dinosaurs[0], 3],
    [dinosaur('stego', 'stegoceratops'), 30],
  ]) {
    Object.assign(dino, {
      happiness: 100,
      competitiveStats: { ...shared.STEGO_BASE_COMPETITIVE_STATS, appeal },
    });
    if (dino.id === 'stego') p.dinosaurs.push({ ...dino, positionX: 13, positionY: 5 });
  }
  const snap = admissionSnapshot(p, AT);
  const ledger = new OutcomeLedger(journal(null), 20, AT);
  const visits = { grass: 0, hybrid: 0 };
  const record = ledger.recordExhibitArrival.bind(ledger);
  ledger.recordExhibitArrival = (id, ...args) => {
    visits[id]++;
    return record(id, ...args);
  };
  ledger.begin(p, snap, AT, 44, new Set(snap.exhibits.keys()), true);
  for (let i = 1; i <= 440; i++)
    ledger.offer(i, AT + Math.round((i * 60000) / snap.visitorsPerMinute), snap.visitSeconds);
  ledger.end(AT + 21 * 60000, AT + 21 * 60000);
  assert.deepEqual(Object.values(visits), leaderId ? [140, 300] : [40, 400]);
  assert.deepEqual(
    [first.viewingCapacity, first.crowdingPercent, first.satisfactionPercent],
    leaderId ? [22, 8, 78] : [20, 17, 75],
  );
  return {
    seats: first.viewingCapacity,
    crowding: first.crowdingPercent,
    satisfaction: first.satisfactionPercent,
    visits,
    cleaner: shiftGold(p, 'cleaner', ICE_CREAM_CLEANER.gold),
  };
}

function leo() {
  const trip = (mission, spotId, experience, previous, parkLevel = 20) =>
    travelTerms(
      { park: level('leo', parkLevel) },
      mission,
      spotId,
      { id: 'scout', experience },
      previous,
    );
  const spot = 'submarine-canyon';
  const first = trip(data.getScoutMission('first-iguanodon-v1'), 'park-meadow', 0, undefined, 2);
  const cross = trip(discoveryMission(spot), spot, 15, 'park-meadow');
  const repeat = trip(discoveryMission(spot, 'helicoprion'), spot, 15, spot);
  assert.deepEqual(
    [first, cross, repeat],
    [
      { seconds: 162, gold: 100 },
      { seconds: 3024, gold: 1840 },
      { seconds: 3802, gold: 2000 },
    ],
  );
  return { first, cross, repeat };
}

// 같은 계통의 성공·실패를 모두 열거한다. 첫 성공 수령 이후에는 등록가로 바꾼다.
function tenAttempts(prices, rule) {
  const total = {
    paths: 0,
    weight: 0,
    successes: 0,
    standard: 0,
    ines: 0,
    least: Infinity,
    most: 0,
  };
  function visit(remaining, failures, wins, standard, ines, weight) {
    if (!remaining) {
      total.paths++;
      total.weight += weight;
      total.successes += weight * wins;
      total.standard += weight * standard;
      total.ines += weight * ines;
      total.least = Math.min(total.least, standard - ines);
      total.most = Math.max(total.most, standard - ines);
      return;
    }
    const chance = failures + 1 >= rule.guaranteedAttempt ? 1 : rule.successRate;
    const cost = wins ? prices.registered : prices.fresh;
    const next = standard + cost.standard;
    const paid = ines + cost.ines;
    visit(remaining - 1, 0, wins + 1, next, paid, weight * chance);
    if (chance < 1) visit(remaining - 1, failures + 1, wins, next, paid, weight * (1 - chance));
  }
  visit(10, 0, 0, 0, 0, 1);
  assert(Math.abs(total.weight - 1) < 1e-10);
  assert.deepEqual(
    [total.paths, Math.round(total.standard), Math.round(total.ines), total.least, total.most],
    [1016, 884450, 866764, 16766, 18138],
  );
  return { ...total, saved: total.standard - total.ines };
}

function ines() {
  const tier = shared.Rarity.LEGENDARY;
  const rule = data.SYNTHESIS_RULES[tier];
  assert.deepEqual([rule.successRate, rule.guaranteedAttempt], [0.1, 8]);
  const team = ['gf-001', 'gf-010'].map((figureId, i) => ({
    figureId,
    level: 10,
    assignedBuildingId: i ? 'lab' : null,
  }));
  const dna = support(team, 'dna');
  assert.equal(dna.percent, 20);
  function price(registered) {
    const { cost } = data.getExperimentalHybridDesign(
      data.getDinosaurById('brachiosaurus'),
      data.getDinosaurById('argentinosaurus'),
      'balanced',
      tier,
      registered,
      maxTech,
      25,
    );
    return {
      standard: cost.gold,
      ines: data.leaderSynthesisGold(cost.gold, 'ines', tier),
      seconds: shortened(cost.durationSeconds, dna),
      input: cost.ingredients,
      refunded: failureRefunds(
        cost.ingredients,
        false,
        data.effectOf(maxTech, 'gene-preservation', 80),
      ),
    };
  }
  const fresh = price(false),
    registered = price(true);
  assert.deepEqual(
    [fresh.standard, fresh.ines, registered.standard, registered.ines],
    [92655, 90802, 82875, 81218],
  );
  assert.deepEqual([fresh.seconds, registered.seconds], [31520, 23640]);
  assert.deepEqual(
    fresh.refunded.map((item) => item.amount),
    [69, 2, 5],
  );
  const tech = data.getTechnology('gene-synthesis-budget');
  const rank = tech.ranks.at(-1);
  const completed = new Map(maxTech).set(tech.id, rank.level - 1);
  const research = [null, 'ines'].map((leaderId) =>
    quoteResearchRank(tech, rank, {
      leaderId,
      parkLevel: 50,
      labLevel: 25,
      firstHero: true,
      completed,
      activeJobs: 0,
      gold: 1e6,
      goldCapacity: 1e6,
      stock: { wood: 10000, stone: 10000, metal: 10000 },
      capacityPerMaterial: 10000,
      study: support(team, 'study'),
    }),
  );
  assert.deepEqual(
    research.map((r) => r.costs.gold),
    [47880, 45486],
  );
  assert.equal(research[0].durationSeconds, research[1].durationSeconds);
  const firstMean = Array.from(
    { length: rule.guaranteedAttempt },
    (_, i) => (1 - rule.successRate) ** i,
  ).reduce((a, b) => a + b, 0);
  return {
    research,
    fresh,
    registered,
    firstMean,
    firstSaved: firstMean * (fresh.standard - fresh.ines),
    ten: tenAttempts({ fresh, registered }, rule),
  };
}

// 한 시간 동안 균등 입장한 손님이 마지막으로 내릴 때까지 서버의 대기·휴식·정산을 사용한다.
function rideHour(level, online, flow, ids) {
  const venues = ids.map((speciesId, i) => ({ id: String(i), speciesId, dinosaurId: speciesId }));
  const rides = new ParkRideSettlement(venues, online ? Infinity : 0);
  rides.setOperatingVenuePrices(
    new Map(venues.map((v) => [v.id, data.getRideSpecies(v.speciesId).ticketGold])),
  );
  const entrants = Math.floor((online ? flow : shared.getOfflineAdmissionRate(flow, level)) * 60);
  let net = 0;
  const settle = (at) => {
    while (rides.nextCheckoutAt() <= at) {
      const tick = rides.nextCheckoutAt();
      net += rides.checkout(tick, Number.MAX_SAFE_INTEGER);
      assert(rides.nextCheckoutAt() > tick);
    }
  };
  const visit = shared.PARK_ADMISSION.visitSeconds;
  for (let i = 0; i < entrants; i++) {
    const at = (hour * i) / entrants;
    settle(at);
    rides.offerToPaidVisitor(i + 1, at, visit);
  }
  settle(hour + visit * 1000);
  return { online, venues: ids.length, entrants, completed: rides.paid.length, net };
}

function mateo() {
  assert.equal(shared.PARK_DINOSAUR_RIDES.interestPercent, 5);
  const net = [10, 15, 20, 25, 30].map(shared.parkRideProceeds);
  assert.deepEqual(net, [6, 9, 11, 12, 13]);
  const species = data.DINOSAUR_DATA.filter((d) => data.getDinosaurOrigin(d) === 'natural');
  const candidates = species.map((d) => data.rideCandidate(d, null, null)).filter(Boolean);
  const pool = [
    species.length,
    candidates.filter((c) => !c.training).length,
    ...[10, 35].map(
      (rank) =>
        candidates.filter((c) => c.training?.unlockLevel === rank && !c.training.reason).length,
    ),
  ];
  assert.deepEqual(pool, [200, 12, 13, 8]);
  const five = [
    'titanosaurus',
    'argentinosaurus',
    'parasaurolophus-lux',
    'brachiosaurus',
    'camarasaurus',
  ];
  const hourly = [true, false].flatMap((on) => [
    rideHour(3, on, 12, ['parasaurolophus']),
    rideHour(50, on, 62, five.slice(0, 1)),
    rideHour(50, on, 62, five),
  ]);
  assert.deepEqual(
    hourly.map((x) => [x.completed, x.net]),
    [
      [36, 216],
      [61, 793],
      [186, 2196],
      [12, 24],
      [15, 65],
      [15, 59],
    ],
  );
  return { net, pool, hourly };
}

function infrastructure() {
  const platform = data.getBuildingById(shared.PARK_ADMISSION.platformTypeId);
  const mira = [
    data.calculateMiraBuildingGold(platform.id, 'mira', platform.baseCost),
    ...[19, 20].map((n) =>
      data.calculateMiraBuildingSeconds(platform.id, level('mira', n), platform.constructionTime),
    ),
  ];
  assert.deepEqual(mira, [1380, 30, 27]);
  const nadia = data.EARLY_PRODUCTION_RECIPES.filter((x) =>
    ['wood', 'stone', 'metal'].includes(x.material),
  ).map((x) => ({
    material: x.material,
    base: x.maxLots * x.batchQuantity,
    capacity: productionLotLimit(x, 0, 'nadia') * x.batchQuantity,
    seconds: [19, 20, 35].map((n) => nadiaBatchSeconds(x, level('nadia', n))),
  }));
  assert.deepEqual(
    nadia.map((x) => [x.base, x.capacity, ...x.seconds]),
    [
      [60, 80, 300, 270, 270],
      [60, 80, 360, 324, 324],
      [30, 40, 600, 600, 540],
    ],
  );
  const road = shared.PARK_BRANCH_ROAD.goldPerTile * 97;
  const lot = 64 * shared.PARK_PARCELS.goldPerTile;
  const yujin = {
    lot: shared.leaderDiscountedAmount(lot, shared.PARK_LEADER_BENEFITS.yujinParcelGoldPercent),
    road: branchRoadGold(level('yujin', 25), road),
    walk: [false, true].map((on) => shared.walkingTime(24, on)),
  };
  assert.deepEqual(yujin, { lot: 14400, road: 18430, walk: [120, 108] });
  return { mira, nadia, yujin };
}

const result = {
  alex: alex(),
  sora: [sora(null), sora('sora')],
  leo: leo(),
  ines: ines(),
  mateo: mateo(),
  ...infrastructure(),
};
if (require.main === module) console.log(JSON.stringify(result, null, 2));
module.exports = result;
