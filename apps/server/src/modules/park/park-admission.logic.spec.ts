import { journal, OutcomeLedger } from './park-outcomes';
import {
  admissionDiagnosis,
  admissionSnapshot,
  authoredRoadReservedTiles,
  currentDinosaurState,
  dinosaurCareBoundaries,
  dinosaurCareCheckpoint,
  entranceExit,
  entranceSides,
  exhibitSafetyIssue,
  footprint,
  parkExhibitRiskPoints,
  redirectExhibitVisitors,
} from './park-admission.logic';
import { BuildingStatus } from '@prisma/client';
import { Rarity, STEGO_BASE_COMPETITIVE_STATS, emptySafariLayout } from '@dino-park/shared';
import {
  getDinosaurById,
  getExperimentalHybridDesign,
  SECURITY_CENTER_TYPE_ID,
} from '@dino-park/game-data';
import { previewHybridExhibit } from '../dinosaur/hybrid-exhibit.logic';
import { describeExhibitPlacement } from './exhibit-placement.logic';
import { starterRecoveryFeedDinosaur } from './park-recovery-feed.logic';
import { redistributedCrowdingImprovements } from './park-growth-operations.logic';

import { AT, building, busyHarborWorld, dinosaur, world } from './park-admission.fixtures';

describe('resident care, guest comfort and facility upkeep', () => {
  it.each([
    [60, 50, 0, 10],
    [80, 25, 10, 5],
    [100, 100, 12, 4],
    [0, 0, 8, 6],
    [100, 0, 20, 0],
  ])(
    'scores hunger %i and mood %i once on the exhibit and both deck previews',
    (hunger, happiness, loss, saving) => {
      const park = world();
      park.level = 10;
      const deck = building('deck', 'visitor-viewing-platform', 11, 10);
      park.buildings.push(deck);
      Object.assign(park.dinosaurs[0], { hunger, happiness });
      const snap = admissionSnapshot(park, AT);
      const { exhibits, platformImpact } = admissionDiagnosis(snap, deck, AT, 8);
      expect(exhibits[0].satisfactionPercent).toBe(80 - loss);
      expect(exhibits[0].carePenaltyPercent ?? 0).toBe(loss);
      expect(exhibits[0].careSavingsPerHour ?? 0).toBe(saving);
      // A deck preview uses projected attendance, not the eight guests currently on site.
      for (const [view, base] of [
        [platformImpact?.before, 80],
        [platformImpact?.after, 85],
      ] as const) {
        expect(view?.satisfactionPercent).toBe(
          Math.round(base - 0.3 * view!.crowdingPercent) - loss,
        );
      }
    },
  );

  it('averages all residents locally, keeps gate and seats fixed, and ignores empty enclosures', () => {
    const park = world();
    park.level = 10;
    park.buildings.push(
      building('west', 'habitat-grassland', 3, 8),
      building('empty', 'habitat-grassland', 3, 3),
    );
    park.dinosaurs.push(
      { ...dinosaur('neighbor'), positionX: 4 },
      { ...dinosaur('herd'), positionX: 10 },
    );
    const well = admissionSnapshot(park, AT);
    Object.assign(park.dinosaurs[0], { hunger: 100, happiness: 0 });
    const mixed = admissionSnapshot(park, AT);
    expect(mixed.carePenalty).toEqual(
      new Map([
        ['grass', 10],
        ['west', 0],
      ]),
    );
    expect(mixed.careSavings).toEqual(
      new Map([
        ['grass', 5],
        ['west', 10],
      ]),
    );
    expect(mixed.hourlyMaintenance - well.hourlyMaintenance).toBeCloseTo(5);
    expect(mixed.gateCapacity).toBe(well.gateCapacity);
    expect(mixed.occupancyCapacity).toBe(well.occupancyCapacity);
    expect(mixed.visitorsPerMinute).toBe(well.visitorsPerMinute);
  });

  it('never changes meadow conditions just for starting a shift', () => {
    const park = world();
    park.level = 10;
    const before = admissionSnapshot(park, AT);
    park.buildings[0].habitatEnrichment = {
      revision: 1,
      owned: [],
      props: [],
      keeper: { startedAt: AT, usesSharedFeed: true },
    };
    const after = admissionSnapshot(park, AT);
    expect(before.enrichment.get('grass')?.stress).toBe(18);
    expect(after.enrichment).toEqual(before.enrichment);
    expect(after.demand).toBe(before.demand);
    expect(after.hourlyMaintenance).toBe(before.hourlyMaintenance);
  });

  it('caps a large facility, without changing early costs or subsidizing a recovery opening', () => {
    const park = world();
    park.level = 9;
    expect(admissionSnapshot(park, AT).hourlyMaintenance).toBe(95);
    park.level = 10;
    park.recoveryOpening = { dinosaurId: 'para', habitatId: 'grass', startedAt: AT };
    const recovery = admissionSnapshot(park, AT);
    expect(recovery.careSavings.size).toBe(0);
    expect(recovery.carePenalty.size).toBe(0);
    park.recoveryOpening = null;
    park.buildings[0].typeId = 'habitat-marine-aquarium';
    park.dinosaurs[0].speciesId = 'ichthyosaurus';
    expect(admissionSnapshot(park, AT).careSavings.get('grass')).toBe(20);
    park.roadLayout = [];
    expect(admissionSnapshot(park, AT).careSavings.size).toBe(0);
  });
});

it('offers starter food only when first care blocks a safe connected Para exhibit', () => {
  const park = world();
  park.isOpen = false;
  park.admissionCareCompleted = false;
  park.dinosaurs[0].hunger = 25;
  park.dinosaurs[0].intimacy = 0;
  expect(starterRecoveryFeedDinosaur(park, AT)?.id).toBe('para');
  expect(
    starterRecoveryFeedDinosaur({ ...park, admissionCareCompleted: true }, AT),
  ).toBeUndefined();
  expect(starterRecoveryFeedDinosaur({ ...park, roadLayout: [] }, AT)).toBeUndefined();
  park.dinosaurs[0].isRelief = true;
  expect(starterRecoveryFeedDinosaur(park, AT)).toBeUndefined();
});

