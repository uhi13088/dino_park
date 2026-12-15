import { happinessAfterCare } from '../dinosaur/dinosaur.service';
import {
  synthesisTerms,
  canAddViewingPlatform,
  expeditionEggHatchSeconds,
  TECHNOLOGY_CATALOG,
  applyConstructionResearch,
  effectOf,
  researchAt,
  rankEffectText,
  groupCareLimits,
  getTechnology,
  getEarlyProductionRecipe,
  getProductionDurationSeconds,
  getBuildingById,
  getDinosaurById,
  getExperimentalHybridDesign,
  habitatTypesForSpecies,
  SCOUT_MISSIONS,
  SCOUT_REGIONS,
  reduceCost,
  type ResearchId,
} from '@dino-park/game-data';
import { Rarity, getOfflineAdmissionRate, EARLY_SYNTHESIS_SAFETY_FLAG } from '@dino-park/shared';
import {
  admissionSnapshot,
  currentDinosaurState,
  dinosaurCareCheckpoint,
  environmentCare,
  giantPastureIssue,
} from '../park/park-admission.logic';
import { world, busyHarborWorld, building, AT } from '../park/park-admission.fixtures';
import { researchParcelPrice } from '../park/park-parcels.service';
import { researchFacilityCap } from './research-facilities';
import { isConnectedResearch, quoteResearchRank } from './technology-progress';
import { productionLotLimit, productionTimeReduction } from '../resources/resources.service';
import { getStorageLimits } from '../economy/park-storage-limits';
import { getHatchingSlots } from '../exploration/expedition-state';
import { scoutMissionBlock, scoutRewardForDispatch } from '../exploration/scout-mission.rules';
import { scoutFieldNotes } from '../exploration/scout-expedition.service';
import type { ScoutWorld } from '../exploration/scout-world';
import { failureRefunds } from '../experimental-hybrid/experimental-hybrid-records';
import { startRequirement } from '../experimental-hybrid/experimental-hybrid.service';

const probes = TECHNOLOGY_CATALOG.flatMap((t) =>
  t.ranks.map((r) => [t.id as ResearchId, r.level] as const),
);
const onMap = new Set(
  SCOUT_REGIONS.flatMap((region) => region.spots.flatMap((spot) => spot.missionIds)),
);
const history = (id: string, level: number) =>
  level ? [{ technologyId: id, level, completesAt: new Date(AT) }] : [];
