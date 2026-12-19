import {
  getParkLandBounds,
  readParkParcelBounds,
  getPathDiagonalShoulders,
  type SafariBounds,
} from '@dino-park/shared';
import {
  admissionSnapshot,
  entranceExit,
  footprint,
  type AdmissionWorld,
} from './park-admission.logic';
import { parkFenceCutTiles } from './park-fence-state';
import { roadTileKey as key } from './park-road-state';
export function parkSafariBounds(
  park: Pick<AdmissionWorld, 'gridSizeX' | 'gridSizeY' | 'earlyParcel' | 'islandParcelIds'>,
): SafariBounds {
  const { gridSizeX, gridSizeY } = park;
  const earlyParcel = readParkParcelBounds(park.earlyParcel);
  const islandParcelIds = park.islandParcelIds;
  const bounds = getParkLandBounds(gridSizeX, gridSizeY, earlyParcel, islandParcelIds);
  return earlyParcel || islandParcelIds?.length
    ? { ...bounds, baseWidth: gridSizeX, baseHeight: gridSizeY, earlyParcel, islandParcelIds }
    : bounds;
}

export function safariPlacementMap(
  park: AdmissionWorld,
  at: number,
  admission = admissionSnapshot(park, at),
) {
  const exit = admission.entrance && entranceExit(admission.entrance, park);
  const solidTiles = park.buildings.flatMap(footprint);
  const protectedTiles = [
    ...new Map(
      [...admission.pathTiles, ...admission.reservedRoad, ...(exit ? [exit] : [])].map((tile) => [
        key(tile),
        tile,
      ]),
    ).values(),
  ];
  const blocked = [
    ...solidTiles,
    ...parkFenceCutTiles(park.fenceLayout),
    ...park.dinosaurs
      .filter(({ isInPark }) => isInPark)
      .map(({ positionX: x, positionY: y }) => ({ x, y })),
    ...protectedTiles,
    ...admission.pathEdges.flatMap(({ from, to }) => getPathDiagonalShoulders(from, to)),
  ];
  return {
    blockedTiles: [...new Map(blocked.map((tile) => [key(tile), tile])).values()],
    protectedTiles,
    solidTiles,
  };
}