it('reserves security for a dangerous habitat in either placement order', () => {
  const park = world();
  const carnivore = building('carnivore', 'habitat-carnivore', 14, 9);
  park.buildings.push(carnivore, building('desert', 'habitat-desert', 4, 8));
  const natural = { ...dinosaur('natural', 'coelophysis'), positionX: 4, positionY: 8 };
  const design = getExperimentalHybridDesign(
    getDinosaurById('tyrannosaurus-rex')!,
    getDinosaurById('argentinosaurus')!,
    'balanced',
    Rarity.LEGENDARY,
    false,
  )!;
  const hybrid = {
    ...dinosaur('hybrid', design.species.id),
    hybridSpecies: { species: JSON.parse(JSON.stringify(design.species)) },
    positionX: 14,
    positionY: 9,
    isInPark: false,
  };
  const naturalTile = { x: 4, y: 8 };
  const hybridTile = { x: 14, y: 9 };
  expect(exhibitSafetyIssue(park, hybrid, hybridTile, AT)).toContain('보안센터');
  park.buildings.push(building('security', SECURITY_CENTER_TYPE_ID, 14, 13));
  carnivore.status = BuildingStatus.CONSTRUCTING;
  expect(exhibitSafetyIssue(park, hybrid, hybridTile, AT)).toContain('서식지');
  carnivore.status = BuildingStatus.ACTIVE;
  park.dinosaurs.push(natural);
  // When the park has no entrance, habitats still reserve their security allotment.
  park.buildings.splice(1, 1);
  expect(admissionSnapshot(park, AT).exhibitedDinosaurIds).toEqual([]);
  expect(exhibitSafetyIssue(park, hybrid, hybridTile, AT)).toContain('보안 여유');
  natural.isInPark = false;
  expect(exhibitSafetyIssue(park, hybrid, hybridTile, AT)).toBeNull();
  hybrid.isInPark = true;
  park.dinosaurs.push(hybrid);
  expect(parkExhibitRiskPoints(park, AT)).toBe(3);
  expect(exhibitSafetyIssue(park, natural, naturalTile, AT)).toContain('보안 여유');
  expect(exhibitSafetyIssue(park, hybrid, { x: 15, y: 9 }, AT)).toBeNull();
});

it('keeps the security center operating during expansion and applies the new upkeep once', () => {
  const park = world();
  const center = {
    ...building('security', SECURITY_CENTER_TYPE_ID, 15, 9),
    level: 2,
    status: BuildingStatus.UPGRADING,
    completesAt: new Date(AT + 150_000),
  };
  park.buildings.push(center, building('desert', 'habitat-desert', 4, 8));
  park.dinosaurs.push(
    { ...dinosaur('exhibited', 'coelophysis'), positionX: 4, positionY: 8 },
    { ...dinosaur('waiting', 'coelophysis'), isInPark: false },
  );
  const before = admissionSnapshot(park, AT + 149_999);
  const after = admissionSnapshot(park, AT + 150_000);
  expect(after.exhibitedDinosaurIds).toContain('exhibited');
  expect(after.exhibitedDinosaurIds).not.toContain('waiting');
  expect(after.hourlyMaintenance - before.hourlyMaintenance).toBeCloseTo(7 - 10 * 0.005);
  expect(after.visitorsPerMinute).toBe(before.visitorsPerMinute);
  park.buildings.push({ ...center, id: 'another', positionX: 16, positionY: 4 });
  expect(admissionSnapshot(park, AT + 150_000).hourlyMaintenance).toBeCloseTo(
    after.hourlyMaintenance + 87,
  );
});

it('discounts only operating facilities from the completed maintenance research time', () => {
  const park = world();
  park.buildings.push(building('security', SECURITY_CENTER_TYPE_ID, 15, 9));
  const total = admissionSnapshot(park, AT).hourlyMaintenance;
  const facilities = admissionSnapshot({ ...park, dinosaurs: [] }, AT).hourlyMaintenance;
  park.technologyResearch = [
    { technologyId: 'ops-maintenance', level: 1, completesAt: new Date(AT + 1_000) },
    { technologyId: 'ops-maintenance', level: 2, completesAt: new Date(AT + 2_000) },
  ];
  expect(admissionSnapshot(park, AT + 999).hourlyMaintenance).toBe(total);
  expect(admissionSnapshot(park, AT + 1_000).hourlyMaintenance).toBeCloseTo(
    total - facilities * 0.02,
  );
  expect(admissionSnapshot(park, AT + 2_000).hourlyMaintenance).toBeCloseTo(
    total - facilities * 0.04,
  );
});

