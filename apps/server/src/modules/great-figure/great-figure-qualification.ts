import {
  FIGURE_REQUIREMENT_LABELS,
  THEMED_EXHIBITION_RESEARCH,
  SCOUT_REGIONS,
  getBuildingById,
  getDinosaurById,
  getDinosaurOrigin,
  resolveDinosaurSpecies,
  getScoutMission,
} from '@dino-park/game-data';
import {
  BuildingCategory,
  DinosaurCategory,
  DinosaurOrigin,
  EARLY_SYNTHESIS_SAFETY_FLAG,
} from '@dino-park/shared';
import type { Building, Prisma } from '@prisma/client';
import {
  admissionSnapshot,
  completionTime,
  firstExhibitionSelection,
  footprint,
} from '../park/park-admission.logic';
import { completedTechnologyLevels } from '../research/technology-progress';
import { GLACIER_STORY_MISSION_ID } from '../story/personal-story-definitions';
import { completedMainStoryScene } from '../story/story-scene-progress';
import { FIGURE_ACTIVITY } from './great-figure-activity';
import { discoverySite } from '../exploration/scout-discovery-id';

export { FIGURE_REQUIREMENT_LABELS };

export function completedFigureBuildingLevel(
  building: Pick<Building, 'typeId' | 'level' | 'status' | 'createdAt' | 'completesAt'>,
  now: Date,
) {
  const at = now.getTime();
  if (building.createdAt.getTime() > at) return 0;
  if (building.status === 'ACTIVE' || (completionTime(building) ?? Infinity) <= at)
    return building.level;
  return building.status === 'UPGRADING' ? building.level - 1 : 0;
}

const nextToRoad = (building: Building, connectedRoad: ReadonlySet<string>) =>
  footprint(building).some(({ x, y }) =>
    [`${x - 1},${y}`, `${x + 1},${y}`, `${x},${y - 1}`, `${x},${y + 1}`].some((tile) =>
      connectedRoad.has(tile),
    ),
  );

export function hasFigureRoadOrnament(buildings: readonly Pick<Building, 'typeId'>[]) {
  return buildings.some(
    ({ typeId }) => typeId === 'decoration-dino-statue' || typeId === 'decoration-street-lamp',
  );
}

const spotIds = (regionId: string) =>
  new Set(SCOUT_REGIONS.find(({ id }) => id === regionId)?.spots.map(({ id }) => id));
const cliffSpots = spotIds('cliffs');
const caveSpots = spotIds('mineral-cave');

