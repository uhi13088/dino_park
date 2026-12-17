import { getScoutMission, SCOUT_REGIONS } from '@dino-park/game-data';
import { EARLY_SYNTHESIS_SAFETY_FLAG } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { AT, building, dinosaur } from '../park/park-admission.fixtures';
import { GLACIER_STORY_MISSION, GLACIER_STORY_SPOT_ID } from '../story/personal-story-definitions';
import { FIGURE_ACTIVITY } from './great-figure-activity';
import { completedCareerGpGrants, safeSecurityGpActivities } from './great-figure-career-gp';

const now = new Date(AT + 60_000);
const earlier = new Date(AT);
const expiredAfterClaim = new Date(AT + 30_000);
const future = new Date(AT + 90_000);

it('settles actual reports, each care species and archived story keys without duplicates', async () => {
  const spot = SCOUT_REGIONS.flatMap(({ spots }) => spots).find(({ stars }) => stars === 1)!;
  const mission = getScoutMission(spot.missionIds[0])!;
  const report = {
    spotId: spot.id,
    missionId: mission.id,
    claimedAt: earlier,
    completesAt: earlier,
  };
  const db = {
    scoutAssignment: {
      findMany: jest.fn().mockResolvedValue([
        { ...report, id: 'report-1' },
        { ...report, id: 'report-2' },
        { ...report, id: 'pending', claimedAt: null },
        { ...report, id: 'premature', completesAt: expiredAfterClaim },
        { ...report, id: 'future', claimedAt: future, completesAt: future },
        { ...report, id: 'wrong-location', spotId: 'nonexistent' },
        {
          ...report,
          id: 'discovery',
          spotId: 'submarine-canyon',
          missionId: 'discovery:submarine-canyon',
        },
        { ...report, id: 'wrong-discovery', missionId: 'discovery:submarine-canyon' },
        {
          ...report,
          id: 'glacier',
          spotId: GLACIER_STORY_SPOT_ID,
          missionId: GLACIER_STORY_MISSION.id,
        },
      ]),
    },
    storyProgress: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { chapterId: 'prologue' },
          { chapterId: 'chapter-1' },
          { chapterId: 'epilogue' },
          { chapterId: 's1-ch5' },
          { chapterId: 's2-5' },
          { chapterId: 'side-rex-secret' },
          { chapterId: 'never-published' },
        ]),
    },
    storyFlag: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { flagId: EARLY_SYNTHESIS_SAFETY_FLAG },
          { flagId: 'season-chapter-season-1-s1-ch5' },
          { flagId: 'season-chapter-season-1-s1-ch4' },
        ]),
    },
    greatFigureActivity: {
      findMany: jest.fn().mockResolvedValue([
        { key: FIGURE_ACTIVITY.themedAdmission, subjectId: 'first' },
        { key: FIGURE_ACTIVITY.feed, subjectId: 'owned' },
        { key: FIGURE_ACTIVITY.feed, subjectId: 'released-before-evidence' },
        { key: FIGURE_ACTIVITY.careerFedSpecies, subjectId: 'parasaurolophus' },
        { key: FIGURE_ACTIVITY.careerFedSpecies, subjectId: 'hybrid-not-published' },
        { key: FIGURE_ACTIVITY.careerInteractedSpecies, subjectId: 'parasaurolophus' },
        { key: FIGURE_ACTIVITY.careerStressFreeSpecies, subjectId: 'hybrid-published' },
        { key: FIGURE_ACTIVITY.careerSafeSpecies, subjectId: 'plesiosaurus' },
        { key: FIGURE_ACTIVITY.careerSafeSpecies, subjectId: 'plesiosaurus' },
        { key: FIGURE_ACTIVITY.careerSafeSpecies, subjectId: 'mosasaurus' },
        { key: FIGURE_ACTIVITY.careerSafeSpecies, subjectId: 'tylosaurus' },
        { key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: '1' },
        { key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: '2' },
        { key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: '999' },
      ]),
    },
    dinosaur: {
      findMany: jest.fn().mockResolvedValue([{ id: 'owned', speciesId: 'parasaurolophus' }]),
    },
    experimentalHybridLineage: {
      findMany: jest.fn().mockResolvedValue([{ id: 'hybrid-published' }]),
    },
  };

  const grants = await completedCareerGpGrants(
    db as unknown as Prisma.TransactionClient,
    'player',
    { id: 'park', totalVisitors: 249 },
    now,
  );
  const byKey = Object.fromEntries(grants.map(({ key, points }) => [key, points]));
  const missionPoints = Math.max(1, Math.floor(mission.seconds / 120));
  expect(byKey).toEqual({
    'management:visitors': 20,
    'management:theme:first': 100,
    'exploration:report:report-1': missionPoints,
    'exploration:report:report-2': missionPoints,
    'exploration:report:glacier': 60,
    'exploration:report:discovery': 35,
    'exploration:spot:submarine-canyon': 35,
    [`exploration:spot:${spot.id}`]: 15,
    [`exploration:spot:${GLACIER_STORY_SPOT_ID}`]: 35,
    'husbandry:career-fed-species:parasaurolophus': 100,
    'husbandry:career-interacted-species:parasaurolophus': 50,
    'medical:career-stress-free-species:hybrid-published': 100,
    'security:safety:first': 200,
    'security:safe-species:plesiosaurus': 150,
    'security:safe-species:mosasaurus': 150,
    'security:safe-species:tylosaurus': 150,
    'security:three-species': 300,
    'security:center:1': 100,
    'security:center:2': 150,
    'legacy:both-seasons': 500,
    'legacy:story:prologue': 100,
    'legacy:story:chapter-1': 500,
    'legacy:story:epilogue': 1_000,
    'legacy:story:s1-ch5': 500,
    'legacy:story:s1-ch4': 500,
    'legacy:story:s2-5': 500,
    'legacy:story:side-rex-secret': 1_000,
  });
  expect(grants).toHaveLength(Object.keys(byKey).length);
  expect(grants.filter(({ repeatable }) => repeatable)).toEqual([
    { track: 'management', key: 'management:visitors', points: 20, repeatable: true },
  ]);
  expect(db.experimentalHybridLineage.findMany).toHaveBeenCalledWith({
    where: {
      id: { in: expect.arrayContaining(['hybrid-published', 'hybrid-not-published']) },
      artworkState: 'ready',
      discoveredBy: { not: null },
    },
    select: { id: true },
  });
});

it('checks the security center in service and counts only watched risky species', () => {
  const park = {
    buildings: [
      {
        ...building('security', 'operation-security-center', 3, 3),
        level: 5,
        status: 'UPGRADING' as const,
        completesAt: future,
      },
    ],
    dinosaurs: [
      dinosaur('para', 'parasaurolophus'),
      dinosaur('marine', 'plesiosaurus'),
      dinosaur('unwatched', 'ichthyosaurus'),
    ],
  };
  expect(safeSecurityGpActivities(park, new Set(), now)).toEqual([]);
  expect(safeSecurityGpActivities(park, new Set(['para']), now)).toEqual([]);
  const watched = new Set(['para', 'marine']);
  const evidence = [
    { key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: '1' },
    { key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: '2' },
    { key: FIGURE_ACTIVITY.careerSafeSpecies, subjectId: 'plesiosaurus' },
  ];
  expect(safeSecurityGpActivities(park, watched, now)).toEqual(evidence);
  expect(safeSecurityGpActivities(park, watched, future)).toEqual(
    expect.arrayContaining([
      ...evidence,
      { key: FIGURE_ACTIVITY.careerSafeCenterLevel, subjectId: '5' },
    ]),
  );
});