describe('environment adaptation', () => {
  const hour = 3_600_000;

  it('slows both rates only from research completion in an active compatible habitat', () => {
    const park = world();
    const para = park.dinosaurs[0];
    park.technologyResearch = [
      { technologyId: 'care-adaptation', completesAt: new Date(AT + hour) },
    ];
    expect(currentDinosaurState(para, AT + hour, park)).toEqual({ happiness: 93, hunger: 5 });
    expect(currentDinosaurState(para, AT + 2 * hour, park)).toEqual({ happiness: 92, hunger: 9 });
    const baseline = { happiness: 91, hunger: 10 };
    expect(currentDinosaurState(para, AT + 2 * hour)).toEqual(baseline);
    expect(currentDinosaurState({ ...para, isInPark: false }, AT + 2 * hour, park)).toEqual(
      baseline,
    );
    expect(currentDinosaurState({ ...para, positionX: 3 }, AT + 2 * hour, park)).toEqual(baseline);
    expect(
      currentDinosaurState({ ...para, speciesId: 'stegoceratops' }, AT + 2 * hour, park),
    ).toEqual(baseline);
    expect(admissionSnapshot(park, AT + 2 * hour).entranceResearchCompleted).toBe(false);
  });

  it('preserves already accrued slowdown on exit, and starts it prospectively on reentry', () => {
    const park = world();
    const para = park.dinosaurs[0];
    park.technologyResearch = [{ technologyId: 'care-adaptation', completesAt: new Date(AT) }];
    const leave = AT + hour;
    const careProgress = dinosaurCareCheckpoint(para, park, leave);
    expect(careProgress).toEqual({ at: leave, savedMs: 72_000 });
    const outside = { ...para, positionX: 3, careProgress };
    expect(currentDinosaurState(outside, leave + hour, park)).toEqual({ happiness: 92, hunger: 9 });
    const returned = {
      ...para,
      careProgress: dinosaurCareCheckpoint(outside, park, leave + hour),
    };
    expect(currentDinosaurState(returned, leave + hour + 36_000, park).hunger).toBe(9);
    expect(currentDinosaurState(returned, leave + hour + 74_000, park).hunger).toBe(10);
  });

  it('uses the same shifted point for state reads and admission settlement', () => {
    const park = world();
    park.technologyResearch = [{ technologyId: 'care-adaptation', completesAt: new Date(AT) }];
    const para = park.dinosaurs[0];
    const boundary = dinosaurCareBoundaries(para, park, AT, AT + 800_000)[0];
    expect(boundary - AT).toBeCloseTo(720_000 / 0.98, 2);
    expect(currentDinosaurState(para, boundary - 1, park).hunger).toBe(0);
    expect(currentDinosaurState(para, boundary, park).hunger).toBe(1);
  });

  it('accrues 2%, 4% and 6% from each completed adaptation level', () => {
    const park = world();
    const para = park.dinosaurs[0];
    park.technologyResearch = [
      { technologyId: 'care-adaptation', level: 3, completesAt: new Date(AT + 2 * hour) },
      { technologyId: 'care-adaptation', level: 1, completesAt: new Date(AT) },
      { technologyId: 'care-adaptation', level: 2, completesAt: new Date(AT + hour) },
    ];
    expect(dinosaurCareCheckpoint(para, park, AT + 2 * hour)?.savedMs).toBe(216_000);
    expect(dinosaurCareCheckpoint(para, park, AT + 3 * hour)?.savedMs).toBe(432_000);
    const hungerBoundary = AT + 2 * hour + 216_000 / 0.94;
    const points = dinosaurCareBoundaries(para, park, AT + 2 * hour, AT + 3 * hour);
    expect(points).toContain(hungerBoundary);
    expect(currentDinosaurState(para, hungerBoundary - 1, park).hunger).toBe(9);
    expect(currentDinosaurState(para, hungerBoundary, park).hunger).toBe(10);
  });
});

