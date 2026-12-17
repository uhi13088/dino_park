import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ScoutExpeditionService } from '../exploration/scout-expedition.service';
import { ParkOperationsService } from '../park/park-operations.service';
import {
  GLACIER_STORY_CHAPTER_ID,
  GLACIER_STORY_MISSION,
  GLACIER_STORY_MISSION_ID,
  LEGACY_STORY_CHAPTER_ID,
} from './personal-story-definitions';
import { legacyExhibitOptions, selectedLegacyExhibit } from './story-scene-gates';
import { StoryService } from './story.service';

@Injectable()
export class PersonalStoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly story: StoryService,
    private readonly expeditions: ScoutExpeditionService,
    private readonly operations: ParkOperationsService,
  ) {}

  async getState(userId: string) {
    const [stories, park, currency, report, legacy] = await Promise.all([
      this.story.getPersonalStories(userId),
      this.prisma.park.findUnique({
        where: { userId },
        select: {
          scouts: {
            orderBy: { slot: 'asc' },
            select: {
              id: true,
              slot: true,
              trainingEndsAt: true,
              assignments: { where: { claimedAt: null }, take: 1 },
            },
          },
        },
      }),
      this.prisma.currency.findUnique({ where: { userId }, select: { gold: true } }),
      this.prisma.scoutAssignment.findFirst({
        where: {
          scout: { park: { userId } },
          missionId: GLACIER_STORY_MISSION_ID,
          claimedAt: { not: null },
        },
        select: { id: true },
      }),
      this.prisma.storyProgress.findUnique({
        where: { userId_chapterId: { userId, chapterId: LEGACY_STORY_CHAPTER_ID } },
        select: { effects: true, completed: true },
      }),
    ]);
    const scouts = park?.scouts ?? [];
    const pending = scouts
      .flatMap(({ assignments }) => assignments)
      .find(({ missionId }) => missionId === GLACIER_STORY_MISSION_ID);
    const gold = currency?.gold ?? 0;
    return {
      stories,
      glacier: {
        gold,
        cost: GLACIER_STORY_MISSION.gold,
        seconds: GLACIER_STORY_MISSION.seconds,
        scouts: scouts.map(({ id, slot, assignments, trainingEndsAt }) => ({
          id,
          name: `탐험가 ${slot}`,
          busy: assignments.length > 0 || (trainingEndsAt?.getTime() ?? 0) > Date.now(),
        })),
        assignment: pending
          ? {
              id: pending.id,
              readyAt: pending.completesAt.toISOString(),
              ready: pending.completesAt.getTime() <= Date.now(),
            }
          : null,
        reportClaimed: !!report,
        canDispatch:
          !report &&
          !pending &&
          stories.some(
            ({ id, isStarted, isCompleted }) =>
              id === GLACIER_STORY_CHAPTER_ID && isStarted && !isCompleted,
          ),
      },
      legacyExhibit: {
        selectedId: selectedLegacyExhibit(legacy?.effects),
        options: legacy && !legacy.completed ? await legacyExhibitOptions(this.prisma, userId) : [],
      },
    };
  }

  async dispatchGlacier(userId: string, scoutId: string) {
    await this.expeditions.dispatchPersonalGlacier(userId, scoutId);
    return this.getState(userId);
  }

  async claimGlacier(userId: string, assignmentId: string) {
    await this.expeditions.claim(userId, assignmentId, GLACIER_STORY_MISSION_ID);
    return this.getState(userId);
  }

  async chooseLegacyExhibit(userId: string, exhibitId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      const key = { userId_chapterId: { userId, chapterId: LEGACY_STORY_CHAPTER_ID } };
      const progress = await tx.storyProgress.findUnique({ where: key });
      if (!progress) throw new BadRequestException('진정한 계승자 이야기를 먼저 시작하세요.');
      if (progress.completed || progress.sceneId !== 'side-true-successor-exhibit') return;
      const options = await legacyExhibitOptions(tx, userId);
      if (!options.some((option) => option.id === exhibitId && option.visited))
        throw new BadRequestException('유료 입장 이력이 있는 안전한 연결 전시를 선택하세요.');
      const existing =
        progress.effects && typeof progress.effects === 'object' && !Array.isArray(progress.effects)
          ? progress.effects
          : {};
      await tx.storyProgress.update({
        where: key,
        data: { effects: { ...existing, legacyExhibitId: exhibitId } },
      });
    });
    return this.getState(userId);
  }
}
