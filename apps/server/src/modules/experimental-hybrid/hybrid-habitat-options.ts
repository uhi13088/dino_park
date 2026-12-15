import { dinosaurWelfareIssueMessage, getBuildingById } from '@dino-park/game-data';
import type { ExperimentalHybridIdentity, HybridHabitatOption } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { assessPlacement } from '../dinosaur/dinosaur.service';
import {
  admissionSnapshot,
  footprint,
  type AdmissionDinosaur,
  type AdmissionWorld,
} from '../park/park-admission.logic';

export function hybridHabitatOptions(
  world: AdmissionWorld,
  identity: ExperimentalHybridIdentity,
  at: number,
  actual?: AdmissionDinosaur,
): HybridHabitatOption[] {
  const species = identity.species;
  const match = world.buildings.filter((b) =>
    species.habitat?.some((h) => b.typeId === 'habitat-' + h),
  );
  if (!match.length) return [];
  const now = new Date(at);
  const candidate: AdmissionDinosaur = actual ?? {
    id: 'experimental-preview',
    speciesId: species.id,
    parkId: match[0].parkId,
    hybridSpecies: identity as unknown as Prisma.JsonValue,
    nickname: null,
    level: 1,
    exp: 0,
    happiness: 100,
    hunger: 0,
    intimacy: 0,
    isInPark: false,
    positionX: 0,
    positionY: 0,
    lastFedAt: now,
    createdAt: now,
    updatedAt: now,
    competitiveStats: null,
    careProgress: null,
  };
  const snapshot = admissionSnapshot(world, at);
  return match
    .map<HybridHabitatOption>((b) => {
      const connected = snapshot.connectedHabitatIds.includes(b.id);
      const tiles = footprint(b);
      const free = tiles.filter(
        (t) =>
          !world.dinosaurs.some((d) => d.isInPark && d.positionX === t.x && d.positionY === t.y),
      );
      const base = { id: b.id, name: getBuildingById(b.typeId)?.nameKo ?? b.typeId, connected };
      let reason = '빈자리가 없어요. 서식지를 넓히거나 전시 중인 개체를 옮겨주세요.';
      for (const tile of free) {
        const w = assessPlacement(world, candidate, tile, at);
        if (w?.status === 'blocked') {
          reason = dinosaurWelfareIssueMessage(w.issues[0]);
          if (w.issues[0].code !== 'placement') break;
          continue;
        }
        return {
          ...base,
          tile,
          status: w?.status ?? 'allowed',
          reason: !connected
            ? '정문에서 서식지까지 관람길을 이어주세요.'
            : w?.issues[0]
              ? dinosaurWelfareIssueMessage(w.issues[0])
              : undefined,
          stress: w?.occupants.find((o) => o.speciesId === candidate.speciesId)?.targetStress,
        };
      }
      return { ...base, status: 'blocked' as const, reason };
    })
    .sort(
      (a, b) =>
        Number(!!b.tile) - Number(!!a.tile) ||
        Number(b.connected) - Number(a.connected) ||
        Number(a.status === 'warning') - Number(b.status === 'warning'),
    );
}
