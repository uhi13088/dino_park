import { getDinosaurById } from '@dino-park/game-data';
import { DinosaurCategory, DinosaurOrigin, FIRST_HYBRID_SPECIES_ID } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';

export function fixedDevelopmentSpecies(speciesId: string) {
  // The guaranteed tutorial animal was already received through FirstSynthesisJob.
  if (speciesId === FIRST_HYBRID_SPECIES_ID) return;
  const species = getDinosaurById(speciesId);
  if (species?.category === DinosaurCategory.HYBRID || species?.origin === DinosaurOrigin.HYBRID)
    return species;
}

// Jobs survive release and already cover old saves. Neither ownership of a research
// document nor a successful roll awaiting artwork proves a first successful receipt.
export async function hasReceivedHybrid(
  tx: Prisma.TransactionClient,
  parkId: string,
  target: { lineageId: string } | { recipeId: string },
) {
  const received = {
    parkId,
    success: true,
    claimedAt: { not: null },
    resultDinosaurId: { not: null },
  };
  const prior =
    'lineageId' in target
      ? await tx.experimentalHybridJob.findFirst({
          where: { ...received, ...target, cancelledAt: null },
          select: { id: true },
        })
      : await tx.repeatSynthesisJob.findFirst({
          where: { ...received, ...target },
          select: { id: true },
        });
  return !!prior;
}
