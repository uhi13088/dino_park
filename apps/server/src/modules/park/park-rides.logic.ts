import type { Building } from '@prisma/client';
import { dinosaurCompetitiveStats } from '../dinosaur/dinosaur-competitive-stats';
import {
  readExperimentalHybridIdentity,
  resolveDinosaurSpecies,
  rideCandidate,
} from '@dino-park/game-data';
import { PARK_DINOSAUR_RIDES } from '@dino-park/shared';
import { habitatPlacementWelfare } from '../dinosaur/dinosaur-welfare-placement.logic';
import {
  currentDinosaurState,
  type AdmissionDinosaur,
  type AdmissionWorld,
  type admissionSnapshot,
} from './park-admission.logic';
import { habitatFenceCuts } from './park-fence-state';

type Admission = ReturnType<typeof admissionSnapshot>;

export const rideBuildingReceiptId = (buildingId: string) => `park-ride-build:${buildingId}`;

export function hasRideVenueRoad(building: Building, snapshot: Admission) {
  return snapshot.connectedRideVenueIds.includes(building.id);
}

export function candidateForRide(dinosaur: AdmissionDinosaur) {
  const species = resolveDinosaurSpecies(dinosaur);
  const hybrid = readExperimentalHybridIdentity(dinosaur.hybridSpecies);
  return (
    species &&
    rideCandidate(
      species,
      hybrid?.species.id === species.id ? hybrid : null,
      dinosaurCompetitiveStats(dinosaur),
    )
  );
}

export function rideDinosaurIssue(
  park: AdmissionWorld,
  snapshot: Admission,
  dinosaur: AdmissionDinosaur | undefined,
  at: number,
  completed: readonly string[],
) {
  const candidate = dinosaur && candidateForRide(dinosaur);
  if (!candidate || !dinosaur) return '이 종은 탑승 체험을 운영할 수 없어요.';
  if (candidate.training?.reason) return candidate.training.reason;
  if (candidate.training && !completed.includes(dinosaur.id))
    return '이 공룡의 탑승 훈련을 먼저 마쳐주세요.';
  return rideCareIssue(park, snapshot, dinosaur, at);
}

export function rideCareIssue(
  park: AdmissionWorld,
  snapshot: Admission,
  dinosaur: AdmissionDinosaur | undefined,
  at: number,
) {
  if (!dinosaur || dinosaur.isRelief) return '체험을 맡을 보유 공룡을 지정해주세요.';

  const exhibit = [...snapshot.exhibits.values()].find(({ dinosaurIds }) =>
    dinosaurIds.includes(dinosaur.id),
  );
  if (!exhibit) return '입구에서 관람길이 이어진 호환 서식지에 공룡을 먼저 전시해주세요.';
  const habitat = park.buildings.find(({ id }) => id === exhibit.id);
  const welfare = habitatPlacementWelfare(
    habitat,
    park.dinosaurs.filter(({ createdAt }) => createdAt.getTime() <= at),
    dinosaur,
    at,
    habitatFenceCuts(park.fenceLayout, exhibit.id),
  );
  const occupant = welfare?.occupants.find(({ speciesId }) => speciesId === dinosaur.speciesId);
  if (welfare?.status === 'blocked' || occupant?.targetStress !== 0)
    return '공룡이 편안하게 쉴 수 있도록 서식지 공간과 동료 조건을 맞춰주세요.';
  const state = currentDinosaurState(dinosaur, at, park);
  if (
    state.happiness < PARK_DINOSAUR_RIDES.minHappiness ||
    state.hunger > PARK_DINOSAUR_RIDES.maxHunger
  )
    return '급식이나 교감으로 탑승 체험 공룡의 상태를 돌봐주세요.';
  return null;
}
