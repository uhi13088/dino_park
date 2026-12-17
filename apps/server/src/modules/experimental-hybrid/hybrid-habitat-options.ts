import {
  dinosaurWelfareIssueMessage,
  getBuildingById,
  experimentalHybridHabitatRequirements,
} from '@dino-park/game-data';
import type { ExperimentalHybridIdentity, HybridHabitatOption } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { assessPlacement } from '../dinosaur/dinosaur.service';
import { readBranch } from '../park/park-branch-state';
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
  // Keep buildings below the required level so the player can see how to unlock them.
  const habitatTypes = experimentalHybridHabitatRequirements(species).map((r) => r.typeId);
  const match = world.buildings.filter((b) => habitatTypes.includes(b.typeId));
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
  const connectedIds = new Set(admissionSnapshot(world, at).connectedHabitatIds);
  const branch = readBranch(world.harborService);
  if (branch)
    for (const id of admissionSnapshot(world, at, undefined, branch).connectedHabitatIds)
      connectedIds.add(id);
  return match
    .map<HybridHabitatOption>((b) => {
      const connected = connectedIds.has(b.id);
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
        const occupant = w?.occupants.find((o) =>
          o.dinosaurId ? o.dinosaurId === candidate.id : o.speciesId === candidate.speciesId,
        );
        const issue =
          w?.issues.find((i) => i.dinosaurId === candidate.id) ??
          w?.issues.find((i) => !i.dinosaurId);
        return {
          ...base,
          tile,
          status: w?.status ?? 'allowed',
          reason: issue
            ? dinosaurWelfareIssueMessage(issue)
            : !connected
              ? '정문에서 서식지까지 관람길을 이어주세요.'
              : undefined,
          stress: occupant?.targetStress,
        };
      }
      return { ...base, status: 'blocked' as const, reason };
    })
    .sort(
      (a, b) =>
        Number(!!b.tile) - Number(!!a.tile) ||
        Number(b.connected) - Number(a.connected) ||
        Number(a.status === 'warning') - Number(b.status === 'warning') ||
        (a.stress ?? 0) - (b.stress ?? 0),
    );
}
