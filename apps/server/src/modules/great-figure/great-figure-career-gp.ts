import { visitorCareerProgress } from '@dino-park/shared';
import {
  SECURITY_CENTER_TYPE_ID,
  STORY_CHAPTERS,
  getDinosaurById,
  getScoutMission,
  getScoutSpot,
} from '@dino-park/game-data';
import {
  EARLY_SYNTHESIS_SAFETY_FLAG,
  GREAT_FIGURE_CAREER_GP_REWARDS,
  type GreatFigureNewPointTrack,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { dinosaurExhibitRiskPoints, type AdmissionWorld } from '../park/park-admission.logic';
import {
  GLACIER_STORY_MISSION,
  GLACIER_STORY_SPOT_ID,
  PERSONAL_STORY_CHAPTERS,
  legacySeasonFlagId,
} from '../story/personal-story-definitions';
import { FIGURE_ACTIVITY, type FigureActivity } from './great-figure-activity';
import { completedFigureBuildingLevel } from './great-figure-qualification';
import { discoverySite } from '../exploration/scout-discovery-id';

const rewards = GREAT_FIGURE_CAREER_GP_REWARDS;

export type CareerGpGrant = {
  key: string;
  points: number;
  track: GreatFigureNewPointTrack;
  repeatable?: boolean;
};

const storyPoints = new Map<string, number>(
  STORY_CHAPTERS.map(({ id }) => [
    id,
    id === 'prologue'
      ? rewards.legacy.prologue
      : id === 'epilogue'
        ? rewards.legacy.epilogue
        : rewards.legacy.chapter,
  ]),
);
for (const { id, group } of PERSONAL_STORY_CHAPTERS)
  storyPoints.set(id, group === 'season' ? rewards.legacy.chapter : rewards.legacy.followup);

const archivedStoryIds = new Map(
  PERSONAL_STORY_CHAPTERS.flatMap((story) =>
    story.season === 1 ? [[legacySeasonFlagId(story.id), story.id] as const] : [],
  ),
);

const careEvents = [
  {
    recordedKey: FIGURE_ACTIVITY.feed,
    speciesKey: FIGURE_ACTIVITY.careerFedSpecies,
    track: 'husbandry',
    points: rewards.husbandry.firstFeed,
  },
  {
    recordedKey: FIGURE_ACTIVITY.interact,
    speciesKey: FIGURE_ACTIVITY.careerInteractedSpecies,
    track: 'husbandry',
    points: rewards.husbandry.firstInteraction,
  },
  {
    recordedKey: FIGURE_ACTIVITY.stressFree,
    speciesKey: FIGURE_ACTIVITY.careerStressFreeSpecies,
    track: 'medical',
    points: rewards.medical.firstStressFree,
  },
] as const;
const careRecordKeys = careEvents.map(({ recordedKey }) => recordedKey);
const activityKeys = [
  ...careEvents.flatMap(({ recordedKey, speciesKey }) => [recordedKey, speciesKey]),
  FIGURE_ACTIVITY.careerSafeSpecies,
  FIGURE_ACTIVITY.careerSafeCenterLevel,
  FIGURE_ACTIVITY.themedAdmission,
];

/** Older actions referenced the animal itself. Preserve the species before deleting that animal. */
export async function priorCareActivitiesBeforeRelease(
  tx: Prisma.TransactionClient,
  userId: string,
  dinosaur: { id: string; speciesId: string },
): Promise<FigureActivity[]> {
  const rows = await tx.greatFigureActivity.findMany({
    where: { userId, subjectId: dinosaur.id, key: { in: [...careRecordKeys] } },
    select: { key: true },
  });
  const recorded = new Set(rows.map(({ key }) => key));
  return careEvents.flatMap(({ recordedKey, speciesKey }) =>
    recorded.has(recordedKey) ? [{ key: speciesKey, subjectId: dinosaur.speciesId }] : [],
  );
}

/** A paid visit to a safe exhibit verifies the highest completed center level in service. */
export function safeSecurityGpActivities(
  park: Pick<AdmissionWorld, 'buildings' | 'dinosaurs'>,
  watchedSafeDinosaurIds: ReadonlySet<string>,
  at: Date,
): FigureActivity[] {
  if (!watchedSafeDinosaurIds.size) return [];
  const level = park.buildings.reduce(
    (highest, building) =>
      building.typeId === SECURITY_CENTER_TYPE_ID
        ? Math.max(highest, completedFigureBuildingLevel(building, at))
        : highest,
    0,
  );
  if (!level) return [];

  const species = new Set<string>();
  for (const dinosaur of park.dinosaurs)
    if (watchedSafeDinosaurIds.has(dinosaur.id) && dinosaurExhibitRiskPoints(dinosaur) > 0)
      species.add(dinosaur.speciesId);
  if (!species.size) return [];

  return [
    ...rewards.security.centerMilestones.flatMap(({ minimumLevel }) =>
      minimumLevel <= level
        ? [{ key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: String(minimumLevel) }]
        : [],
    ),
    ...[...species].map((subjectId) => ({ key: FIGURE_ACTIVITY.careerSafeSpecies, subjectId })),
  ];
}

type PaidScoutReport = {
  id: string;
  missionId: string;
  spotId: string;
  claimedAt: Date | null;
  completesAt: Date;
};

function explorationGrants(reports: readonly PaidScoutReport[], at: Date): CareerGpGrant[] {
  const grants: CareerGpGrant[] = [];
  const awardedSpots = new Set<string>();
  const { secondsPerPoint, minimumPoints, firstSpotByStars } = rewards.exploration;
  for (const report of reports) {
    if (!report.claimedAt || report.claimedAt > at || report.completesAt > report.claimedAt)
      continue;
    const isGlacier =
      report.missionId === GLACIER_STORY_MISSION.id && report.spotId === GLACIER_STORY_SPOT_ID;
    const spot = getScoutSpot(report.spotId);
    const mission = isGlacier
      ? GLACIER_STORY_MISSION
      : spot?.missionIds.includes(report.missionId)
        ? getScoutMission(report.missionId)
        : discoverySite(report.missionId, report.spotId);
    if (!mission) continue;
    grants.push({
      track: 'exploration',
      key: `exploration:report:${report.id}`,
      points: Math.max(minimumPoints, Math.floor(mission.seconds / secondsPerPoint)),
    });
    const stars = isGlacier ? 3 : spot?.stars;
    const spotPoints = stars ? firstSpotByStars[stars - 1] : undefined;
    if (spotPoints && !awardedSpots.has(report.spotId)) {
      awardedSpots.add(report.spotId);
      grants.push({
        track: 'exploration',
        key: `exploration:spot:${report.spotId}`,
        points: spotPoints,
      });
    }
  }
  return grants;
}

export async function completedCareerGpGrants(
  tx: Prisma.TransactionClient,
  userId: string,
  park: { id: string; totalVisitors: number },
  at: Date,
): Promise<CareerGpGrant[]> {
  const [activities, progress, flags, reports] = await Promise.all([
    tx.greatFigureActivity.findMany({
      where: { userId, key: { in: activityKeys }, recordedAt: { lte: at } },
      select: { key: true, subjectId: true },
    }),
    tx.storyProgress.findMany({
      where: {
        userId,
        completed: true,
        chapterId: { in: [...storyPoints.keys()] },
        updatedAt: { lte: at },
      },
      select: { chapterId: true },
    }),
    tx.storyFlag.findMany({
      where: {
        userId,
        flagId: { in: [EARLY_SYNTHESIS_SAFETY_FLAG, ...archivedStoryIds.keys()] },
        value: { equals: true },
        createdAt: { lte: at },
      },
      select: { flagId: true },
    }),
    tx.scoutAssignment.findMany({
      where: { scout: { parkId: park.id }, claimedAt: { lte: at }, completesAt: { lte: at } },
      select: { id: true, missionId: true, spotId: true, claimedAt: true, completesAt: true },
    }),
  ]);
  const grants = explorationGrants(reports, at);
  const firstThemed = activities.some(({ key }) => key === FIGURE_ACTIVITY.themedAdmission);
  const { firstTheme } = rewards.management;
  const visitorGp = visitorCareerProgress(park.totalVisitors).points;
  if (visitorGp > 0)
    grants.push({
      track: 'management',
      key: 'management:visitors',
      points: visitorGp,
      repeatable: true,
    });
  if (firstThemed)
    grants.push({ track: 'management', key: 'management:theme:first', points: firstTheme });

  const completed = new Set(progress.map(({ chapterId }) => chapterId));
  for (const { flagId } of flags) {
    const archivedId = archivedStoryIds.get(flagId);
    if (archivedId) completed.add(archivedId);
    if (flagId === EARLY_SYNTHESIS_SAFETY_FLAG)
      grants.push({
        track: 'security',
        key: 'security:safety:first',
        points: rewards.security.firstSafetyCheck,
      });
  }
  if (completed.has('s1-ch5') && completed.has('s2-5'))
    grants.push({
      track: 'legacy',
      key: 'legacy:both-seasons',
      points: rewards.legacy.bothSeasons,
    });
  for (const id of completed) {
    const points = storyPoints.get(id);
    if (points) grants.push({ track: 'legacy', key: `legacy:story:${id}`, points });
  }

  const priorDinosaurIds = new Set(
    activities.flatMap(({ key, subjectId }) =>
      careRecordKeys.some((recorded) => recorded === key) ? [subjectId] : [],
    ),
  );
  const priorDinosaurSpecies = new Map(
    priorDinosaurIds.size
      ? (
          await tx.dinosaur.findMany({
            where: { parkId: park.id, id: { in: [...priorDinosaurIds] } },
            select: { id: true, speciesId: true },
          })
        ).map(({ id, speciesId }) => [id, speciesId] as const)
      : [],
  );
  const speciesGrants = new Map<string, CareerGpGrant & { speciesId: string }>();
  function collectSpeciesGrant(
    track: GreatFigureNewPointTrack,
    activity: string,
    speciesId: string | undefined,
    points: number,
  ) {
    if (!speciesId) return;
    const key = `${track}:${activity}:${speciesId}`;
    speciesGrants.set(key, { track, key, points, speciesId });
  }
  for (const { key, subjectId } of activities) {
    const care = careEvents.find(
      ({ recordedKey, speciesKey }) => recordedKey === key || speciesKey === key,
    );
    if (care) {
      const speciesId = care.speciesKey === key ? subjectId : priorDinosaurSpecies.get(subjectId);
      collectSpeciesGrant(care.track, care.speciesKey, speciesId, care.points);
    } else if (key === FIGURE_ACTIVITY.careerSafeSpecies) {
      collectSpeciesGrant('security', 'safe-species', subjectId, rewards.security.firstSafeSpecies);
    } else if (key === FIGURE_ACTIVITY.careerSafeCenterLevel) {
      const milestone = rewards.security.centerMilestones.find(
        ({ minimumLevel }) => String(minimumLevel) === subjectId,
      );
      if (milestone)
        grants.push({
          track: 'security',
          key: `security:center:${subjectId}`,
          points: milestone.points,
        });
    }
  }
  const experimentalIds = new Set(
    [...speciesGrants.values()].flatMap(({ speciesId }) =>
      speciesId.startsWith('hybrid-') && !getDinosaurById(speciesId) ? [speciesId] : [],
    ),
  );
  const published = new Set(
    experimentalIds.size
      ? (
          await tx.experimentalHybridLineage.findMany({
            where: {
              id: { in: [...experimentalIds] },
              artworkState: 'ready',
              discoveredBy: { not: null },
            },
            select: { id: true },
          })
        ).map(({ id }) => id)
      : [],
  );
  for (const { speciesId, ...grant } of speciesGrants.values())
    if (getDinosaurById(speciesId) || published.has(speciesId)) grants.push(grant);
  if (
    new Set(grants.filter((g) => g.key.startsWith('security:safe-species:')).map((g) => g.key))
      .size >= 3
  )
    grants.push({
      track: 'security',
      key: 'security:three-species',
      points: rewards.security.firstThreeSafeSpecies,
    });
  return grants;
}
