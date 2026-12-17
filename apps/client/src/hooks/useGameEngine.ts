import { useEffect, useMemo, useRef, useState, useCallback, type KeyboardEvent } from 'react';
import { gameEngine, gridToScreen, ISO_CONFIG, type GameEngineEvents } from '@/game';
import { useGameStore, useUIStore } from '@/stores';
import { dinosaurWelfareIssueMessage, getBuildingById } from '@dino-park/game-data';
import { buildingFootprint, suggestDinosaurPlacement } from '@/game/logic/placement';
import {
  FIRST_HYBRID_SPECIES_ID,
  PARK_ADMISSION,
  PARK_DINOSAUR_RIDES,
  getPathDiagonalShoulders,
  getParkLandBounds,
  getParkLandEntranceSides,
  getOwnedParkTiles,
  getParkOwnedPlots,
  getSafariBarrierTiles,
  getSafariOccupiedTiles,
  habitatFootprintOffsets,
  ownsParkTile,
  type CreateParkRideRequest,
  type ParkEntranceSide,
  type ParkBranchResponse,
  type ParkParcelBounds,
  type ParkRidesResponse,
  type ParkSafariResponse,
} from '@dino-park/shared';
import {
  useDinosaurs,
  useDinosaurPlacementPreview,
  useBuildings,
  usePlaceDinosaur,
  useParkMe,
  useParkOperations,
  useCreateBuilding,
  useMoveBuilding,
  useMoveParkEntrance,
} from '@/api';

type Tile = { x: number; y: number };
type PlacementTile = Tile & { side?: ParkEntranceSide };
type Footprint = { width: number; height: number };
const ONE_TILE: Footprint = { width: 1, height: 1 };
const tileKey = ({ x, y }: Tile) => `${x},${y}`;

interface RideActions {
  create: (request: CreateParkRideRequest) => Promise<ParkRidesResponse>;
  creating: boolean;
  open: (buildingId: string) => void;
}

function nearestEntranceTile(
  side: 'bottom' | 'left',
  from: Tile,
  plots: readonly ParkParcelBounds[],
  footprint: Footprint,
  placementProblem: (tile: Tile) => string | null,
): Tile | null {
  let nearest: Tile | null = null;
  let bestDistance = Infinity;
  for (const plot of plots) {
    const horizontal = side === 'bottom';
    const edge = horizontal ? plot.y + plot.height - footprint.height : plot.x;
    const start = horizontal ? plot.x : plot.y;
    const length = horizontal ? plot.width : plot.height;
    for (let index = start; index < start + length; index++) {
      const tile = side === 'bottom' ? { x: index, y: edge } : { x: edge, y: index };
      const distance = Math.abs(tile.x - from.x) + Math.abs(tile.y - from.y);
      if (distance >= bestDistance || placementProblem(tile)) continue;
      nearest = tile;
      bestDistance = distance;
    }
  }
  return nearest;
}

function keepPlacementInView(
  map: HTMLElement | null,
  panel: HTMLElement | null,
  tile: Tile,
  footprint: Footprint,
): void {
  if (!map || !panel || map.clientWidth <= map.clientHeight) return;

  const mapBounds = map.getBoundingClientRect();
  const left = panel.getBoundingClientRect().right - mapBounds.left + 12;
  const right = mapBounds.width - 56;
  const top = 56;
  const bottom = mapBounds.height - 12;
  const diagonal = (footprint.width + footprint.height) / 2;
  const halfWidth = (diagonal * ISO_CONFIG.TILE_WIDTH) / 2;
  const halfHeight = (diagonal * ISO_CONFIG.TILE_HEIGHT) / 2;
  const camera = gameEngine.getCameraState();
  const zoom = Math.min(
    camera.zoom,
    (right - left) / (2 * halfWidth),
    (bottom - top) / (2 * halfHeight),
  );
  if (zoom < 0.2) return;

  const center = gridToScreen(
    tile.x + (footprint.width - 1) / 2,
    tile.y + (footprint.height - 1) / 2,
  );
  const screenX = mapBounds.width / 2 + (center.x - camera.x) * zoom;
  const screenY = mapBounds.height / 2 + (center.y - camera.y) * zoom;
  const offsetX = Math.max(left + halfWidth * zoom, Math.min(right - halfWidth * zoom, screenX));
  const offsetY = Math.max(top + halfHeight * zoom, Math.min(bottom - halfHeight * zoom, screenY));

  if (zoom < camera.zoom) gameEngine.setZoom(zoom);
  if (Math.abs(screenX - offsetX) < 0.5 && Math.abs(screenY - offsetY) < 0.5) return;
  gameEngine.moveCamera(
    camera.x + (screenX - offsetX) / zoom,
    camera.y + (screenY - offsetY) / zoom,
  );
}

