import type { Prisma } from '@prisma/client';
import { ResearchMaterial, MaterialQuality } from '@dino-park/shared';

type Stock = { material: string; quality: number; amount: number };
export const qualityFlag = 'policy:two-qualities';
export function twoQualities(stock: readonly Stock[]) {
  const grades = new Map<string, Set<number>>();
  for (const row of stock) {
    if (
      row.amount <= 0 ||
      row.quality < MaterialQuality.LOW ||
      row.quality > MaterialQuality.HIGH ||
      !Object.values(ResearchMaterial).includes(row.material as ResearchMaterial)
    )
      continue;
    const available = grades.get(row.material) ?? new Set<number>();
    available.add(row.quality);
    if (available.size >= 2) return { material: row.material, qualities: [...available] };
    grades.set(row.material, available);
  }
}
export async function preserveQualityEvidence(
  tx: Prisma.TransactionClient,
  userId: string,
  stock: readonly Stock[],
) {
  const value = twoQualities(stock);
  if (value)
    await tx.storyFlag.createMany({
      skipDuplicates: true,
      data: [{ userId, flagId: qualityFlag, value }],
    });
}