function probe(id: ResearchId, level: number, rank: number) {
  const rows = history(id, level),
    levels = researchAt(rows, AT),
    value = effectOf(levels, id);
  const park = world();
  park.level = 50;
  park.technologyResearch = rows;
  const snapshot = () => admissionSnapshot(park, AT);
  const scout = {
    park: { level: 50, firstSynthesis: { claimedAt: new Date(AT), exhibitedAt: new Date(AT) } },
    labLevel: 25,
    research: levels,
    claimed: new Set(['dna1']),
    registered: new Set(['iguanodon']),
    owned: new Set(['iguanodon']),
    flags: new Set([EARLY_SYNTHESIS_SAFETY_FLAG]),
    claimedDrives: new Set(),
    assignments: [],
    eggs: [],
    platformReady: true,
  } as unknown as ScoutWorld;
  const missions = SCOUT_MISSIONS.filter(
    (m) => m.gate?.research?.id === id && m.gate.research.level === rank,
  );
  if (missions.length) {
    for (const m of missions) {
      expect(onMap.has(m.id)).toBe(true);
      scout.claimed = new Set(m.gate?.claimed);
      const block = scoutMissionBlock(scout, m, 3);
      if (level === rank) expect(block).toBeUndefined();
      else
        expect(block?.blocker).toMatchObject({ kind: 'research', technologyId: id, level: rank });
    }
    if (
      id !== 'gene-combination-foundation' &&
      id !== 'gene-combination-legendary' &&
      id !== 'gene-combination-special'
    )
      return missions.filter((m) => !scoutMissionBlock(scout, m, 3)?.blocker).length;
  }
  const batch = getEarlyProductionRecipe('production-lumberyard')!;
  const construction = applyConstructionResearch(levels, 50000, 5000, { wood: 500 });
  const hatchery = building('incubator', 'research-hatchery', 1, 2);
  const lab = { ...building('vault', 'operation-vault', 3, 2), level: 10 };
  const store = { ...building('store', 'production-warehouse', 4, 2), level: 10 };
  const costs = getStorageLimits([store, lab], AT, rows);
  const notes = scoutFieldNotes(scout);
  const group = groupCareLimits(levels);
  const animal = park.dinosaurs[0];
  switch (id) {
    case 'ops-storage':
      return costs.capacityPerMaterial;
    case 'ops-finance':
      return costs.goldCapacity;
    case 'ops-engineering':
      return researchFacilityCap(levels);
    case 'ops-land':
      return researchParcelPrice(100000, levels);
    case 'ops-materials':
      return construction.materials!.wood;
    case 'ops-construction':
      return construction.seconds;
    case 'ops-building-budget':
      return construction.gold;
    case 'ops-batch':
      return productionLotLimit(batch, level);
    case 'ops-processing':
      return getProductionDurationSeconds(
        { ...batch, timeReductionPercent: productionTimeReduction(batch, level) },
        1,
      );
    case 'ops-procurement':
      return reduceCost(80, value);
    case 'ops-view-facilities':
      return canAddViewingPlatform(levels, rank);
    case 'ops-entry':
      return snapshot().entranceRate;
    case 'ops-flow':
      return snapshot().exhibitCapacity;
    case 'ops-marketing':
      return snapshot().demand;
    case 'ops-offline':
      return getOfflineAdmissionRate(36, 15, false, snapshot().offlineBoost);
    case 'ops-maintenance':
    case 'care-upkeep':
      return snapshot().hourlyMaintenance;
    case 'ops-exhibitions': {
      const crowded = busyHarborWorld();
      crowded.themedExhibition = 'herbivore-friends';
      crowded.technologyResearch = rows;
      crowded.dinosaurs.forEach((animal, i) => {
        animal.speciesId = ['parasaurolophus', 'iguanodon', 'triceratops'][i % 3];
      });
      const result = admissionSnapshot(crowded, AT);
      return [result.demand, result.themedExhibition.giants?.selected];
    }
    case 'ops-comfort': {
      const road = snapshot();
      park.roadLayout = road.pathTiles;
      const tile = road.visitorPaths.get('grass')![1];
      park.buildings.push(building('service', 'amenity-restroom', tile.x + 1, tile.y));
      return snapshot().guestStops.get('service')?.seats;
    }
    case 'care-adaptation':
      return dinosaurCareCheckpoint(animal, park, AT + 3600000)?.savedMs;
    case 'care-isolation':
      animal.speciesId = 'tyrannosaurus-rex';
      return snapshot().hourlyMaintenance;
    case 'care-nutrition':
      return happinessAfterCare(50, 'feed', levels);
    case 'care-interaction':
      return happinessAfterCare(50, 'interact', levels);
    case 'care-group-feeding':
      return group.feed;
    case 'care-group-interaction':
      return group.interact;
    case 'care-transfer':
      return group.transfer;
    case 'care-feeding-plans':
      return group.plans;
    case 'care-incubation':
      return expeditionEggHatchSeconds(3600, levels);
    case 'care-hatch-capacity':
      return getHatchingSlots([hatchery], [], value).total;
    case 'care-nursery':
      return currentDinosaurState(
        { ...animal, careProgress: { nurseryUntil: AT + value * 1000 } },
        AT + 7200000,
        park,
      ).hunger;
    case 'care-giant': {
      const species = getDinosaurById(
        ['argentinosaurus', 'tyrannosaurus-rex', 'mosasaurus'][rank - 1],
      )!;
      const home = building(
        'home',
        ['habitat-grassland', 'habitat-carnivore', 'habitat-marine-aquarium'][rank - 1],
        1,
        1,
      );
      home.level = 25;
      if (rank === 1) {
        home.habitatTiles = Array.from({ length: 16 }, (_, i) => ({
          x: i % 4,
          y: Math.floor(i / 4),
        })).filter(({ x, y }) => x === 3 || y === 3);
      }
      const issue = giantPastureIssue(park, species, home, AT);
      if (level === rank) expect(issue).toBeNull();
      return issue;
    }
    case 'care-volcanic':
    case 'care-glacier':
    case 'care-desert':
    case 'care-marine':
    case 'care-aerial': {
      const home =
        id === 'care-aerial'
          ? 'habitat-pterosaur-dome'
          : id === 'care-marine'
            ? 'habitat-marine-aquarium'
            : id.replace('care-', 'habitat-');
      const gate = getBuildingById(home)!.unlockCondition.research!;
      return (levels.get(gate.technologyId) ?? 0) >= gate.level
        ? environmentCare(home, levels)
        : 'locked';
    }
    case 'exp-risk-reading':
      return notes.risk;
    case 'exp-clue-comparison':
      return notes.compare;
    case 'exp-objective-choice':
      return notes.goals;
    case 'exp-collection':
      return scoutRewardForDispatch(scout, SCOUT_MISSIONS.find((m) => m.id === 'dna1')!, 1);
    case 'gene-analysis':
      return startRequirement(50, true, 25, level, rank === 3 ? Rarity.LEGENDARY : Rarity.EPIC);
    case 'gene-study-budget':
    case 'gene-study-protocol': {
      const tech = getTechnology('care-glacier')!;
      const q = quoteResearchRank(tech, tech.ranks[2], {
        parkLevel: 50,
        labLevel: 25,
        completed: levels,
        activeJobs: 0,
        firstHero: true,
        gold: 1e6,
        goldCapacity: 1e6,
        stock: { wood: 4500, stone: 4500, metal: 4500 },
        capacityPerMaterial: 4500,
      });
      return id === 'gene-study-budget' ? q.costs.gold : q.durationSeconds;
    }
    case 'gene-culture':
    case 'gene-synthesis-budget':
    case 'gene-preservation':
    case 'gene-dna-quantification':
    case 'gene-combination-foundation':
    case 'gene-combination-special':
    case 'gene-combination-legendary': {
      const design = getExperimentalHybridDesign(
        getDinosaurById('tyrannosaurus-rex')!,
        getDinosaurById('argentinosaurus')!,
        'balanced',
        id === 'gene-combination-foundation' ? Rarity.EPIC : Rarity.LEGENDARY,
        false,
        levels,
      )!;
      if (id === 'gene-preservation')
        return failureRefunds(design.cost.ingredients, false, effectOf(levels, id, 80))[0].amount;
      return design.cost;
    }
    default:
      throw new Error('Missing live effect: ' + id);
  }
}