/** The API owns park state; the renderer only mirrors successful server responses. */
export function useGameEngine(
  safari?: ParkSafariResponse,
  rideActions?: RideActions,
  branch?: ParkBranchResponse['site'],
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const placementPanelRef = useRef<HTMLElement>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [targetTile, setTargetTile] = useState<PlacementTile>({ x: 9, y: 9 });
  const [isBuildingMirrored, setIsBuildingMirrored] = useState(false);
  const placementInFlight = useRef(false);
  const mounted = useRef(true);
  const [preparedPlacement, setPreparedPlacement] = useState<unknown>(null);
  const { selectEntity, mode, placementData, cancelPlacement, showGrid } = useGameStore();
  const { openModal, showToast } = useUIStore();
  const dinosaursQuery = useDinosaurs();
  const buildingsQuery = useBuildings();
  const { data: park } = useParkMe();
  const operationsQuery = useParkOperations();
  const { data: operations } = operationsQuery;
  const { mutateAsync: placeDinosaur, isPending: placingDinosaur } = usePlaceDinosaur();
  const { mutateAsync: createBuilding, isPending: creatingBuilding } = useCreateBuilding();
  const { mutateAsync: moveBuilding, isPending: movingBuilding } = useMoveBuilding();
  const { mutateAsync: moveEntrance, isPending: movingEntrance } = useMoveParkEntrance();
  const isPlacing = ['place_dinosaur', 'place_building', 'place_entrance'].includes(mode);
  const isSavingPlacement =
    placingDinosaur ||
    creatingBuilding ||
    movingBuilding ||
    movingEntrance ||
    !!rideActions?.creating;
  const createRide = rideActions?.create;
  const openRide = rideActions?.open;
  const baseWidth = park?.gridSizeX ?? 20;
  const baseHeight = park?.gridSizeY ?? 20;
  const earlyParcel = operations?.earlyParcel ?? null;
  const islandParcelIds = operations?.islandParcelIds ?? park?.islandParcelIds;
  const movingParkEntrance = placementData?.type === 'entrance';
  const {
    width: gridWidth,
    height: gridHeight,
    minX = 0,
    minY = 0,
  } = getParkLandBounds(baseWidth, baseHeight, earlyParcel, islandParcelIds);
  const typeId = movingParkEntrance ? PARK_ADMISSION.entranceTypeId : placementData?.typeId;
  const placingRide =
    typeId === PARK_DINOSAUR_RIDES.buildingTypeId && !!placementData?.rideDinosaurId;
  const placingPlatform = typeId === PARK_ADMISSION.platformTypeId;
  const regularBuildingPlacement =
    placementData?.type === 'building' && !movingParkEntrance && !placingRide;
  const relocatingFacility =
    movingParkEntrance || (placementData?.type === 'building' && !!placementData.id);
  const footprint = getBuildingById(typeId ?? '')?.size ?? ONE_TILE;
  const movedBuilding = relocatingFacility
    ? buildingsQuery.data?.buildings.find(({ id }) => id === placementData.id)
    : undefined;
  const otherBuildingTiles = useMemo(
    () =>
      new Set(
        (buildingsQuery.data?.buildings ?? [])
          .filter(({ id }) => id !== placementData?.id)
          .flatMap(buildingFootprint)
          .map(tileKey),
      ),
    [buildingsQuery.data?.buildings, placementData?.id],
  );
  const savedBuildingMirrored = regularBuildingPlacement && !!movedBuilding?.isMirrored;
  const entrance = operations?.entrance;
  const safariTiles = useMemo(
    () => (safari ? getSafariOccupiedTiles(safari.layout, safari.tour?.path) : []),
    [safari],
  );
  const safariBarrierTiles = useMemo(
    () => (safari ? getSafariBarrierTiles(safari.layout) : []),
    [safari],
  );
  const moveFromX = movingParkEntrance ? entrance?.x : movedBuilding?.positionX;
  const moveFromY = movingParkEntrance ? entrance?.y : movedBuilding?.positionY;
  const entranceSideAt = useCallback(
    (position: Tile, preferredSide?: ParkEntranceSide | null) => {
      const sides = getParkLandEntranceSides(
        baseWidth,
        baseHeight,
        earlyParcel,
        {
          x: position.x,
          y: position.y,
          ...footprint,
        },
        islandParcelIds,
      );
      return sides.find((side) => side === preferredSide) ?? sides[0] ?? null;
    },
    [baseWidth, baseHeight, earlyParcel, footprint, islandParcelIds],
  );
  const moveFromSide =
    movingParkEntrance && entrance
      ? (entranceSideAt(entrance, entrance.side) ?? undefined)
      : undefined;
  const placementAt = useCallback(
    (position: Tile, previousSide?: ParkEntranceSide): PlacementTile => {
      if (!movingParkEntrance) return position;
      return { ...position, side: entranceSideAt(position, previousSide) ?? previousSide };
    },
    [movingParkEntrance, entranceSideAt],
  );

  const authoredRoads = operationsQuery.data?.roadsAuthored;
  const roadTiles = operationsQuery.data?.pathTiles;
  const roadEdges = operationsQuery.data?.pathEdges;
  const reservedRoadTiles = useMemo(
    () =>
      authoredRoads
        ? [
            ...(roadTiles ?? []),
            ...(roadEdges ?? []).flatMap(({ from, to }) => getPathDiagonalShoulders(from, to)),
          ]
        : [],
    [authoredRoads, roadTiles, roadEdges],
  );

  const branchTiles = useMemo(
    () => new Set(branch ? getOwnedParkTiles(0, 0, null, branch.parcelIds).map(tileKey) : []),
    [branch],
  );
  const reservedBranchTiles = useMemo(
    () => new Set(branch ? [branch.gate, ...branch.road.tiles].map(tileKey) : []),
    [branch],
  );
  const placementProblem = useCallback(
    (position: PlacementTile): string | null => {
      const width = placementData?.type === 'dinosaur' ? 1 : footprint.width;
      const height = placementData?.type === 'dinosaur' ? 1 : footprint.height;
      const tiles = habitatFootprintOffsets(width, height, movedBuilding?.habitatTiles ?? []).map(
        ({ x, y }) => ({ x: x + position.x, y: y + position.y }),
      );
      const keys = new Set(tiles.map(tileKey));
      if (
        !Number.isInteger(position.x) ||
        !Number.isInteger(position.y) ||
        tiles.some(({ x, y }) => x < minX || y < minY || x >= gridWidth || y >= gridHeight)
      ) {
        return '파크 테두리 안의 칸을 선택해주세요.';
      }
      if (
        tiles.some(
          ({ x, y }) => !ownsParkTile(baseWidth, baseHeight, earlyParcel, x, y, islandParcelIds),
        )
      )
        return '구매한 파크 부지 안에 놓아주세요.';
      if (tiles.some((tile) => reservedBranchTiles.has(tileKey(tile))))
        return '지점 매표소와 연결도로는 비워주세요.';
      if (tiles.some((tile) => branchTiles.has(tileKey(tile)))) {
        if (movingParkEntrance) return '정문은 본점 경계에만 놓을 수 있어요.';
        if (tiles.some((tile) => !branchTiles.has(tileKey(tile))))
          return '한 시설은 본점과 지점 중 한쪽에 놓아주세요.';
      }
      const overlaps = (tile: Tile) => keys.has(tileKey(tile));
      if (safariTiles.some(overlaps)) {
        return '사파리 우리나 지프길 밖의 빈칸을 선택해주세요.';
      }
      if (placementData?.type !== 'dinosaur' && safariBarrierTiles.some(overlaps)) {
        return '2차 차단선과 겹치지 않는 위치를 선택해주세요.';
      }
      if (reservedRoadTiles.some(overlaps)) return '관람길과 겹치지 않는 칸을 선택해주세요.';
      const fences = operationsQuery.data?.fenceLayout;
      if (fences?.perimeter?.some(({ tile }) => overlaps(tile)))
        return '파크 울타리 안쪽의 빈칸을 골라주세요.';
      if (placementData?.type === 'dinosaur') {
        for (const building of buildingsQuery.data?.buildings ?? []) {
          if (
            fences?.habitats?.[building.id]?.some(({ tile }) =>
              overlaps({ x: tile.x + building.positionX, y: tile.y + building.positionY }),
            )
          )
            return '울타리가 지나는 칸은 피해주세요.';
        }
        return null;
      }
      if (movingParkEntrance && !entranceSideAt(position, position.side))
        return '입구의 한쪽 면을 파크 테두리에 붙여주세요.';
      if (tiles.some((tile) => otherBuildingTiles.has(tileKey(tile))))
        return '다른 시설과 겹치지 않는 칸을 선택해주세요.';
      const expandedHabitatTiles = movedBuilding?.habitatTiles?.length
        ? new Set(buildingFootprint(movedBuilding).map(tileKey))
        : null;
      const sameAnchor =
        position.x === movedBuilding?.positionX && position.y === movedBuilding.positionY;
      for (const dinosaur of dinosaursQuery.data?.dinosaurs ?? []) {
        if (!dinosaur.isInPark) continue;
        const tile = { x: dinosaur.positionX, y: dinosaur.positionY };
        if (expandedHabitatTiles?.has(tileKey(tile))) {
          if (!sameAnchor) return '서식지에 사는 공룡을 먼저 옮겨주세요.';
          continue;
        }
        if (overlaps(tile)) return '공룡이 없는 칸을 선택해주세요.';
      }
      if (
        (placingRide || placingPlatform) &&
        !roadTiles?.some(
          ({ x, y }) =>
            ((x === position.x - 1 || x === position.x + width) &&
              y >= position.y &&
              y < position.y + height) ||
            ((y === position.y - 1 || y === position.y + height) &&
              x >= position.x &&
              x < position.x + width),
        )
      ) {
        return '정문에서 이어지는 관람길 옆에 놓아주세요.';
      }
      return null;
    },
    [
      placementData,
      branchTiles,
      reservedBranchTiles,
      footprint.width,
      footprint.height,
      gridWidth,
      gridHeight,
      minX,
      minY,
      baseWidth,
      baseHeight,
      earlyParcel,
      islandParcelIds,
      safariTiles,
      safariBarrierTiles,
      reservedRoadTiles,
      operationsQuery.data?.fenceLayout,
      buildingsQuery.data,
      dinosaursQuery.data,
      movedBuilding,
      otherBuildingTiles,
      movingParkEntrance,
      entranceSideAt,
      placingRide,
      placingPlatform,
      roadTiles,
    ],
  );
  const localPlacementIssue = placementProblem(targetTile);
  const isPlacementReady = isReady && isPlacing && preparedPlacement === placementData;
  const dinosaurId = placementData?.type === 'dinosaur' ? placementData.id : undefined;
  const shouldPreviewDinosaur = !!dinosaurId && isPlacementReady && !localPlacementIssue;
  const {
    data: dinosaurPlacementEstimate,
    isPending: dinosaurPreviewPending,
    isFetching: dinosaurPreviewFetching,
    isError: dinosaurPreviewError,
    refetch: refreshDinosaurPreview,
  } = useDinosaurPlacementPreview(dinosaurId, targetTile, shouldPreviewDinosaur);
  const checkingDinosaurPlacement =
    shouldPreviewDinosaur && (dinosaurPreviewPending || dinosaurPreviewFetching);
  const dinosaurPlacementUnavailable =
    shouldPreviewDinosaur && !checkingDinosaurPlacement && dinosaurPreviewError;
  const welfare =
    shouldPreviewDinosaur && !checkingDinosaurPlacement && !dinosaurPreviewError
      ? dinosaurPlacementEstimate?.welfare
      : undefined;
  const welfareBlock = welfare?.status === 'blocked' ? welfare.issues[0] : undefined;
  const placementIssue =
    localPlacementIssue ??
    (welfare?.status === 'blocked'
      ? ((welfareBlock && dinosaurWelfareIssueMessage(welfareBlock)) ??
        '이 위치에 배치할 수 없어요.')
      : dinosaurPlacementUnavailable
        ? '배치 조건을 확인하지 못했어요.'
        : null);
  const samePosition = targetTile.x === moveFromX && targetTile.y === moveFromY;
  const alreadyThere =
    samePosition &&
    (!movingParkEntrance || targetTile.side === moveFromSide) &&
    (!regularBuildingPlacement || isBuildingMirrored === savedBuildingMirrored);
  const canConfirmPlacement =
    isPlacementReady &&
    !checkingDinosaurPlacement &&
    !placementIssue &&
    !isSavingPlacement &&
    !alreadyThere;

  const savePlacement = useCallback(
    async (position: PlacementTile, reserve = false) => {
      if (!placementData || placementInFlight.current || alreadyThere) return;
      if (!isPlacementReady) {
        showToast({
          type: 'info',
          message: '지도와 배치 위치를 준비하고 있어요. 잠시 기다려주세요.',
        });
        return;
      }
      if (checkingDinosaurPlacement) return;
      if (placementIssue) {
        showToast({ type: 'error', message: placementIssue });
        return;
      }
      placementInFlight.current = true;
      try {
        if (placementData.type === 'dinosaur' && placementData.id) {
          const dinosaur = await placeDinosaur({
            id: placementData.id,
            positionX: position.x,
            positionY: position.y,
          });
          if (!mounted.current) return;
          cancelPlacement();
          showToast({
            type: 'success',
            message:
              dinosaur.speciesId === FIRST_HYBRID_SPECIES_ID
                ? '스테고케라톱스를 파크에 전시했어요!'
                : dinosaur.hunger === 0 && dinosaur.happiness >= 80
                  ? '건강한 공룡을 배치했어요. 손님이 새 친구를 관람할 수 있어요!'
                  : '공룡을 배치했어요. 공룡을 눌러 먹이를 주세요!',
          });
          selectEntity({ type: 'dinosaur', id: dinosaur.id });
          openModal('dinosaur_detail', { dinosaurId: dinosaur.id });
        } else if (placementData.type === 'building' && placementData.typeId) {
          if (placingRide && placementData.rideDinosaurId && createRide) {
            const result = await createRide({
              dinosaurId: placementData.rideDinosaurId,
              positionX: position.x,
              positionY: position.y,
            });
            if (!mounted.current) return;
            cancelPlacement();
            const venue = result.venues.find(
              ({ positionX, positionY }) => positionX === position.x && positionY === position.y,
            );
            if (venue) openRide?.(venue.buildingId);
            showToast({ type: 'success', message: '체험관 공사를 시작했어요.' });
            return;
          }
          const coordinates = {
            positionX: position.x,
            positionY: position.y,
            ...(isBuildingMirrored !== savedBuildingMirrored && { isMirrored: isBuildingMirrored }),
          };
          if (placementData.id) await moveBuilding({ id: placementData.id, ...coordinates });
          else
            await createBuilding({
              typeId: placementData.typeId,
              ...coordinates,
              ...(reserve && { reserve }),
            });
          if (!mounted.current) return;
          cancelPlacement();
          const name = getBuildingById(placementData.typeId)?.nameKo ?? '시설';
          showToast({
            type: 'success',
            message: placementData.id
              ? samePosition
                ? `${name} 방향을 바꿨어요.`
                : `${name} 위치를 옮겼어요.`
              : reserve
                ? `${name} 공사를 예약했어요.`
                : `${name} 공사를 시작했어요.`,
          });
        } else if (placementData.type === 'entrance') {
          await moveEntrance({
            positionX: position.x,
            positionY: position.y,
            side: position.side,
          });
          if (!mounted.current) return;
          cancelPlacement();
          showToast({
            type: 'success',
            message: '입구를 무료로 옮겼어요. 기본 관람길도 연결했어요.',
          });
        }
      } catch (cause) {
        if (mounted.current) {
          if (dinosaurId) void refreshDinosaurPreview();
          showToast({
            type: 'error',
            message:
              cause instanceof Error ? cause.message : '배치하지 못했어요. 다시 시도해주세요.',
          });
        }
      } finally {
        placementInFlight.current = false;
      }
    },
    [
      placementData,
      isPlacementReady,
      checkingDinosaurPlacement,
      placementIssue,
      dinosaurId,
      refreshDinosaurPreview,
      alreadyThere,
      samePosition,
      isBuildingMirrored,
      savedBuildingMirrored,
      placeDinosaur,
      createBuilding,
      placingRide,
      createRide,
      openRide,
      moveBuilding,
      moveEntrance,
      cancelPlacement,
      selectEntity,
      openModal,
      showToast,
    ],
  );

  const confirmPlacement = useCallback(
    (reserve = false) => savePlacement(targetTile, reserve),
    [savePlacement, targetTile],
  );
  const selectDinosaurHabitat = (buildingId: string) => {
    if (!dinosaurId || !isPlacementReady || placementInFlight.current) return;
    const habitat = buildingsQuery.data?.buildings.find(({ id }) => id === buildingId);
    if (!habitat) return;
    const tiles = buildingFootprint(habitat);
    const props = operations?.habitatEnrichments?.find(
      (entry) => entry.habitatId === buildingId,
    )?.props;
    const occupied = new Set(
      dinosaursQuery.data?.dinosaurs
        .filter((dino) => dino.isInPark && dino.id !== dinosaurId)
        .map((dino) => tileKey({ x: dino.positionX, y: dino.positionY })),
    );
    // A shortcut only moves the preview. The normal map checks still decide whether to place.
    const tile =
      tiles.find(
        (point) =>
          !occupied.has(tileKey(point)) &&
          !placementProblem(point) &&
          !props?.some(
            (prop) =>
              prop.x + habitat.positionX === point.x && prop.y + habitat.positionY === point.y,
          ),
      ) ?? tiles[0];
    if (tile) {
      setTargetTile(tile);
      gameEngine.focusTile(tile.x, tile.y);
    }
  };
  const rotateEntrance = () => {
    if (!movingParkEntrance || !isPlacementReady || placementInFlight.current) return;
    const nextSide = targetTile.side === 'right' || targetTile.side === 'left' ? 'bottom' : 'left';
    const tile = nearestEntranceTile(
      nextSide,
      targetTile,
      getParkOwnedPlots(baseWidth, baseHeight, earlyParcel, islandParcelIds),
      footprint,
      (position) =>
        entranceSideAt(position, nextSide) === nextSide
          ? placementProblem({ ...position, side: nextSide })
          : '입구가 파크 테두리에 닿지 않아요.',
    );
    if (!tile) {
      const edge = nextSide === 'bottom' ? '오른쪽 아래' : '왼쪽 아래';
      showToast({ type: 'info', message: `${edge} 테두리에 입구를 놓을 빈자리가 없어요.` });
      return;
    }
    setTargetTile({ ...tile, side: nextSide });
    const center = gridToScreen(
      tile.x + (footprint.width - 1) / 2,
      tile.y + (footprint.height - 1) / 2,
    );
    gameEngine.moveCamera(center.x, center.y);
  };
  const rotateBuilding = () => {
    if (!regularBuildingPlacement || !isPlacementReady || placementInFlight.current) return;
    setIsBuildingMirrored((previous) => !previous);
  };
  const handleTileClick = useCallback(
    ({ gridX, gridY }: GameEngineEvents['tile:click']) => {
      if (!isPlacing) {
        selectEntity(null);
        return;
      }
      if (placementInFlight.current) return;
      setTargetTile((previous) => placementAt({ x: gridX, y: gridY }, previous.side));
    },
    [isPlacing, selectEntity, placementAt],
  );

  const handleEntityClick = useCallback(
    ({ type, id }: GameEngineEvents['entity:click']) => {
      selectEntity({ type, id });
      if (
        type === 'building' &&
        openRide &&
        buildingsQuery.data?.buildings.some(
          (item) => item.id === id && item.typeId === PARK_DINOSAUR_RIDES.buildingTypeId,
        )
      ) {
        openRide(id);
        return;
      }
      openModal(
        type === 'dinosaur' ? 'dinosaur_detail' : 'building_detail',
        type === 'dinosaur' ? { dinosaurId: id } : { buildingId: id },
      );
    },
    [selectEntity, openModal, openRide, buildingsQuery.data],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    mounted.current = true;
    setIsReady(false);
    setError(null);
    gameEngine
      .initialize(container)
      .then(() => {
        if (!cancelled) setIsReady(true);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause);
      });
    return () => {
      cancelled = true;
      mounted.current = false;
      gameEngine.destroy();
    };
  }, []);

  useEffect(() => {
    if (!isReady) return;
    gameEngine.on('tile:click', handleTileClick);
    gameEngine.on('placement:move', handleTileClick);
    gameEngine.on('entity:click', handleEntityClick);
    return () => {
      gameEngine.off('tile:click', handleTileClick);
      gameEngine.off('placement:move', handleTileClick);
      gameEngine.off('entity:click', handleEntityClick);
    };
  }, [handleTileClick, handleEntityClick, isReady]);

  useEffect(() => {
    if (isReady && dinosaursQuery.data) gameEngine.syncDinosaurs(dinosaursQuery.data.dinosaurs);
  }, [isReady, dinosaursQuery.data]);
  useEffect(() => {
    if (isReady && buildingsQuery.data) gameEngine.syncBuildings(buildingsQuery.data.buildings);
  }, [isReady, buildingsQuery.data]);
  const branchRoad = branch?.road;
  useEffect(() => {
    if (isReady && operations) {
      const layout = branchRoad ? { ...operations, branchRoad } : operations;
      gameEngine.syncPark(baseWidth, baseHeight, layout);
    }
  }, [isReady, operations, baseWidth, baseHeight, branchRoad]);
  useEffect(() => {
    if (isReady && safari) gameEngine.syncSafari(safari);
  }, [isReady, safari]);

  useEffect(() => {
    if (!placementData) {
      setPreparedPlacement(null);
      setIsBuildingMirrored(false);
      return;
    }
    if (
      !isReady ||
      !park ||
      !dinosaursQuery.data ||
      !buildingsQuery.data ||
      placementData === preparedPlacement
    )
      return;
    let initialTarget: Tile;
    const preferredBranch =
      placementData.preferredTile && branchTiles.has(tileKey(placementData.preferredTile))
        ? placementData.preferredTile
        : undefined;
    if (moveFromX !== undefined && moveFromY !== undefined)
      initialTarget = { x: moveFromX, y: moveFromY };
    else if (placementData.type === 'entrance' && operations?.suggestedEntrance)
      initialTarget = operations.suggestedEntrance;
    else if (placementData.type === 'dinosaur') {
      const dinosaur = dinosaursQuery.data?.dinosaurs.find((dino) => dino.id === placementData.id);
      initialTarget = suggestDinosaurPlacement(
        dinosaur && preferredBranch
          ? {
              ...dinosaur,
              positionX: preferredBranch.x,
              positionY: preferredBranch.y,
              isInPark: false,
            }
          : (dinosaur ?? {
              id: placementData.id ?? '',
              speciesId: placementData.speciesId ?? 'parasaurolophus',
              positionX: preferredBranch?.x ?? 9,
              positionY: preferredBranch?.y ?? 9,
              isInPark: false,
            }),
        preferredBranch
          ? buildingsQuery.data.buildings.filter((b) =>
              branchTiles.has(tileKey({ x: b.positionX, y: b.positionY })),
            )
          : buildingsQuery.data.buildings,
        dinosaursQuery.data?.dinosaurs ?? [],
        gridWidth,
        gridHeight,
        minX,
        minY,
      );
    } else if (placementData.type === 'building' && placementData.id) {
      initialTarget = { x: 12, y: 10 };
    } else {
      const suggestion = placementData.preferredTile ?? { x: 12, y: 10 };
      const candidates = getOwnedParkTiles(
        baseWidth,
        baseHeight,
        earlyParcel,
        islandParcelIds,
      ).filter((tile) => !!preferredBranch === branchTiles.has(tileKey(tile)));
      candidates.sort(
        (a, b) =>
          Math.abs(a.x - suggestion.x) +
          Math.abs(a.y - suggestion.y) -
          Math.abs(b.x - suggestion.x) -
          Math.abs(b.y - suggestion.y),
      );
      initialTarget = candidates.find((tile) => !placementProblem(tile)) ?? suggestion;
    }
    setTargetTile(placementAt(initialTarget, moveFromSide));
    setIsBuildingMirrored(savedBuildingMirrored);
    setPreparedPlacement(placementData);
    const width = placementData.type === 'dinosaur' ? 1 : footprint.width;
    const height = placementData.type === 'dinosaur' ? 1 : footprint.height;
    const x = initialTarget.x + (width - 1) / 2;
    const y = initialTarget.y + (height - 1) / 2;
    if (relocatingFacility) {
      const center = gridToScreen(x, y);
      gameEngine.moveCamera(center.x, center.y);
    } else {
      gameEngine.focusTile(x, y);
    }
  }, [
    isReady,
    placementData,
    preparedPlacement,
    branchTiles,
    park,
    operations,
    moveFromX,
    moveFromY,
    moveFromSide,
    savedBuildingMirrored,
    relocatingFacility,
    dinosaursQuery.data,
    buildingsQuery.data,
    gridWidth,
    gridHeight,
    minX,
    minY,
    baseWidth,
    baseHeight,
    earlyParcel,
    islandParcelIds,
    footprint.width,
    footprint.height,
    placementProblem,
    placementAt,
  ]);

  useEffect(() => {
    if (!isReady) return;
    gameEngine.setPlacementMode(
      isPlacing,
      isPlacementReady && relocatingFacility ? (placementData.id ?? null) : null,
    );
    gameEngine.setShowGrid(!relocatingFacility && (showGrid || isPlacing));
    if (isPlacing) {
      if (typeId) {
        if (regularBuildingPlacement) {
          gameEngine.previewBuilding(
            typeId,
            targetTile,
            !placementIssue,
            undefined,
            isPlacementReady ? isBuildingMirrored : savedBuildingMirrored,
          );
        } else {
          gameEngine.previewBuilding(typeId, targetTile, !placementIssue, targetTile.side);
        }
        if (isPlacementReady && !relocatingFacility) {
          keepPlacementInView(
            containerRef.current,
            placementPanelRef.current,
            targetTile,
            footprint,
          );
        }
      } else {
        gameEngine.highlightTile(targetTile.x, targetTile.y);
        if (isPlacementReady) {
          keepPlacementInView(
            containerRef.current,
            placementPanelRef.current,
            targetTile,
            ONE_TILE,
          );
        }
      }
    }
  }, [
    isReady,
    isPlacing,
    isPlacementReady,
    targetTile,
    typeId,
    footprint,
    placementIssue,
    showGrid,
    relocatingFacility,
    placementData,
    regularBuildingPlacement,
    isBuildingMirrored,
    savedBuildingMirrored,
  ]);
  useEffect(() => {
    if (isPlacing) containerRef.current?.focus({ preventScroll: true });
  }, [isPlacing]);

  const handleMapKeyDown = (event: KeyboardEvent<HTMLDivElement>, reserve = false) => {
    if (!isPlacing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!placementInFlight.current) cancelPlacement();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      void confirmPlacement(reserve);
      return;
    }
    const offsets: Record<string, [number, number]> = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    if (!placementInFlight.current)
      setTargetTile(({ x, y, side }) =>
        placementAt(
          {
            x: Math.max(minX, Math.min(gridWidth - 1, x + offset[0])),
            y: Math.max(minY, Math.min(gridHeight - 1, y + offset[1])),
          },
          side,
        ),
      );
  };

  return {
    containerRef,
    placementPanelRef,
    isReady,
    error,
    engine: gameEngine,
    handleMapKeyDown,
    isPlacing,
    isSavingPlacement,
    isPlacementReady,
    targetTile,
    placementData,
    relocatingFacility,
    canConfirmPlacement,
    placementIssue,
    checkingDinosaurPlacement,
    dinosaurPlacementUnavailable,
    refreshDinosaurPreview,
    dinosaurPlacementEstimate:
      shouldPreviewDinosaur && !checkingDinosaurPlacement && !dinosaurPreviewError
        ? dinosaurPlacementEstimate
        : undefined,
    welfare,
    confirmPlacement,
    selectDinosaurHabitat,
    rotateEntrance,
    movingParkEntrance,
    rotateBuilding,
    regularBuildingPlacement,
    isBuildingMirrored,
    dinosaursQuery,
    buildingsQuery,
    operationsQuery,
  };
}
