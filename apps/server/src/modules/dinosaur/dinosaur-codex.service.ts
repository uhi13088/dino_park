import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DinosaurOrigin,
  type DinosaurCodexEntry,
  type DinosaurCodexResponse,
} from '@dino-park/shared';
import {
  DINOSAUR_DATA,
  experimentalHybridHabitatRequirements,
  getBuildingById,
  getCodexAcquisition,
  getCodexHabitatName,
  getCodexImageUrl,
  getDinosaurOrigin,
  getDinosaurById,
  getExperimentalHybridDesign,
  getSynthesisRecipe,
  SYNTHESIS_RULES,
} from '@dino-park/game-data';
import { PrismaService } from '../../prisma/prisma.service';
import {
  HYBRID_LINEAGE_SELECT,
  lineageIdentity,
} from '../experimental-hybrid/experimental-hybrid-records';
import type { ExperimentalHybridTier } from '@dino-park/shared';

@Injectable()
export class DinosaurCodexService {
  constructor(private readonly prisma: PrismaService) {}

  async getByUserId(userId: string): Promise<DinosaurCodexResponse> {
    return this.prisma.$transaction(async (tx) => {
      const park = await tx.park.findUnique({ where: { userId }, select: { id: true } });
      if (!park) throw new NotFoundException('파크를 찾을 수 없습니다.');

      const dinosaurs = await tx.dinosaur.findMany({
        where: { parkId: park.id, isRelief: false },
        select: { speciesId: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      });
      const owned = new Map<string, number>();
      const firstDates = new Map<string, Date>();
      for (const dinosaur of dinosaurs) {
        owned.set(dinosaur.speciesId, (owned.get(dinosaur.speciesId) ?? 0) + 1);
        if (!firstDates.has(dinosaur.speciesId))
          firstDates.set(dinosaur.speciesId, dinosaur.createdAt);
      }
      // 기존 저장 개체를 실제 최초 획득 시각으로 반영. 재조회/동시 요청은 등록을 늘리지 않는다.
      if (firstDates.size) {
        await tx.dinosaurCollection.createMany({
          data: [...firstDates].map(([speciesId, firstCollectedAt]) => ({
            parkId: park.id,
            speciesId,
            firstCollectedAt,
          })),
          skipDuplicates: true,
        });
      }
      // Read pending eggs first. Claiming a hatch registers its species in the
      // same transaction that removes it from the pending queue.
      const eggs = await tx.hatchingQueue.findMany({
        where: { userId, completed: false, speciesId: { not: null } },
        select: { speciesId: true },
      });
      const pending = new Set(eggs.map(({ speciesId }) => speciesId));
      const registrations = await tx.dinosaurCollection.findMany({ where: { parkId: park.id } });
      const registered = new Map(
        registrations.map((entry) => [entry.speciesId, entry.firstCollectedAt]),
      );
      const entries: DinosaurCodexEntry[] = DINOSAUR_DATA.map((species) => {
        const recipe = getSynthesisRecipe(species.id);
        return {
          speciesId: species.id,
          name: species.name,
          nameKo: species.nameKo,
          rarity: species.rarity,
          category: species.category,
          origin: getDinosaurOrigin(species),
          size: species.size,
          description: species.description,
          habitatNames: [...new Set(species.habitat.map(getCodexHabitatName))],
          popularity: species.stats.popularity,
          maintenanceCost: species.stats.maintenanceCost,
          hatchTimeMs: species.hatchTime,
          imageUrl: getCodexImageUrl(species.id),
          acquisition: getCodexAcquisition(species),
          recipe: recipe ? { ...recipe, ...SYNTHESIS_RULES[species.rarity] } : null,
          collection: {
            discovered: registered.has(species.id) || pending.has(species.id),
            collected: registered.has(species.id),
            ownedCount: owned.get(species.id) ?? 0,
            firstCollectedAt: registered.get(species.id)?.toISOString() ?? null,
          },
        };
      });
      const extraIds = registrations
        .map(({ speciesId }) => speciesId)
        .filter((id) => id.startsWith('hybrid-') && !getDinosaurById(id));
      if (extraIds.length) {
        const extra = await tx.experimentalHybridLineage.findMany({
          where: { id: { in: extraIds }, artworkState: 'ready' },
          select: HYBRID_LINEAGE_SELECT,
          orderBy: { id: 'asc' },
        });
        for (const lineage of extra) {
          const { species, artwork, focus, parentSpeciesIds } = lineageIdentity(lineage);
          const [a, b] = parentSpeciesIds.map(getDinosaurById);
          const tier = species.rarity as ExperimentalHybridTier;
          const design = a && b ? getExperimentalHybridDesign(a, b, focus, tier, true) : null;
          entries.push({
            experimental: true,
            speciesId: species.id,
            name: species.name,
            nameKo: species.nameKo,
            rarity: species.rarity,
            category: species.category,
            origin: getDinosaurOrigin(species),
            size: species.size,
            description: species.description,
            habitatNames: experimentalHybridHabitatRequirements(species).map(
              ({ typeId, minimumLevel }) => {
                const name = getBuildingById(typeId)?.nameKo ?? getCodexHabitatName(typeId);
                return minimumLevel > 1 ? `${name} Lv.${minimumLevel} 이상` : name;
              },
            ),
            popularity: species.stats.popularity,
            maintenanceCost: species.stats.maintenanceCost,
            hatchTimeMs: 0,
            imageUrl: artwork?.idleUrl ?? null,
            sheetUrl: artwork?.sheetUrl,
            modelUrl: artwork?.modelUrl,
            acquisition: {
              title: '실험 합성',
              description: 'DNA 연구소의 연구 노트에서 조합법을 열어 재현할 수 있어요.',
            },
            recipe: design
              ? {
                  id: species.id,
                  resultSpeciesId: species.id,
                  parentSpeciesIds,
                  ingredients: design.cost.ingredients,
                  goldCost: design.cost.gold,
                  durationMs: design.cost.durationSeconds * 1000,
                  unlockDescription: species.unlockCondition.description,
                  status: 'first_available',
                  ...SYNTHESIS_RULES[species.rarity],
                }
              : null,
            collection: {
              discovered: true,
              collected: true,
              ownedCount: owned.get(species.id) ?? 0,
              firstCollectedAt: registered.get(species.id)?.toISOString() ?? null,
            },
          });
        }
      }
      const listed = new Set(entries.map((entry) => entry.speciesId));
      const natural = entries.filter((entry) => entry.origin === DinosaurOrigin.NATURAL);
      return {
        entries,
        summary: {
          totalSpecies: DINOSAUR_DATA.length,
          discoveredNaturalSpecies: natural.filter((entry) => entry.collection.discovered).length,
          collectedNaturalSpecies: natural.filter((entry) => entry.collection.collected).length,
          collectedSpecies: entries.filter(
            (entry) => !entry.experimental && entry.collection.collected,
          ).length,
          ownedSpecies: entries.filter((entry) => entry.collection.ownedCount > 0).length,
          ownedDinosaurs: entries.reduce((sum, entry) => sum + entry.collection.ownedCount, 0),
          unlistedOwnedCount: dinosaurs.filter((dinosaur) => !listed.has(dinosaur.speciesId))
            .length,
        },
      };
    });
  }
}
