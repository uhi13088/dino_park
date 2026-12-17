import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { experimentalHybridHabitatRequirements, getDinosaurById } from '@dino-park/game-data';
import type {
  DinosaurSpecies,
  ExperimentalHybridTier,
  RepeatSynthesisFocus,
} from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type ArtRequest,
  ExperimentalHybridArtService,
  ExperimentalHybridProviderError,
} from './experimental-hybrid-art.service';

const MAX_ATTEMPTS = 3;
const LEASE_MS = 5 * 60 * 1000;
const POLL_MS = 5000;

@Injectable()
export class ExperimentalHybridArtWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExperimentalHybridArtWorker.name);
  private timer?: NodeJS.Timeout;
  private active?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly artist: ExperimentalHybridArtService,
  ) {}

  onModuleInit() {
    if (!this.artist.enabled) return;
    this.timer = setInterval(() => this.wake(), POLL_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.active;
  }

  wake() {
    if (this.active || !this.artist.enabled) return;
    this.active = this.work()
      .catch(() => this.logger.warn('하이브리드 외형 작업을 다음 주기에 다시 확인합니다.'))
      .finally(() => {
        this.active = undefined;
      });
  }

  private async work() {
    const now = new Date();
    // An interrupted paid request may have completed upstream. Allow a technical
    // refund instead of blindly resubmitting it.
    await this.prisma.experimentalHybridLineage.updateMany({
      where: {
        artworkState: 'running',
        artworkLease: { lte: now },
      },
      data: { artworkState: 'failed', artworkLease: null, artworkToken: null },
    });
    const available = {
      artworkAttempts: { lt: MAX_ATTEMPTS },
      artworkState: 'queued',
      OR: [{ artworkLease: null }, { artworkLease: { lte: now } }],
    };
    const candidate = await this.prisma.experimentalHybridLineage.findFirst({
      where: available,
      select: { id: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!candidate) return;
    const token = randomUUID();
    const reserved = await this.prisma.experimentalHybridLineage.updateMany({
      where: { id: candidate.id, ...available },
      data: {
        artworkState: 'running',
        artworkToken: token,
        artworkAttempts: { increment: 1 },
        artworkLease: new Date(now.getTime() + LEASE_MS),
      },
    });
    if (!reserved.count) return;
    const where = { id: candidate.id, artworkToken: token, artworkState: 'running' };
    try {
      const row = await this.prisma.experimentalHybridLineage.findFirst({
        where,
        select: {
          species: true,
          parentSpeciesIds: true,
          focus: true,
          tier: true,
          generatedName: true,
          characterSheet: true,
        },
      });
      if (!row) return;
      const species = row.species as unknown as DinosaurSpecies;
      const input: ArtRequest = {
        lineageId: candidate.id,
        name: row.generatedName ?? species.nameKo,
        environments: experimentalHybridHabitatRequirements(species).map((r) => r.environment),
        parentSpeciesIds: row.parentSpeciesIds,
        parentNames: row.parentSpeciesIds.map((id) => getDinosaurById(id)?.nameKo ?? id),
        focus: row.focus as RepeatSynthesisFocus,
        size: species.size,
        tier: row.tier as ExperimentalHybridTier,
      };
      // Persist each paid output before requesting the next. Lease checks prevent
      // a superseded worker from publishing or incurring the next charge.
      const save = async (data: Prisma.ExperimentalHybridLineageUpdateManyMutationInput) =>
        (
          await this.prisma.experimentalHybridLineage.updateMany({
            where,
            data: { ...data, artworkLease: new Date(Date.now() + LEASE_MS) },
          })
        ).count === 1;
      if (!row.generatedName) {
        input.name = await this.artist.generateName(input);
        if (!(await save({ generatedName: input.name }))) return;
      }
      let sheet = row.characterSheet;
      if (!sheet) {
        sheet = await this.artist.generateSheet(input);
        if (!(await save({ characterSheet: sheet, sheetReadyAt: new Date() }))) return;
      }
      const artwork = await this.artist.generateSprite(input, sheet);
      await this.prisma.experimentalHybridLineage.updateMany({
        where,
        data: { artwork, artworkState: 'ready', artworkToken: null, artworkLease: null },
      });
    } catch (error) {
      const duplicate =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      const reason =
        error instanceof ExperimentalHybridProviderError
          ? error.status
          : duplicate
            ? 'name collision'
            : 'incomplete';
      this.logger.warn(`하이브리드 외형 생성에 실패했습니다 (${candidate.id}): ${reason}`);
      const attempted = await this.prisma.experimentalHybridLineage.findFirst({
        where,
        select: { artworkAttempts: true },
      });
      if (!attempted) return;
      const retry =
        attempted.artworkAttempts < MAX_ATTEMPTS &&
        (duplicate || (error instanceof ExperimentalHybridProviderError && error.retryable));
      await this.prisma.experimentalHybridLineage.updateMany({
        where,
        data: {
          artworkState: retry ? 'queued' : 'failed',
          artworkToken: null,
          artworkLease: retry
            ? new Date(Date.now() + POLL_MS * 2 ** attempted.artworkAttempts)
            : null,
        },
      });
    }
  }
}