describe('paid admission topology and demand', () => {
  it('keeps the whole gate frontage on exposed owned land and walks only owned tiles', () => {
    const park = world();
    park.earlyParcel = { x: 20, y: 7, width: 4, height: 4 };
    const gate = park.buildings.find((row) => row.id === 'gate')!;
    expect(entranceSides(gate, park)).toContain('bottom');
    expect(entranceSides({ ...gate, positionX: 16, positionY: 6 }, park)).not.toContain('right');
    Object.assign(gate, { positionX: 20, positionY: 7, entranceSide: 'right' });
    expect(entranceSides(gate, park)).toEqual(['right']);
    expect(entranceExit(gate, park)).toEqual({ x: 19, y: 9 });
    const snapshot = admissionSnapshot(park, AT);
    expect(snapshot.boundaryReady).toBe(true);
    expect(snapshot.canOpen).toBe(true);
    expect(snapshot.connectedRoadTiles).toContainEqual({ x: 19, y: 6 });
    expect(snapshot.connectedRoadTiles).not.toContainEqual({ x: 20, y: 6 });
  });
  it('applies Alex care from selection, combines with research and preserves past care when moved', () => {
    const park = world();
    const para = park.dinosaurs[0];
    const hour = 3_600_000;
    park.leaderId = 'alex';
    park.leaderSelectedAt = new Date(AT + hour);
    park.technologyResearch = [
      { technologyId: 'care-adaptation', completesAt: new Date(AT + 2 * hour) },
    ];
    expect(dinosaurCareCheckpoint(para, park, AT + hour)).toEqual({ at: AT + hour, savedMs: 0 });
    const leave = AT + 3 * hour;
    const careProgress = dinosaurCareCheckpoint(para, park, leave);
    expect(careProgress?.savedMs).toBeCloseTo(1_141_200);
    expect(
      dinosaurCareCheckpoint({ ...para, positionX: 3, careProgress }, park, leave + hour)?.savedMs,
    ).toBeCloseTo(1_141_200);
  });

  it('redirects at most 25% from each congested exhibit and preserves total occupancy', () => {
    const result = redirectExhibitVisitors([
      { id: 'crowded', visitors: 40, viewingCapacity: 20 },
      { id: 'spare', visitors: 4, viewingCapacity: 12 },
      { id: 'small', visitors: 3, viewingCapacity: 5 },
    ]);
    expect(result.redirectedVisitors).toBe(10);
    expect(Object.fromEntries(result.counts)).toEqual({ crowded: 30, spare: 12, small: 5 });
    const crowded = redirectExhibitVisitors([
      { id: 'crowded', visitors: 40, viewingCapacity: 20 },
      { id: 'also-crowded', visitors: 12, viewingCapacity: 10 },
    ]);
    expect(crowded.redirectedVisitors).toBe(0);
  });

  it('applies only the highest completed entrance research rank to gate capacity', () => {
    const park = world();
    park.technologyResearch = [
      { technologyId: 'ops-entry', level: 1, completesAt: new Date(AT) },
      { technologyId: 'ops-entry', level: 2, completesAt: new Date(AT + 3600) },
    ];
    expect(admissionSnapshot(park, AT - 1).entranceResearchCompleted).toBe(false);
    expect(admissionSnapshot(park, AT + 3599).gateCapacity).toBeCloseTo(16.64);
    expect(admissionSnapshot(park, AT + 3600).gateCapacity).toBeCloseTo(17.28);
  });

  it('earns only through reachable, compatible exhibited dinosaurs and caps admission', () => {
    const state = admissionSnapshot(world(), AT);
    expect(state.canOpen).toBe(true);
    expect(state.demand).toBeCloseTo(19.5);
    expect(state.visitorsPerMinute).toBe(12);
    expect(state.hourlyMaintenance).toBe(95);
    expect(state.pathTiles.length).toBeGreaterThan(0);
    expect(state.pathTiles.every((p) => !(p.x >= 8 && p.x <= 10 && p.y >= 8 && p.y <= 10))).toBe(
      true,
    );
    expect(admissionSnapshot({ ...world(), isOpen: false }, AT).visitorsPerMinute).toBe(0);
    expect(
      admissionSnapshot(
        { ...world(), dinosaurs: [{ ...dinosaur(), positionX: 2, positionY: 2 }] },
        AT,
      ).visitorsPerMinute,
    ).toBe(0);
    expect(
      admissionSnapshot(
        { ...world(), dinosaurs: [{ ...dinosaur(), speciesId: 'velociraptor' }] },
        AT,
      ).visitorsPerMinute,
    ).toBe(0);
  });
  it('requires boundary entrance, free interior exit and first care', () => {
    const w = world();
    w.buildings[1].positionY = 12;
    expect(admissionSnapshot(w, AT).canOpen).toBe(false);
    w.buildings[1].positionY = 16;
    w.buildings.push(building('obstacle', 'amenity-bench', 13, 15));
    expect(admissionSnapshot(w, AT).visitorsPerMinute).toBe(0);
    const uncared = {
      ...world(),
      admissionCareCompleted: false,
      dinosaurs: [{ ...dinosaur(), happiness: 75, hunger: 45, intimacy: 0 }],
    };
    expect(admissionSnapshot(uncared, AT).canOpen).toBe(false);
  });
  it.each([
    { happiness: 10, hunger: 0, intimacy: 5 },
    { happiness: 0, hunger: 100, intimacy: 5 },
    { happiness: 100, hunger: 0, intimacy: 0 },
  ])('recognizes legacy care or a healthy newborn without changing stored state: %p', (state) => {
    const w = {
      ...world(),
      admissionCareCompleted: false,
      dinosaurs: [{ ...dinosaur(), ...state }],
    };
    const before = structuredClone(w.dinosaurs);
    const snapshot = admissionSnapshot(w, AT);
    expect(snapshot.canOpen).toBe(true);
    expect(snapshot.requirements).toEqual([]);
    expect(w.dinosaurs).toEqual(before);
    expect(w.admissionCareCompleted).toBe(false);
  });

  it('applies viewing comfort and upkeep when the deck completes without raising park capacity', () => {
    const w = world();
    const deck = building('deck', 'visitor-viewing-platform', 11, 10);
    deck.status = BuildingStatus.CONSTRUCTING;
    deck.completesAt = new Date(AT + 30000);
    w.buildings.push(deck);
    const before = admissionSnapshot(w, AT + 29999);
    const after = admissionSnapshot(w, AT + 30000);
    expect(before).toMatchObject({ capacity: 12, visitorsPerMinute: 12, hourlyMaintenance: 95 });
    expect(after).toMatchObject({ capacity: 12, visitorsPerMinute: 12, hourlyMaintenance: 115 });
    expect(admissionDiagnosis(before, deck, AT + 29999).exhibits[0].satisfactionPercent).toBe(75);
    expect(admissionDiagnosis(after, deck, AT + 30000).exhibits[0].satisfactionPercent).toBe(80);
    expect(admissionSnapshot({ ...w, dinosaurs: [] }, AT + 30000).visitorsPerMinute).toBe(0);
  });
  it('never activates an inactive facility from its old creation date', () => {
    const w = world();
    const deck = building('inactive', 'visitor-viewing-platform', 11, 10);
    Object.assign(deck, { status: 'INACTIVE' });
    w.buildings.push(deck);
    const snapshot = admissionSnapshot(w, AT + 3600000);
    expect(snapshot.capacity).toBe(12);
    expect(snapshot.hourlyMaintenance).toBe(95);
  });

  it('weights duplicate species by their best actual state and excludes a newborn before its creation', () => {
    const w = world();
    w.buildings.push(building('deck', 'visitor-viewing-platform', 11, 10));
    w.dinosaurs.push({ ...dinosaur('para2'), positionX: 10, happiness: 100 });
    const a = admissionSnapshot(w, AT),
      b = admissionSnapshot({ ...w, dinosaurs: [...w.dinosaurs].reverse() }, AT);
    expect(a.visitorsPerMinute).toBeCloseTo(b.visitorsPerMinute);
    expect(a.demand).toBeLessThan(24);
    expect(
      admissionSnapshot(
        { ...world(), dinosaurs: [{ ...dinosaur(), createdAt: new Date(AT + 1000) }] },
        AT,
      ).visitorsPerMinute,
    ).toBe(0);
  });
});

describe('viewing platform resource extension', () => {
  it('keeps the existing deck during construction and applies the local upgrade at completion', () => {
    const w = world();
    const deck = building('deck', 'visitor-viewing-platform', 12, 10);
    deck.level = 2;
    deck.status = BuildingStatus.UPGRADING;
    const completesAt = AT + 120000;
    deck.completesAt = new Date(completesAt);
    w.buildings.push(
      deck,
      building('lumber', 'production-lumberyard', 2, 2),
      building('quarry', 'production-quarry', 4, 2),
    );
    const before = admissionSnapshot(w, AT);
    expect(before.capacity).toBe(12);
    expect(before.hourlyMaintenance).toBe(115);
    const almostDone = admissionSnapshot(w, completesAt - 1);
    expect(almostDone.capacity).toBe(12);
    expect(admissionDiagnosis(almostDone, deck, completesAt - 1).platformImpact).toMatchObject({
      fromLevel: 1,
      toLevel: 2,
    });
    const after = admissionSnapshot(w, completesAt);
    expect(after.capacity).toBe(12);
    expect(after.hourlyMaintenance).toBe(130);
    expect(admissionDiagnosis(after, deck, completesAt).platformImpact).toBeNull();
    deck.status = BuildingStatus.ACTIVE;
    expect(admissionDiagnosis(after, deck, completesAt).platformImpact).toMatchObject({
      fromLevel: 2,
      toLevel: 3,
    });
    expect(w.buildings.filter((item) => item.typeId === 'visitor-viewing-platform')).toHaveLength(
      1,
    );
  });
});