export async function syncFigureQualifications(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<Set<string>> {
  const now = new Date();
  const [park, qualified, progress, flags, activities, hatches, reports, priorReports] =
    await Promise.all([
      tx.park.findUnique({
        where: { userId },
        include: {
          firstSynthesis: firstExhibitionSelection,
          buildings: true,
          dinosaurs: { where: { isRelief: false } },
          dinosaurCollections: { select: { speciesId: true } },
          technologyResearch: {
            where: { completesAt: { lte: now } },
            select: { technologyId: true, level: true, completesAt: true },
          },
        },
      }),
      tx.greatFigureQualification.findMany({ where: { userId }, select: { figureId: true } }),
      tx.storyProgress.findMany({
        where: { userId },
        select: { chapterId: true, sceneId: true, completed: true, choices: true },
      }),
      tx.storyFlag.findMany({
        where: {
          userId,
          flagId: { in: [EARLY_SYNTHESIS_SAFETY_FLAG, 'season-chapter-season-1-s1-ch5'] },
          value: { equals: true },
        },
        select: { flagId: true },
      }),
      tx.greatFigureActivity.findMany({
        where: { userId },
        select: { key: true, subjectId: true },
      }),
      tx.hatchingQueue.findMany({
        where: { userId, claimedDinosaurId: { not: null } },
        select: { claimedDinosaurId: true },
      }),
      tx.scoutAssignment.findMany({
        where: { scout: { park: { userId } }, claimedAt: { not: null } },
        select: { spotId: true, missionId: true, reward: true },
      }),
      tx.exploration.count({ where: { userId, status: 'CLAIMED' } }),
    ]);
  const known = new Set(qualified.map(({ figureId }) => figureId));
  if (!park || known.size === Object.keys(FIGURE_REQUIREMENT_LABELS).length) return known;

  const chapters = new Map(progress.map((row) => [row.chapterId, row]));
  const completed = (chapterId: string) => Boolean(chapters.get(chapterId)?.completed);
  const scene = (chapterId: string, id: string) =>
    completedMainStoryScene(chapters.get(chapterId), id);
  const requiredFlags = new Set(flags.map(({ flagId }) => flagId));
  const research = completedTechnologyLevels(park.technologyResearch, now);
  const taught = (id: string, rank: number) => (research.get(id) ?? 0) >= rank;
  const built = park.buildings.filter((b) => completedFigureBuildingLevel(b, now) > 0);
  const hasBuilding = (type: string, level = 1) =>
    built.some(
      (building) =>
        building.typeId === type && completedFigureBuildingLevel(building, now) >= level,
    );
  const habitatAtLevel = (level: number) =>
    built.some(
      (building) =>
        getBuildingById(building.typeId)?.category === BuildingCategory.DINOSAUR &&
        !['habitat-marine-aquarium', 'habitat-pterosaur-dome'].includes(building.typeId) &&
        completedFigureBuildingLevel(building, now) >= level,
    );
  const subjects = (key: string) =>
    activities.filter((event) => event.key === key).map(({ subjectId }) => subjectId);
  const builtIds = new Set([
    ...built.map(({ id }) => id),
    ...subjects(FIGURE_ACTIVITY.builtFacility),
  ]);
  const feed = subjects(FIGURE_ACTIVITY.feed);
  const interactions = subjects(FIGURE_ACTIVITY.interact);
  const caredFor = new Set([...feed, ...interactions]);
  const categories = park.dinosaurs.map((dinosaur) => resolveDinosaurSpecies(dinosaur)?.category);
  const ownsThree = (category: DinosaurCategory) =>
    categories.filter((item) => item === category).length >= 3;
  const allRegistered = new Set(park.dinosaurCollections.map(({ speciesId }) => speciesId));
  const registered = [...allRegistered].flatMap((id) => getDinosaurById(id) ?? []);
  const experimentalIds = [...allRegistered].filter(
    (id) => id.startsWith('hybrid-') && !getDinosaurById(id),
  );
  const experimentalCount = experimentalIds.length
    ? await tx.experimentalHybridLineage.count({
        where: { id: { in: experimentalIds }, artworkState: 'ready' },
      })
    : 0;
  const speciesCount = registered.length + experimentalCount;
  const hybridCount =
    registered.filter((item) => getDinosaurOrigin(item) === DinosaurOrigin.HYBRID).length +
    experimentalCount;
  const ornamentCount = built.filter(
    ({ typeId }) => getBuildingById(typeId)?.category === BuildingCategory.DECORATION,
  ).length;
  const requireRoad = hasFigureRoadOrnament(built);
  const connectedRoad = new Set(
    requireRoad
      ? admissionSnapshot(park, now.getTime()).connectedRoadTiles.map(({ x, y }) => `${x},${y}`)
      : [],
  );
  const ornamentsAlongRoad = (typeId: string) =>
    built.filter((building) => building.typeId === typeId && nextToRoad(building, connectedRoad))
      .length;
  const hasThemedAdmission = subjects(FIGURE_ACTIVITY.themedAdmission).length > 0;

  const evaluation: Record<string, boolean> = {
    'gf-001': completed('prologue'),
    'gf-002': scene('chapter-3', 'ch3-scene-2'),
    'gf-003': scene('chapter-3', 'ch3-scene-5') && hatches.length > 0,
    'gf-004': Boolean(park.firstSynthesis?.claimedAt),
    'gf-005': speciesCount >= 30,
    'gf-006': speciesCount >= 20,
    'gf-007': completed('side-lewis-accountability'),
    'gf-008': scene('chapter-5', 'ch5-scene-4'),
    'gf-009': subjects(FIGURE_ACTIVITY.forestAdmission).length > 0,
    'gf-010': hybridCount >= 3,
    'gf-011': scene('chapter-1', 'ch1-scene-1'),
    'gf-012': built.some((building) => completedFigureBuildingLevel(building, now) >= 10),
    'gf-013': scene('chapter-5', 'ch5-scene-3'),
    'gf-014': ornamentCount >= 10,
    'gf-015': scene('chapter-4', 'ch4-scene-2'),
    'gf-016': taught('care-aerial', 1) && hasBuilding('habitat-pterosaur-dome'),
    'gf-017': builtIds.size >= 20,
    'gf-018': park.totalAdmissionGold >= 1_000_000,
    'gf-019': speciesCount >= 50,
    'gf-020': hasThemedAdmission,
    'gf-021': park.totalAdmissionGold >= 50_000,
    'gf-022': taught('ops-marketing', 1) && park.totalVisitors >= 5000,
    'gf-023':
      hasBuilding('amenity-info-center') && ornamentsAlongRoad('decoration-dino-statue') > 0,
    'gf-024': park.level >= 20,
    'gf-025': scene('chapter-2', 'ch2-scene-4') && reports.length + priorReports > 0,
    'gf-026': scene('chapter-4', 'ch4-scene-1'),
    'gf-027':
      taught('care-aerial', 1) &&
      reports.some(({ spotId, missionId, reward }) => {
        if (!cliffSpots.has(spotId)) return false;
        const site = discoverySite(missionId, spotId);
        const mission = site
          ? site.candidates.find(
              (c) =>
                reward &&
                typeof reward === 'object' &&
                !Array.isArray(reward) &&
                reward.type === 'egg' &&
                reward.speciesId === c.speciesId,
            )?.mission
          : getScoutMission(missionId);
        return (
          mission?.reward.type === 'egg' &&
          getDinosaurById(mission.reward.speciesId)?.category === DinosaurCategory.PTEROSAUR
        );
      }),
    'gf-028': reports.filter(({ spotId }) => caveSpots.has(spotId)).length >= 10,
    'gf-029': taught('exp-wetland-crossing', 1),
    'gf-030': reports.some(({ missionId }) => missionId === GLACIER_STORY_MISSION_ID),
    'gf-031': scene('chapter-2', 'ch2-scene-2') && interactions.length > 0,
    'gf-032': subjects(FIGURE_ACTIVITY.herbivoreFeed).length > 0,
    'gf-033': ownsThree(DinosaurCategory.CARNIVORE),
    'gf-034': scene('chapter-4', 'ch4-scene-2') && ownsThree(DinosaurCategory.MARINE),
    'gf-035': ownsThree(DinosaurCategory.PTEROSAUR),
    'gf-036': hatches.some(
      ({ claimedDinosaurId }) => claimedDinosaurId !== null && caredFor.has(claimedDinosaurId),
    ),
    'gf-037':
      hasThemedAdmission && taught(THEMED_EXHIBITION_RESEARCH, 2) && park.totalVisitors >= 10_000,
    'gf-038': habitatAtLevel(10) && taught('care-upkeep', 2),
    'gf-039': caredFor.size >= 5 && taught('care-interaction', 1),
    'gf-040':
      hasBuilding('production-feed-factory') && taught('care-nutrition', 1) && feed.length > 0,
    'gf-041': habitatAtLevel(5) && taught('care-adaptation', 5),
    'gf-042': subjects(FIGURE_ACTIVITY.stressFree).length >= 5,
    'gf-043': requiredFlags.has(EARLY_SYNTHESIS_SAFETY_FLAG),
    'gf-044': hasBuilding('habitat-carnivore', 5) || hasBuilding('habitat-carnivore-hybrid', 5),
    'gf-045': hasBuilding('operation-security-center', 5) && taught('care-isolation', 1),
    'gf-046':
      hasBuilding('operation-security-center', 2) &&
      ornamentsAlongRoad('decoration-street-lamp') >= 3,
    'gf-047': completed('s1-ch5') || requiredFlags.has('season-chapter-season-1-s1-ch5'),
    'gf-048': completed('s2-5'),
    'gf-049': completed('side-rex-secret'),
    'gf-050': completed('side-true-successor'),
  };
  const fresh = Object.entries(evaluation)
    .filter(([id, reached]) => reached && !known.has(id))
    .map(([figureId]) => ({ userId, figureId }));
  if (fresh.length) {
    await tx.greatFigureQualification.createMany({ data: fresh, skipDuplicates: true });
    for (const { figureId } of fresh) known.add(figureId);
  }
  return known;
}