it.each(probes)('applies %s rank %i only after completion', (id, level) => {
  expect(isConnectedResearch(id, level)).toBe(true);
  expect(rankEffectText(id, level)).toBeTruthy();
  const rows = history(id, level);
  expect(researchAt(rows, AT - 1).has(id)).toBe(false);
  expect(researchAt(rows, AT).get(id)).toBe(level);
  const before = probe(id, level - 1, level),
    after = probe(id, level, level);
  expect(after).not.toEqual(before);
});
it('provides a building category for every scout egg', () => {
  for (const { reward } of SCOUT_MISSIONS)
    if (reward.type === 'egg') {
      const types = habitatTypesForSpecies(getDinosaurById(reward.speciesId));
      expect(types.filter((id) => getBuildingById(id))).not.toHaveLength(0);
    }
});

it('applies the completed lab and culture bonuses once, rounding up only at the end', () => {
  const base = { gold: 100, ingredients: [], durationSeconds: 3601 };
  const levels = new Map([['gene-culture', 5]]);
  expect(synthesisTerms(base, new Map(), 1)).toEqual(base);
  expect(synthesisTerms(base, levels, 25).durationSeconds).toEqual(Math.ceil(3601 * 0.684));
  expect(
    synthesisTerms(base, levels, 25, { legendary: false, registered: true }).durationSeconds,
  ).toEqual(Math.ceil(3601 * 0.684));
});