describe('admission bottlenecks and platform impact', () => {
  it('hands the bottleneck from the ferry to the entrance as the fleet grows', () => {
    const park = busyHarborWorld();
    const base = admissionSnapshot(park, AT);
    expect(base).toMatchObject({ visitorsPerMinute: 36, occupancyCapacity: 244 });
    expect(admissionDiagnosis(base, undefined, AT).bottlenecks).toEqual(['harbor']);

    park.harborService = { targetLevel: 2, completesAt: AT + 30_000 };
    expect(admissionSnapshot(park, AT + 29_999).visitorsPerMinute).toBe(36);
    const twoBoats = admissionSnapshot(park, AT + 30_000);
    expect(twoBoats).toMatchObject({
      visitorsPerMinute: 62,
      occupancyCapacity: 244,
      harbor: { visitorsPerMinute: 72 },
    });
    expect(admissionDiagnosis(twoBoats, undefined, AT + 30_000).bottlenecks).toEqual(['entrance']);

    park.harborService = { targetLevel: 3, completesAt: AT + 60_000 };
    const largeBoats = admissionSnapshot(park, AT + 60_000);
    expect(largeBoats).toMatchObject({
      visitorsPerMinute: 62,
      occupancyCapacity: 244,
      harbor: { visitorsPerMinute: 96 },
    });
    expect(admissionDiagnosis(largeBoats, undefined, AT + 60_000).bottlenecks).toEqual([
      'entrance',
    ]);
  });

  it('keeps the main gate open at the previously completed rank during construction', () => {
    const park = busyHarborWorld();
    park.harborService = { targetLevel: 2, completesAt: AT - 1 };
    const gate = park.buildings[0];
    gate.level = 4;
    gate.status = 'UPGRADING';
    gate.completesAt = new Date(AT + 120_000);
    const before = admissionSnapshot(park, AT + 119_999);
    const after = admissionSnapshot(park, AT + 120_000);
    expect(before).toMatchObject({ gateCapacity: 36, visitorsPerMinute: 36 });
    expect(after).toMatchObject({ gateCapacity: 52, visitorsPerMinute: 52 });
    expect(after.hourlyMaintenance - before.hourlyMaintenance).toBe(3);
  });

  it('explains why a more popular exhibition does not raise a harbor-limited admission rate', () => {
    const park = busyHarborWorld();
    const before = admissionSnapshot(park, AT);
    park.dinosaurs[0].speciesId = 'iguanodon';
    const after = admissionSnapshot(park, AT);
    expect(after.demand).toBeGreaterThan(before.demand);
    expect(after.visitorsPerMinute).toBe(before.visitorsPerMinute);
    expect(describeExhibitPlacement(before, after).explanation).toContain('선착장 배편');
  });

  it('counts occupied, compatible, completed and connected exhibits, with a fixed gain per zone', () => {
    const park = world();
    park.buildings[1].level = 3;
    const second = building('second', 'habitat-grassland', 2, 3);
    const third = building('third', 'habitat-grassland', 13, 6);
    park.buildings.push(second, third);
    expect(admissionSnapshot(park, AT).capacity).toBe(12);
    park.dinosaurs.push({ ...dinosaur('second-dino'), positionX: 3, positionY: 4 });
    park.dinosaurs.push({ ...dinosaur('other-first-dino'), positionX: 10, positionY: 10 });
    expect(admissionSnapshot(park, AT)).toMatchObject({ capacity: 22, occupancyCapacity: 44 });
    park.dinosaurs.push({
      ...dinosaur('third-dino', 'velociraptor'),
      positionX: 14,
      positionY: 7,
    });
    expect(admissionSnapshot(park, AT).capacity).toBe(22);
    park.dinosaurs.at(-1)!.speciesId = 'parasaurolophus';
    third.status = BuildingStatus.CONSTRUCTING;
    third.completesAt = new Date(AT + 30000);
    expect(admissionSnapshot(park, AT + 29999).capacity).toBe(22);
    expect(admissionSnapshot(park, AT + 30000)).toMatchObject({
      capacity: 32,
      occupancyCapacity: 64,
    });
    for (let offset = 0; offset < 3; offset++) {
      park.buildings.push(
        building(`north-${offset}`, 'amenity-bench', 13 + offset, 5),
        building(`south-${offset}`, 'amenity-bench', 13 + offset, 9),
        building(`west-${offset}`, 'amenity-bench', 12, 6 + offset),
        building(`east-${offset}`, 'amenity-bench', 16, 6 + offset),
      );
    }
    const snapshot = admissionSnapshot(park, AT + 30000);
    expect(admissionDiagnosis(snapshot, undefined, AT + 30000)).toMatchObject({
      exhibitCount: 2,
      exhibitPerMinute: 22,
    });
    expect(snapshot.visitorPaths.has(third.id)).toBe(false);
  });

  function busyExhibitPark() {
    const park = world();
    park.buildings[1].level = 2;
    const deck = building('deck', 'visitor-viewing-platform', 13, 8);
    park.buildings.push(deck, building('hybrid', 'habitat-hybrid-zone', 13, 5));
    Object.assign(park.dinosaurs[0], {
      happiness: 100,
      competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 3 },
    });
    park.dinosaurs.push({
      ...dinosaur('stego', 'stegoceratops'),
      positionX: 13,
      positionY: 5,
      happiness: 100,
      competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 30 },
    });
    return { park, deck };
  }

  it.each([
    [null, 38, 402],
    ['sora', 138, 302],
  ] as const)(
    'matches the two actual exhibits to 440 paid arrivals with leader %s',
    (leaderId, grass, hybrid) => {
      const { park, deck } = busyExhibitPark();
      park.level = 20;
      park.leaderId = leaderId;
      const snap = admissionSnapshot(park, AT);
      expect(snap.visitorsPerMinute).toBe(22);
      const diagnosis = admissionDiagnosis(snap, deck, AT, 44);
      // The 44-person snapshot rounds whole people. The longer period uses
      // the unrounded attraction of a meadow with no shade, rocks or pond.
      expect(diagnosis.exhibits.map((e) => e.visitors)).toEqual([
        Math.round(grass / 10),
        Math.round(hybrid / 10),
      ]);
      const j = journal(null);
      const ledger = new OutcomeLedger(j, 20, AT);
      const arrivals = jest.spyOn(ledger, 'recordExhibitArrival');
      ledger.begin(park, snap, AT, 44, new Set(snap.exhibits.keys()), true);
      for (let n = 1; n <= 440; n++)
        ledger.offer(n, AT + Math.round((n * 60000) / snap.visitorsPerMinute), snap.visitSeconds);
      expect(arrivals).not.toHaveBeenCalled();
      ledger.end(AT + 1260000, AT + 1260000);
      expect(arrivals.mock.calls.filter(([id]) => id === 'grass')).toHaveLength(grass);
      expect(arrivals.mock.calls.filter(([id]) => id === 'hybrid')).toHaveLength(hybrid);
      expect(j.walk).toHaveLength(0);
    },
  );

  it('routes the current occupants by exhibit appeal to separate accessible perimeters', () => {
    const { park, deck } = busyExhibitPark();
    const snapshot = admissionSnapshot(park, AT);
    const { exhibits } = admissionDiagnosis(snapshot, deck, AT, 43);
    expect(exhibits).toMatchObject([
      { id: 'grass', visitors: 4, viewingCapacity: 12 },
      { id: 'hybrid', visitors: 39, viewingCapacity: 20 },
    ]);
    for (const { id, visitorPath } of exhibits) {
      expect(visitorPath?.[0]).toEqual({ x: 13, y: 15 });
      const target = visitorPath?.at(-1);
      const exhibit = park.buildings.find((building) => building.id === id)!;
      expect(
        footprint(exhibit).some(
          ({ x, y }) => target && Math.abs(target.x - x) + Math.abs(target.y - y) === 1,
        ),
      ).toBe(true);
      for (const [i, tile] of (visitorPath ?? []).entries()) {
        expect(snapshot.pathTiles).toContainEqual(tile);
        const previous = visitorPath?.[i - 1];
        if (previous) expect(snapshot.pathEdges).toContainEqual({ from: previous, to: tile });
      }
    }
    expect(snapshot.pathEdges.some(({ from, to }) => from.x !== to.x && from.y !== to.y)).toBe(
      true,
    );
  });

  it('requires a net reduction in people without viewing space, with the same exhibits and guests', () => {
    const { park } = busyExhibitPark();
    const before = admissionSnapshot(park, AT);
    park.dinosaurs.push({
      ...dinosaur('trike', 'triceratops'),
      positionX: 8,
      positionY: 8,
      competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 15 },
    });
    const after = admissionSnapshot(park, AT);
    // Before: 4 + 39 guests for 12 + 20 places. After: 16 + 27. Overflow falls from 19 to 11.
    expect(redistributedCrowdingImprovements(before, after, AT, 43)).toEqual(['hybrid']);
    expect(redistributedCrowdingImprovements(before, after, AT, 0)).toEqual([]);
    expect(redistributedCrowdingImprovements(before, after, AT, 10)).toEqual([]);
    expect(redistributedCrowdingImprovements(after, before, AT, 43)).toEqual([]);
    expect(redistributedCrowdingImprovements(after, after, AT, 43)).toEqual([]);
    // Once both displays are full, drawing more guests from one to the other only shifts the queue.
    park.dinosaurs[2].competitiveStats = { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 20 };
    expect(redistributedCrowdingImprovements(after, admissionSnapshot(park, AT), AT, 43)).toEqual(
      [],
    );
    expect(
      redistributedCrowdingImprovements(before, { ...after, isRecovery: true }, AT, 43),
    ).toEqual([]);
    park.dinosaurs = [park.dinosaurs[1]];
    expect(redistributedCrowdingImprovements(after, admissionSnapshot(park, AT), AT, 43)).toEqual(
      [],
    );
  });

  it('walks around one outside corner for occupied exhibits without lengthening the arrival route', () => {
    const park = world();
    park.buildings.push(building('empty', 'habitat-grassland', 4, 3));
    const snapshot = admissionSnapshot(park, AT);
    const [exhibit] = admissionDiagnosis(snapshot, undefined, AT, 24).exhibits;
    const route = [
      { x: 10, y: 11 },
      { x: 9, y: 11 },
      { x: 8, y: 11 },
      { x: 7, y: 11 },
      { x: 7, y: 10 },
      { x: 7, y: 9 },
    ];
    expect(exhibit.visitorPath?.at(-1)).toEqual(route[0]);
    expect(exhibit.viewingPath).toEqual(route);
    expect(exhibit.viewingCornerIndex).toBe(3);
    expect(snapshot.viewingWalks.has('empty')).toBe(false);
    expect(snapshot.pathTiles).toEqual(expect.arrayContaining(route));
    expect(snapshot.pathEdges).toEqual(
      expect.arrayContaining(route.slice(1).map((to, index) => ({ from: route[index], to }))),
    );
    expect(new Set(snapshot.pathTiles.map(({ x, y }) => `${x},${y}`)).size).toBe(
      snapshot.pathTiles.length,
    );
  });

  it('chooses the other corner when clipped and falls back to a single face when blocked', () => {
    const park = world();
    const initial = admissionSnapshot(park, AT);
    park.fenceLayout = {
      habitats: { grass: [{ tile: { x: 0, y: 2 }, corner: 'sw' }] },
    };
    const clipped = admissionSnapshot(park, AT);
    expect(clipped.viewingWalks.get('grass')).toEqual({
      tiles: [
        { x: 10, y: 11 },
        { x: 11, y: 11 },
        { x: 11, y: 10 },
        { x: 11, y: 9 },
      ],
      cornerIndex: 1,
    });
    expect(clipped.pathTiles).not.toContainEqual({ x: 8, y: 11 });

    const layout = emptySafariLayout();
    layout.secondaryBarrier = [
      { from: { x: 11, y: 11 }, to: { x: 11, y: 10 }, kind: 'gate', open: true },
    ];
    park.safariLayout = JSON.parse(JSON.stringify({ layout }));
    const obstructed = admissionSnapshot(park, AT);
    expect(obstructed.viewingWalks.get('grass')).toEqual({
      tiles: [
        { x: 10, y: 11 },
        { x: 9, y: 11 },
      ],
    });
    expect(obstructed.pathTiles).not.toContainEqual({ x: 11, y: 11 });
    expect(obstructed.visitorPaths.get('grass')).toEqual(initial.visitorPaths.get('grass'));
    expect(obstructed).toMatchObject({
      occupancyCapacity: initial.occupancyCapacity,
      visitorsPerMinute: initial.visitorsPerMinute,
      hourlyMaintenance: initial.hourlyMaintenance,
    });

    park.buildings.push(building('bench', 'amenity-bench', 9, 11));
    expect(admissionSnapshot(park, AT).viewingWalks.has('grass')).toBe(false);
  });

  it('allows both new path directions without cutting occupied corners or bypassing barrier gates', () => {
    const park = world();
    const start = { x: 13, y: 15 };
    const vertical = { x: 12, y: 14 };
    const horizontal = { x: 14, y: 14 };
    const initial = admissionSnapshot(park, AT);
    expect(initial.neighborsByTile.get('13,15')).toEqual(
      expect.arrayContaining([vertical, horizontal]),
    );
    park.buildings.push(building('bench', 'amenity-bench', 12, 15));
    const layout = emptySafariLayout();
    layout.secondaryBarrier = [{ from: start, to: { x: 14, y: 15 }, kind: 'gate', open: true }];
    park.safariLayout = JSON.parse(JSON.stringify({ layout }));
    const changed = admissionSnapshot(park, AT);
    expect(changed.neighborsByTile.get('13,15')).not.toContainEqual(vertical);
    expect(changed.neighborsByTile.get('13,15')).not.toContainEqual(horizontal);
    expect(changed.neighborsByTile.get('13,15')).toContainEqual({ x: 13, y: 14 });
    expect(changed.pathEdges).toContainEqual({ from: start, to: { x: 13, y: 14 } });
  });

  it('preserves authored corners and reserves only useful diagonals', () => {
    const park = world();
    const start = { x: 13, y: 15 };
    const end = { x: 12, y: 14 };
    const shoulder = { x: 12, y: 15 };
    const otherShoulder = { x: 13, y: 14 };
    park.roadLayout = [start, end];
    expect(admissionSnapshot(park, AT).pathEdges).toEqual([{ from: start, to: end }]);
    expect(authoredRoadReservedTiles(park, AT)).toEqual(
      expect.arrayContaining([shoulder, otherShoulder]),
    );
    park.roadLayout = [start, shoulder, end];
    expect(admissionSnapshot(park, AT).pathEdges).toEqual([
      { from: start, to: shoulder },
      { from: shoulder, to: end },
    ]);
    expect(authoredRoadReservedTiles(park, AT)).not.toContainEqual(otherShoulder);
    park.roadLayout = [start, end];
    park.buildings.push(building('bench', 'amenity-bench', otherShoulder.x, otherShoulder.y));
    expect(admissionSnapshot(park, AT).pathEdges).toEqual([]);
  });

  it('routes visitors to both reachable sides even when their frontage paths do not meet', () => {
    const park = world();
    park.roadLayout = [
      ...[8, 9, 10, 11, 12, 13, 14, 15].map((y) => ({ x: 13, y })),
      ...[10, 11, 12].map((x) => ({ x, y: 11 })),
      ...[11, 12].map((x) => ({ x, y: 8 })),
    ];
    const snapshot = admissionSnapshot(park, AT);
    const [exhibit] = admissionDiagnosis(snapshot, undefined, AT, 24).exhibits;
    expect(exhibit.viewingTiles).toEqual([
      { x: 10, y: 11 },
      { x: 11, y: 8 },
    ]);
    expect(exhibit.viewingRoutes).toHaveLength(2);
    for (const route of exhibit.viewingRoutes ?? []) {
      expect(route.viewingPath).toEqual([route.arrivalPath.at(-1)]);
      expect(route.departurePath).toEqual([...route.arrivalPath].reverse());
    }
    expect(snapshot.occupancyCapacity).toBe(24);
  });

  it('predicts the actual local congestion and satisfaction after upgrade at the same admission rate', () => {
    const { park, deck } = busyExhibitPark();
    const original = structuredClone(park);
    const snapshot = admissionSnapshot(park, AT);
    const diagnosis = admissionDiagnosis(snapshot, deck, AT, 44);
    const upgraded = { ...deck, level: 2 };
    const nextPark = {
      ...park,
      buildings: [upgraded, ...park.buildings.filter((b) => b.id !== deck.id)],
    };
    const after = admissionSnapshot(nextPark, AT);
    expect(diagnosis.bottlenecks).toEqual(['exhibit']);
    expect(diagnosis.exhibitedDinosaurIds).toEqual(['para', 'stego']);
    expect(diagnosis.platformImpact).toEqual({
      buildingId: deck.id,
      fromLevel: 1,
      toLevel: 2,
      exhibitId: 'hybrid',
      before: { crowdingPercent: 50, satisfactionPercent: 65 },
      after: { crowdingPercent: 0, satisfactionPercent: 85 },
    });
    expect(admissionDiagnosis(after, upgraded, AT, 44).exhibits).toContainEqual(
      expect.objectContaining({
        id: 'hybrid',
        dinosaurIds: ['stego'],
        visitors: 40,
        viewingCapacity: 40,
        ...diagnosis.platformImpact!.after,
      }),
    );
    expect([snapshot.visitorsPerMinute, after.visitorsPerMinute]).toEqual([22, 22]);
    expect(park).toEqual(original);
  });

  it('picks the closest traversable perimeter and resolves equally short routes by stable ID', () => {
    const park = world();
    const west = building('aaaa-west', 'habitat-grassland', 4, 4);
    const east = building('zzzz-east', 'habitat-grassland', 12, 4);
    const deck = building('deck', 'visitor-viewing-platform', 9, 5);
    park.buildings = [park.buildings[1], east, west, deck];
    park.dinosaurs = [
      { ...dinosaur('east'), positionX: 13, positionY: 5 },
      { ...dinosaur('west'), positionX: 5, positionY: 5 },
    ];
    expect(
      admissionDiagnosis(admissionSnapshot(park, AT), deck, AT).platformImpact?.exhibitId,
    ).toBe(west.id);
    for (let y = 0; y < 11; y++) park.buildings.push(building(`wall-${y}`, 'amenity-bench', 8, y));
    expect(
      admissionDiagnosis(admissionSnapshot(park, AT), deck, AT).platformImpact?.exhibitId,
    ).toBe(east.id);
  });

  it('uses the highest usable deck when multiple decks serve the same exhibit', () => {
    const { park, deck } = busyExhibitPark();
    park.buildings.push({ ...building('existing', 'visitor-viewing-platform', 16, 6), level: 4 });
    const forecast = admissionDiagnosis(admissionSnapshot(park, AT), deck, AT).platformImpact;
    expect(forecast?.before).toEqual({ crowdingPercent: 0, satisfactionPercent: 95 });
    expect(forecast?.after).toEqual(forecast?.before);
  });

  it('retains a tied demand and exhibit limit', () => {
    const park = world();
    park.technologyResearch = [{ technologyId: 'ops-entry', completesAt: new Date(AT) }];
    Object.assign(park.dinosaurs[0], {
      happiness: 100,
      competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 1 },
    });
    const diagnosis = admissionDiagnosis(admissionSnapshot(park, AT), undefined, AT);
    expect(diagnosis).toMatchObject({
      gatePerMinute: 16.64,
      exhibitPerMinute: 12,
      bottlenecks: ['demand', 'exhibit'],
      entranceResearchCompleted: true,
    });
  });

  it('uses current occupants after closure and preserves the open-operation forecast', () => {
    const { park, deck } = busyExhibitPark();
    const open = admissionDiagnosis(admissionSnapshot(park, AT), deck, AT, 44);
    park.isOpen = false;
    const closed = admissionDiagnosis(admissionSnapshot(park, AT), deck, AT, 44);
    expect(closed.bottlenecks).toEqual([]);
    expect(closed.exhibits).toEqual(open.exhibits);
    expect(closed.platformImpact).toMatchObject({ before: { crowdingPercent: 50 } });
    const empty = admissionDiagnosis(admissionSnapshot(park, AT), deck, AT);
    expect(empty.exhibits.map(({ crowdingPercent }) => crowdingPercent)).toEqual([0, 0]);
    expect(closed.platformImpact).toEqual(empty.platformImpact);
  });

  it('has no effect on an unreachable deck and no projection past the supported maximum', () => {
    const park = world();
    const deck = building('deck', 'visitor-viewing-platform', 5, 5);
    park.buildings.push(
      deck,
      building('north', 'amenity-bench', 5, 4),
      building('east', 'amenity-bench', 6, 5),
      building('south', 'amenity-bench', 5, 6),
      building('west', 'amenity-bench', 4, 5),
    );
    expect(admissionDiagnosis(admissionSnapshot(park, AT), deck, AT).platformImpact).toMatchObject({
      exhibitId: null,
      before: null,
      after: null,
    });
    deck.level = 5;
    expect(admissionDiagnosis(admissionSnapshot(park, AT), deck, AT).platformImpact).toBeNull();
  });
});

