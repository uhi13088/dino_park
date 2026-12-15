import {
  completedGrowthFacilityRank,
  countGrowthExhibitAchievements,
  countGrowthFacilityRanks,
  countGrowthSurveyReports,
  growthExhibitEvidencePrefixes,
  growthFacilityFlagPrefix,
} from './park-growth-evidence';
import {
  FEED_FACTORY_FIRST_HARVEST_FLAG,
  FEED_FACTORY_TYPE_ID,
  getDinosaurById,
  getEarlyProductionRecipe,
  getScoutMission,
  getSynthesisRecipe,
  getTechnology,
  GOLD_VAULT_ID,
  growthFacilityHasCompletedLevel,
  PARK_GROWTH_CONNECTED_EXHIBIT_TARGETS,
  PARK_MIDGAME_GROWTH,
} from '@dino-park/game-data';
import {
  PARK_GROWTH_CARRYOVER_GOAL_ID,
  PARK_ADMISSION,
  getParkLevelExperience,
  type ParkGrowthAlternativeView,
  type ParkGrowthCondition,
  type ParkMidgameGrowthDefinition,
  type ParkMidgameGrowthResponse,
} from '@dino-park/shared';
import type { Building, Prisma } from '@prisma/client';
import { completedTechnologyLevels, isConnectedResearch } from '../research/technology-progress';
import { qualifyingPersonalExhibitIds } from '../story/story-scene-gates';
import {
  admissionResearch,
  admissionSnapshot,
  firstExhibitionSelection,
} from './park-admission.logic';
import {
  activeViewingCrowdingImprovements,
  connectedExhibitsGrowthFlag,
  EXPANDED_HABITAT_OBSERVATION_FLAG,
  viewingGrowthFlagPrefix,
  viewingImprovementGrowthFlag,
} from './park-growth-operations.logic';
import { progressOf, journal, OutcomeLedger } from './park-outcomes';
import { surveyHint } from './survey-outcome';
import { facilityResultPrefix, levelActionId, levelEntryId } from './late-guide-progress';
import { getStorageLimits } from '../economy/park-storage-limits';
import { getParkOccupancy, hasGoldRoomForTicket } from './park-operations.service';

type Tx = Prisma.TransactionClient;
type Facility = Extract<ParkGrowthCondition, { kind: 'building' }>;

const facilities = PARK_MIDGAME_GROWTH.flatMap(({ goals }) =>
  goals.flatMap(({ alternatives }) =>
    alternatives.filter((item): item is Facility => item.kind === 'building'),
  ),
);
const playableFacilities = new Set([
  'research-dna-lab',
  'production-warehouse',
  'visitor-viewing-platform',
  FEED_FACTORY_TYPE_ID,
  'operation-security-center',
  PARK_ADMISSION.entranceTypeId,
  GOLD_VAULT_ID,
  'habitat-forest',
]);
const facilityFlagId = ({ typeId, level }: Pick<Facility, 'typeId' | 'level'>) =>
  `${growthFacilityFlagPrefix}${typeId}-${level}-v1`;

export async function retainDemolishedGrowthFacility(
  tx: Tx,
  userId: string,
  building: Pick<Building, 'typeId' | 'status' | 'level'>,
) {
  const flagIds = new Set(
    facilities
      .filter(
        ({ typeId, level }) =>
          typeId === building.typeId && growthFacilityHasCompletedLevel(building, level),
      )
      .map(facilityFlagId),
  );
  const completedRank = completedGrowthFacilityRank(building);
  if (completedRank) flagIds.add(facilityFlagId({ typeId: building.typeId, level: completedRank }));
  if (flagIds.size)
    await tx.storyFlag.createMany({
      data: [...flagIds].map((flagId) => ({ userId, flagId, value: true })),
      skipDuplicates: true,
    });
}

