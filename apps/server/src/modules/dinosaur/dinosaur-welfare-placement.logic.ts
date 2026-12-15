import type { Building } from '@prisma/client';
import {
  assessDinosaurCohabitation,
  dinosaurWelfareIssueMessage,
  dinosaurWelfareProfile,
  getBuildingById,
  getDinosaurWelfareFlightTier,
  readExperimentalHybridIdentity,
  resolveDinosaurSpecies,
} from '@dino-park/game-data';
import {
  BuildingCategory,
  getBoundaryFloorArea,
  type BoundaryCornerCut,
  type DinosaurWelfareAssessment,
} from '@dino-park/shared';
import {
  activeAt,
  contains,
  localBuildingFootprint,
  type AdmissionDinosaur,
  type Tile,
} from '../park/park-admission.logic';
import {
  hasGiantSpace,
  openHabitatTiles,
  readHabitatEnrichment,
} from '../park/park-habitat-enrichment.logic';

export function habitatAt(buildings: readonly Building[], tile: Tile) {
  return buildings.find(
    (building) =>
      getBuildingById(building.typeId)?.category === BuildingCategory.DINOSAUR &&
      contains(building, tile),
  );
}

export function blockedDinosaurPlacement(message: string): DinosaurWelfareAssessment {
  return { status: 'blocked', issues: [{ code: 'placement', message }], occupants: [] };
}

export function welfareBlockReason(welfare: DinosaurWelfareAssessment | undefined): string | null {
  if (welfare?.status !== 'blocked') return null;
  return welfare.issues[0]
    ? dinosaurWelfareIssueMessage(welfare.issues[0])
    : '이 서식지에는 배치할 수 없어요.';
}

type WelfareCandidate = Pick<AdmissionDinosaur, 'id' | 'speciesId' | 'hybridSpecies'>;
export function placementWelfareProfile(dinosaur: WelfareCandidate) {
  const species = resolveDinosaurSpecies(dinosaur);
  if (!species) return undefined;
  const hybrid = readExperimentalHybridIdentity(dinosaur.hybridSpecies);
  return dinosaurWelfareProfile(species, hybrid?.species.id === species.id ? hybrid : null);
}

export function habitatPlacementWelfare(
  habitat: Building | undefined,
  dinosaurs: readonly AdmissionDinosaur[],
  dinosaur: WelfareCandidate,
  at: number,
  cuts: readonly BoundaryCornerCut[] = [],
): DinosaurWelfareAssessment | undefined {
  if (!habitat) return undefined;
  const type = getBuildingById(habitat.typeId);
  if (!type) return undefined;
  if (!activeAt(habitat, at)) return blockedDinosaurPlacement('서식지를 먼저 완공해주세요.');
  const candidate = placementWelfareProfile(dinosaur);
  if (!candidate) return undefined;

  const residents = dinosaurs.flatMap((resident) => {
    if (
      resident.id === dinosaur.id ||
      !resident.isInPark ||
      !contains(habitat, { x: resident.positionX, y: resident.positionY })
    )
      return [];
    const profile = placementWelfareProfile(resident);
    return profile ? [profile] : [];
  });
  const { width, height } = type.size;
  const environment =
    habitat.typeId === 'habitat-pterosaur-dome'
      ? 'flight'
      : habitat.typeId === 'habitat-marine-aquarium'
        ? 'water'
        : 'land';
  // A dome's physical footprint, rather than its upgrade level, determines flight space.
  const flight = environment === 'flight' ? getDinosaurWelfareFlightTier(width, height) : undefined;
  if (environment === 'flight' && !flight)
    return blockedDinosaurPlacement('이 익룡 돔의 비행 공간을 확인해주세요.');
  const props = readHabitatEnrichment(habitat)?.props ?? [];
  const tiles = openHabitatTiles(localBuildingFootprint(habitat), props);
  return assessDinosaurCohabitation({
    candidate,
    residents,
    environment,
    availableSpace: flight?.flightPoints ?? getBoundaryFloorArea(tiles, cuts),
    occupantLimit: Math.min(type.baseStats.capacity, flight?.animalLimit ?? Infinity),
    hasGiantArea: environment === 'land' && hasGiantSpace(tiles, cuts),
    giantLimit: flight?.giantLimit,
  });
}