describe('Stegoceratops exhibit comparison', () => {
  function exhibitWorld() {
    const park = world();
    park.buildings.push(
      building('deck', 'visitor-viewing-platform', 12, 10),
      building('hybrid', 'habitat-hybrid-zone', 13, 5),
    );
    park.dinosaurs.push(
      { ...dinosaur('current', 'stegoceratops'), positionX: 13, positionY: 5 },
      {
        ...dinosaur('candidate', 'stegoceratops'),
        isInPark: false,
        competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 32 },
      },
    );
    return park;
  }
  const pair = { currentId: 'current', candidateId: 'candidate' };

  it('continues to count an existing first hybrid at its original popularity', () => {
    const park = exhibitWorld();
    const before = admissionSnapshot(park, AT);
    park.dinosaurs[1].competitiveStats = { ...STEGO_BASE_COMPETITIVE_STATS };
    expect(admissionSnapshot(park, AT)).toEqual(before);
  });

  it('previews the demand from individual appeal and observes the actual entry limit', () => {
    const park = exhibitWorld();
    const before = structuredClone(park);
    const change = previewHybridExhibit(park, pair, AT);
    expect(change.destination).toEqual({ x: 13, y: 5 });
    expect(change.preview.proposed!.demandPerMinute).toBeGreaterThan(
      change.preview.current.demandPerMinute,
    );
    expect(change.preview.proposed!.visitorsPerMinute).toBe(
      change.preview.current.visitorsPerMinute,
    );
    expect(park).toEqual(before);
  });

  it('keeps projected admissions unchanged for two displayed animals and rejects unavailable tiles', () => {
    const park = exhibitWorld();
    park.dinosaurs[2].isInPark = true;
    Object.assign(park.dinosaurs[2], { positionX: 14, positionY: 5 });
    const change = previewHybridExhibit(park, pair, AT);
    expect(change.destination).toBeNull();
    expect(change.preview.proposed).toEqual(change.preview.current);

    park.dinosaurs[2].isInPark = false;
    park.isOpen = false;
    expect(previewHybridExhibit(park, pair, AT).destination).toBeNull();
    expect(() => previewHybridExhibit(park, { ...pair, candidateId: 'elsewhere' }, AT)).toThrow(
      '보유 중인 스테고케라톱스 두 마리를 찾을 수 없어요.',
    );
  });
});