function isRecord(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matchesDispatchReward(
  condition: Extract<ParkGrowthCondition, { kind: 'dispatch' }>,
  actual: Prisma.JsonValue,
) {
  const expected = getScoutMission(condition.missionId)?.reward;
  if (!expected || !isRecord(actual)) return false;
  if (condition.reward === 'egg') {
    return (
      expected.type === 'egg' && actual.type === 'egg' && actual.speciesId === expected.speciesId
    );
  }
  if (expected.type !== 'materials' || actual.type !== 'materials' || !Array.isArray(actual.items))
    return false;
  const receivedItems = actual.items.filter(isRecord);
  return expected.items.some(({ material, quality }) =>
    receivedItems.some(
      (item) =>
        item.material === material &&
        item.quality === quality &&
        typeof item.amount === 'number' &&
        item.amount > 0,
    ),
  );
}

export async function readParkMidgameGrowth(
  tx: Tx,
  userId: string,
  now: Date,
  definition: ParkMidgameGrowthDefinition,
  receiptId: (goalId: string) => string,
) {
  const conditions = definition.goals.flatMap(({ alternatives }) => alternatives);
  const stageFacilities = conditions.filter(
    (condition): condition is Facility => condition.kind === 'building',
  );
  const missions = conditions.flatMap((condition) =>
    condition.kind === 'dispatch' ? [condition.missionId] : [],
  );
  const species = conditions.flatMap((condition) =>
    condition.kind === 'owned' || condition.kind === 'synthesis' ? [condition.speciesId] : [],
  );
  const technologies = conditions.flatMap((condition) =>
    condition.kind === 'research' ? [condition.technologyId] : [],
  );
  const hasExhibitGoals = conditions.some(({ kind }) => kind === 'connected-exhibits');
  const hasViewingGoals = conditions.some(({ kind }) => kind === 'viewing-improvements');
  const hasFacilityRankGoals = conditions.some(({ kind }) => kind === 'facility-ranks');
  const hasResearchRankGoals = conditions.some(({ kind }) => kind === 'research-ranks');
  const hasSurveyGoals = conditions.some(({ kind }) => kind === 'survey-reports');
  const hasExhibitAchievementGoals = conditions.some(({ kind }) => kind === 'exhibit-achievements');
  const park = await tx.park.findUniqueOrThrow({
    where: { userId },
    include: {
      firstSynthesis: firstExhibitionSelection,
      user: { select: { greatFigures: true, currency: { select: { gold: true } } } },
      growthClaims: {
        where: {
          OR: [
            {
              goalId: {
                in: [
                  ...definition.goals.map(({ id }) => receiptId(id)),
                  receiptId(PARK_GROWTH_CARRYOVER_GOAL_ID),
                  ...(definition.stage >= 20
                    ? [
                        levelEntryId(definition.stage),
                        levelActionId(definition.stage, 'operations'),
                        levelActionId(definition.stage, 'exploration'),
                        levelActionId(definition.stage, 'development'),
                      ]
                    : []),
                ],
              },
            },
            ...(definition.stage >= 20
              ? [
                  { goalId: { startsWith: facilityResultPrefix(definition.stage) } },
                  { goalId: { startsWith: 'result:' + definition.stage + ':' } },
                ]
              : []),
          ],
        },
        select: { goalId: true, xp: true, claimedAt: true },
      },
      buildings: true,
      technologyResearch: {
        where: {
          ...(hasResearchRankGoals || definition.stage >= 20
            ? {}
            : {
                OR: [
                  { technologyId: { in: technologies } },
                  ...(hasExhibitGoals || hasViewingGoals ? admissionResearch.where.OR : []),
                ],
              }),
          completesAt: { lte: now },
        },
        select: admissionResearch.select,
      },
      dinosaurs: {
        where:
          hasExhibitGoals || hasViewingGoals || definition.stage >= 20
            ? {}
            : { speciesId: { in: species } },
      },
      dinosaurCollections: { where: { speciesId: { in: species } }, select: { speciesId: true } },
    },
  });
  const milestoneFlags = [
    ...stageFacilities.map(facilityFlagId),
    ...(stageFacilities.some(({ typeId }) => typeId === FEED_FACTORY_TYPE_ID)
      ? [FEED_FACTORY_FIRST_HARVEST_FLAG]
      : []),
    ...(hasExhibitGoals
      ? PARK_GROWTH_CONNECTED_EXHIBIT_TARGETS.map(connectedExhibitsGrowthFlag)
      : []),
    ...(hasExhibitAchievementGoals ||
    conditions.some(({ kind }) => kind === 'expanded-habitat-observation')
      ? [EXPANDED_HABITAT_OBSERVATION_FLAG]
      : []),
  ];
  const [history, assignments, surveyReports] = await Promise.all([
    tx.storyFlag.findMany({
      where: {
        userId,
        OR: [
          { flagId: { in: milestoneFlags } },
          ...(hasViewingGoals ? [{ flagId: { startsWith: viewingGrowthFlagPrefix } }] : []),
          ...(hasFacilityRankGoals ? [{ flagId: { startsWith: growthFacilityFlagPrefix } }] : []),
          ...(hasExhibitAchievementGoals
            ? growthExhibitEvidencePrefixes.map((prefix) => ({ flagId: { startsWith: prefix } }))
            : []),
        ],
        value: { equals: true },
      },
      select: { flagId: true },
    }),
    missions.length
      ? tx.scoutAssignment.findMany({
          where: {
            scout: { parkId: park.id },
            missionId: { in: missions },
            claimedAt: { lte: now },
          },
          select: { missionId: true, reward: true },
        })
      : [],
    hasSurveyGoals
      ? tx.scoutAssignment.groupBy({
          by: ['missionId', 'spotId'],
          where: { scout: { parkId: park.id }, claimedAt: { lte: now } },
          _count: { _all: true },
        })
      : [],
  ]);
  const unlocked = park.level >= definition.stage && !!park.firstSynthesis?.claimedAt;
  const ownedSpecies = new Set(
    [...park.dinosaurs, ...park.dinosaurCollections].map(({ speciesId }) => speciesId),
  );
  const completedResearch = completedTechnologyLevels(park.technologyResearch, now);
  const recorded = new Set(history.map(({ flagId }) => flagId));
  const facilityRanks = hasFacilityRankGoals
    ? countGrowthFacilityRanks(park.buildings, recorded)
    : 0;
  const researchRanks = hasResearchRankGoals
    ? park.technologyResearch.filter(
        ({ technologyId, level, completesAt }) =>
          completesAt <= now && isConnectedResearch(technologyId, level),
      ).length
    : 0;
  const survey = countGrowthSurveyReports(surveyReports);
  const ledger = journal(park.growthJournal);
  const exhibitAchievements =
    park.growthJournal && definition.stage >= 20
      ? ledger.baseline + Object.values(ledger.earned).filter((l) => l > 0).length
      : hasExhibitAchievementGoals
        ? countGrowthExhibitAchievements(recorded)
        : 0;
  const at = now.getTime();
  const snapshot =
    hasExhibitGoals ||
    hasViewingGoals ||
    (definition.stage >= 20 && park.level === definition.stage && park.user?.currency)
      ? admissionSnapshot(park, at)
      : null;
  const currentConnectedExhibits =
    snapshot && !snapshot.isRecovery ? qualifyingPersonalExhibitIds(park, snapshot, at).size : 0;
  const connectedExhibits = Math.max(
    currentConnectedExhibits,
    ...PARK_GROWTH_CONNECTED_EXHIBIT_TARGETS.filter((amount) =>
      recorded.has(connectedExhibitsGrowthFlag(amount)),
    ),
  );
  const viewingImprovements = new Set(
    history
      .map(({ flagId }) => flagId)
      .filter((flagId) => flagId.startsWith(viewingGrowthFlagPrefix)),
  );
  const newViewingImprovements =
    snapshot && hasViewingGoals
      ? activeViewingCrowdingImprovements(
          snapshot,
          at,
          getParkOccupancy(park.visitorDepartures, at),
        )
          .map(viewingImprovementGrowthFlag)
          .filter((flagId) => !viewingImprovements.has(flagId))
      : [];
  const newConnectedMilestones = unlocked
    ? PARK_GROWTH_CONNECTED_EXHIBIT_TARGETS.filter((amount) => amount <= currentConnectedExhibits)
        .map(connectedExhibitsGrowthFlag)
        .filter((flagId) => !recorded.has(flagId))
    : [];
  const newMilestones = [...newConnectedMilestones, ...newViewingImprovements];
  if (newMilestones.length) {
    await tx.storyFlag.createMany({
      data: newMilestones.map((flagId) => ({ userId, flagId, value: true })),
      skipDuplicates: true,
    });
    for (const flagId of newViewingImprovements) viewingImprovements.add(flagId);
  }
  const receipts = new Map(park.growthClaims.map(({ goalId, xp }) => [goalId, xp]));
  const { requiredChoices = 0 } = definition;
  const choicesClaimed = definition.goals.filter(({ id }) => receipts.has(receiptId(id))).length;
  const goalsRemaining = Math.max(0, requiredChoices - choicesClaimed);
  const stageComplete = park.level >= definition.targetLevel;
  const used = park.growthClaims
    .find((r) => r.goalId.startsWith(facilityResultPrefix(park.level)))
    ?.goalId.split('|');
  const freshAction =
    definition.stage >= 20 && park.level === definition.stage
      ? used || receipts.has(levelActionId(park.level, 'operations'))
        ? 'operations'
        : receipts.has(levelActionId(park.level, 'exploration'))
          ? 'exploration'
          : receipts.has(levelActionId(park.level, 'development'))
            ? 'development'
            : 'needed'
      : undefined;
  // Read the current layout and feeding status even when admission settlement is paused.
  // All preview bookkeeping stays in the copy, including pending walks and congestion records.
  let progress = progressOf(ledger, park.level);
  let vault;
  if (freshAction === 'needed' && snapshot && park.user?.currency) {
    const entry =
      park.growthClaims.find((c) => c.goalId === levelEntryId(park.level))?.claimedAt.getTime() ??
      at;
    const copy = new OutcomeLedger(structuredClone(ledger), park.level, entry);
    const gold = park.user.currency.gold;
    const capacity = getStorageLimits(park.buildings, at, park.technologyResearch).goldCapacity;
    vault = {
      gold,
      capacity,
      paused: !hasGoldRoomForTicket(
        gold,
        capacity,
        snapshot.isRecovery ? 0 : PARK_ADMISSION.ticketPrice,
      ),
    };
    // Show which exhibits will qualify once the vault has room again.
    copy.begin(
      park,
      snapshot,
      at,
      getParkOccupancy(park.visitorDepartures, at),
      qualifyingPersonalExhibitIds(park, snapshot, at),
      true,
      true,
    );
    progress = progressOf(copy.data, park.level);
    if (progress.stable && !progress.areas.some((a) => a.id === progress.stable?.id))
      progress.stable.reason = '관리 전시의 관람길과 공룡 배치를 확인하세요.';
  }
  const awaitingAction = freshAction === 'needed' && goalsRemaining <= 1;
  const remainingXp = Math.max(
    0,
    getParkLevelExperience(definition.stage) - (park.level === definition.stage ? park.exp : 0),
  );

  function describe(condition: ParkGrowthCondition): ParkGrowthAlternativeView {
    const view = (
      label: string,
      complete: boolean,
      available = true,
      progress?: number,
    ): ParkGrowthAlternativeView => ({
      ...condition,
      label,
      status: complete ? 'complete' : available ? 'incomplete' : 'unavailable',
      ...(progress === undefined ? {} : { progress }),
    });
    switch (condition.kind) {
      case 'building': {
        const requiresHarvest = requiredChoices > 0 && condition.typeId === FEED_FACTORY_TYPE_ID;
        const available =
          playableFacilities.has(condition.typeId) &&
          (!requiresHarvest || getEarlyProductionRecipe(FEED_FACTORY_TYPE_ID)?.material === 'feed');
        const built =
          park.buildings.some(
            (building) =>
              building.typeId === condition.typeId &&
              growthFacilityHasCompletedLevel(building, condition.level),
          ) || recorded.has(facilityFlagId(condition));
        return view(
          `${condition.name} Lv.${condition.level} 완공${requiresHarvest ? ' 후 첫 사료 수확' : ''}`,
          available && built && (!requiresHarvest || recorded.has(FEED_FACTORY_FIRST_HARVEST_FLAG)),
          available,
        );
      }
      case 'research':
        return view(
          `${getTechnology(condition.technologyId)?.name ?? condition.technologyId} Lv.${condition.level} 완료`,
          (completedResearch.get(condition.technologyId) ?? 0) >= condition.level,
          isConnectedResearch(condition.technologyId, condition.level),
        );
      case 'dispatch': {
        const mission = getScoutMission(condition.missionId);
        return view(
          `${mission?.title ?? condition.missionId} 보상 수령`,
          assignments.some(
            ({ missionId, reward }) =>
              missionId === condition.missionId && matchesDispatchReward(condition, reward),
          ),
          !!mission,
        );
      }
      case 'owned':
        return view(
          `${getDinosaurById(condition.speciesId)?.nameKo ?? condition.speciesId} 개체 수령`,
          ownedSpecies.has(condition.speciesId),
          !!getDinosaurById(condition.speciesId),
        );
      case 'synthesis':
        return view(
          `${getDinosaurById(condition.speciesId)?.nameKo ?? condition.speciesId} 합성 결과 수령`,
          park.dinosaurCollections.some(({ speciesId }) => speciesId === condition.speciesId),
          getSynthesisRecipe(condition.speciesId)?.status === 'first_available',
        );
      case 'paid':
        return view(
          `누적 유료 입장 ${condition.amount.toLocaleString('ko-KR')}명`,
          park.totalVisitors >= condition.amount,
        );
      case 'connected-exhibits':
        return view(
          `공룡 전시 ${condition.amount}곳을 정문에 연결해 운영`,
          connectedExhibits >= condition.amount,
          true,
          Math.min(connectedExhibits, condition.amount),
        );
      case 'viewing-improvements':
        return view(
          `전시 ${condition.amount}곳의 관람 혼잡 완화`,
          viewingImprovements.size >= condition.amount,
          true,
          Math.min(viewingImprovements.size, condition.amount),
        );
      case 'expanded-habitat-observation':
        return view(
          '넓힌 서식지의 새 칸에 공룡을 배치하고 유료 관람 받기',
          recorded.has(EXPANDED_HABITAT_OBSERVATION_FLAG),
        );
      case 'facility-ranks':
        return view(
          `서로 다른 시설 종류와 강화 단계 ${condition.amount}건 완공`,
          facilityRanks >= condition.amount,
          true,
          Math.min(facilityRanks, condition.amount),
        );
      case 'research-ranks':
        return view(
          `서로 다른 기술과 단계 ${condition.amount}건 연구 완료`,
          researchRanks >= condition.amount,
          true,
          Math.min(researchRanks, condition.amount),
        );
      case 'survey-reports':
        return {
          ...view(
            `${condition.regions}개 지역 이상에서 조사 보고서 ${condition.amount}건 수령`,
            survey.reports >= condition.amount && survey.regions >= condition.regions,
            true,
            Math.min(survey.reports, condition.amount),
          ),
          regionsVisited: Math.min(survey.regions, condition.regions),
        };
      case 'exhibit-achievements':
        return view(
          `전시·관람 개선, 서비스 정착, 안정 운영 중 ${condition.amount}건 달성`,
          exhibitAchievements >= condition.amount,
          true,
          Math.min(exhibitAchievements, condition.amount),
        );
    }
  }

  const state: ParkMidgameGrowthResponse = {
    stage: definition.stage,
    unlocked,
    level: park.level,
    exp: park.exp,
    expForNextLevel: getParkLevelExperience(park.level),
    targetLevel: definition.targetLevel,
    ...(requiredChoices && {
      choices: {
        ...(freshAction && {
          freshAction,
          outcome: {
            ...progress,
            vault,
            field: surveyHint(park.level),
            reports: survey.reports,
            regions: survey.regions,
            result: park.growthClaims
              .find((g) => g.goalId.startsWith('result:' + park.level + ':'))
              ?.goalId.split(':')
              .slice(2)
              .join(':'),
          },
        }),
        ...(freshAction === 'operations' &&
          used && { usedFacility: { typeId: used[1], level: Number(used[2]) } }),
        required: requiredChoices,
        claimed: Math.min(choicesClaimed, requiredChoices),
        // Older receipts can cover two choices while leaving experience to collect.
        carryoverXp:
          unlocked && !stageComplete && !awaitingAction && goalsRemaining === 0 ? remainingXp : 0,
      },
    }),
    goals: definition.goals.map(({ id, rewardXp, alternatives: conditions }) => {
      const alternatives = conditions.map(describe);
      const complete = alternatives.some(({ status }) => status === 'complete');
      const paid = conditions.find(
        (condition): condition is Extract<ParkGrowthCondition, { kind: 'paid' }> =>
          condition.kind === 'paid',
      );
      const target = paid?.amount ?? 1;
      const receivedXp = receipts.get(receiptId(id));
      const skipped = !!requiredChoices && (stageComplete || goalsRemaining === 0);
      // Preserve prior XP and leave one point for each goal still needed before leveling up.
      const offeredXp = !requiredChoices
        ? rewardXp
        : skipped
          ? 0
          : goalsRemaining === 1
            ? remainingXp
            : Math.min(rewardXp, Math.max(0, remainingXp - (goalsRemaining - 1)));
      return {
        id,
        xp: receivedXp ?? offeredXp,
        progress: paid ? Math.min(park.totalVisitors, target) : Number(complete),
        target,
        status:
          receivedXp !== undefined
            ? 'claimed'
            : !unlocked
              ? 'locked'
              : skipped
                ? 'skipped'
                : complete && !awaitingAction
                  ? 'claimable'
                  : 'incomplete',
        alternatives,
      };
    }),
  };
  return { park, state };
}
