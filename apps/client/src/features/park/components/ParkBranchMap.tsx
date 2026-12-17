import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  getIslandParcel,
  getIslandParcelCatalog,
  getParkBranchRoads,
  getParkOwnedPlots,
  getPathDiagonalShoulders,
  getSafariBarrierTiles,
  getSafariOccupiedTiles,
  resolveParkIslandLayout,
  branchRoundTripSeconds,
  PARK_SHUTTLE,
  type BuildingResponse,
  type ParkParcelsResponse,
  type ParkFenceLayout,
  type ParkSafariResponse,
  type BoundaryTile,
} from '@dino-park/shared';
import { buildingFootprint } from '@/game/logic/placement';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen } from '@/game/engine/IsometricGrid';
import { projectGround } from '@/game/engine/ParkCamera';
import './ParkBranch.css';

interface Props {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  data: ParkParcelsResponse;
  updatedAt: number;
  buildings?: BuildingResponse[];
  safari?: ParkSafariResponse;
  fenceLayout?: ParkFenceLayout;
  selectedId?: string;
  overview: boolean;
  canOpen: boolean;
  onOpen: () => void;
}

const projectTile = ({ x, y }: BoundaryTile) => gridToScreen(x, y);
function corners(id: string) {
  const plot = getIslandParcel(id)?.bounds;
  if (!plot) return [];
  const x = plot.x - 0.5,
    y = plot.y - 0.5;
  return [
    gridToScreen(x, y),
    gridToScreen(x + plot.width, y),
    gridToScreen(x + plot.width, y + plot.height),
    gridToScreen(x, y + plot.height),
  ];
}

// Animate the one confirmed departure. An idle vehicle waits for passengers.
export function routeProgress(length: number, elapsed: number) {
  const trip = branchRoundTripSeconds(length);
  const ride = length * PARK_SHUTTLE.secondsPerBusTile;
  if (ride <= 0 || elapsed <= 0 || elapsed >= trip) return 0;
  return Math.max(0, Math.min(1, elapsed / ride, (trip / 2 + ride - elapsed) / ride));
}

export default function ParkBranchMap({
  engine,
  mapRef,
  data,
  updatedAt,
  buildings,
  safari,
  fenceLayout,
  selectedId,
  overview,
  canOpen,
  onOpen,
}: Props) {
  const { branch, gridSizeX, gridSizeY, islandParcelIds } = data;
  const site = branch?.site;
  const starter = data.firstParcel?.owned ?? null;
  const previewing = !!(selectedId && branch?.offers[selectedId]);
  const routes = useMemo(() => {
    if (!previewing || site) return;
    const path = safari?.tour?.path ?? [];
    const blocked = (buildings ?? []).flatMap(buildingFootprint);
    blocked.push(...(fenceLayout?.perimeter ?? []).map(({ tile }) => tile));
    if (safari)
      blocked.push(
        ...getSafariOccupiedTiles(safari.layout, path),
        ...getSafariBarrierTiles(safari.layout),
        ...path.slice(1).flatMap((tile, i) => getPathDiagonalShoulders(path[i], tile)),
      );
    return getParkBranchRoads(
      getParkOwnedPlots(gridSizeX, gridSizeY, starter, islandParcelIds),
      getIslandParcelCatalog(resolveParkIslandLayout(gridSizeX, gridSizeY, starter)),
      blocked,
    );
  }, [
    buildings,
    fenceLayout,
    gridSizeX,
    gridSizeY,
    islandParcelIds,
    previewing,
    safari,
    site,
    starter,
  ]);
  const road = site?.road ?? (selectedId && previewing ? routes?.get(selectedId) : undefined);
  const waypoints = useMemo(
    () => (road ? [road.start, ...road.tiles, road.end].map(projectTile) : []),
    [road],
  );
  const target = !!selectedId && (previewing || site?.parcelIds.includes(selectedId));
  const wasFocused = useRef(false);
  useEffect(() => {
    if (overview && wasFocused.current && !target) engine.fitIsland();
    wasFocused.current = !!target;
  }, [overview, target, engine]);
  const group = useRef<SVGGElement>(null);
  const gate = useRef<HTMLButtonElement>(null);
  const vehicle = useRef<HTMLImageElement>(null);

  // Fit the whole route once per selection, leaving room for the mobile drawer.
  const fit = useMemo(() => {
    if (!target || !selectedId || !waypoints.length) return;
    const points = [...waypoints, ...corners(selectedId)];
    const x = points.map((p) => p.x),
      y = points.map((p) => p.y);
    return {
      minX: Math.min(...x),
      maxX: Math.max(...x),
      minY: Math.min(...y),
      maxY: Math.max(...y),
    };
  }, [target, selectedId, waypoints]);
  const { minX, maxX, minY, maxY } = fit ?? {};
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      minX === undefined ||
      maxX === undefined ||
      minY === undefined ||
      maxY === undefined
    )
      return;
    const frame = requestAnimationFrame(() => {
      const panel = map.parentElement?.querySelector('.park-world__drawer--parcels');
      const portrait = map.clientWidth < map.clientHeight;
      const right = portrait ? 0 : (panel?.clientWidth ?? 0) + 66;
      const bottom = portrait ? (panel?.clientHeight ?? 0) + 24 : 0;
      const zoom = Math.min(
        1,
        (map.clientWidth - right - 84) / (maxX - minX),
        (map.clientHeight - bottom - 106) / (maxY - minY),
      );
      if (!(zoom > 0)) return;
      engine.setZoom(zoom);
      const effective = engine.getCameraState().zoom;
      engine.moveCamera(
        (minX + maxX + right / effective) / 2,
        (minY + maxY + bottom / effective) / 2,
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [engine, mapRef, minX, maxX, minY, maxY]);

  const now = branch?.now;
  const departure = site?.lastDeparture;
  useEffect(() => {
    const map = mapRef.current;
    const route = group.current;
    const pin = gate.current;
    if (!map || !route || !pin || !road || !waypoints.length) return;
    const car = vehicle.current;
    const elapsed = () =>
      departure != null && now != null
        ? (now - departure + Math.max(0, Date.now() - updatedAt)) / 1000
        : 0;
    let frame = 0;
    let matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    function position(point: BoundaryTile) {
      const { a, b, c, d, e, f } = matrix;
      return { x: point.x * a + point.y * c + e, y: point.x * b + point.y * d + f };
    }
    const drive = () => {
      if (!car) return;
      const t = elapsed();
      const offset = routeProgress(road.length, t) * (waypoints.length - 1);
      const index = Math.min(Math.floor(offset), waypoints.length - 2);
      const start = position(waypoints[index]),
        end = position(waypoints[index + 1]);
      const x = start.x + (end.x - start.x) * (offset - index);
      const y = start.y + (end.y - start.y) * (offset - index);
      const direction =
        (end.x >= start.x ? 1 : -1) *
        (t >= branchRoundTripSeconds(road.length) / 2 && t < branchRoundTripSeconds(road.length)
          ? -1
          : 1);
      car.style.transform = `translate(${x}px,${y}px) translate(-50%,-74%) scaleX(${direction})`;
    };
    const sync = () => {
      const camera = engine.getCameraState();
      const a = projectGround(1, 0, camera),
        b = projectGround(0, 1, camera),
        origin = projectGround(-camera.x, -camera.y, camera);
      const z = camera.zoom;
      matrix = {
        a: a.x * z,
        b: a.y * z,
        c: b.x * z,
        d: b.y * z,
        e: map.clientWidth / 2 + origin.x * z,
        f: map.clientHeight / 2 + origin.y * z,
      };
      route.setAttribute('transform', `matrix(${Object.values(matrix).join(' ')})`);
      const thickness = Math.min(28, Math.max(3, z * 18));
      route.style.setProperty('--road-width', thickness + 'px');
      route.style.setProperty('--planned-gaps', thickness * 1.5 + 'px ' + thickness * 1.8 + 'px');
      const point = position(waypoints[waypoints.length - 1]);
      pin.style.left = point.x + 'px';
      pin.style.top = point.y - (overview ? 0 : Math.min(90, z * 56)) + 'px';
      pin.style.setProperty('--pin-stem', (overview ? 0 : Math.min(90, z * 56)) + 'px');
      if (car) car.style.width = Math.min(55, Math.max(21, z * 43)) + 'px';
      drive();
    };
    const tick = () => {
      drive();
      if (elapsed() < branchRoundTripSeconds(road.length)) frame = requestAnimationFrame(tick);
    };
    sync();
    if (car && departure != null && elapsed() < branchRoundTripSeconds(road.length))
      frame = requestAnimationFrame(tick);
    engine.on('camera:move', sync);
    engine.on('camera:zoom', sync);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    observer?.observe(map);
    return () => {
      engine.off('camera:move', sync);
      engine.off('camera:zoom', sync);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [engine, mapRef, road, waypoints, now, updatedAt, departure, site?.vehicle, overview]);
  if (!road) return null;
  const built = !!site && site.status !== 'owned' && site.status !== 'building';
  const points = waypoints.map((p) => [p.x, p.y].join(',')).join(' ');
  const title = !site ? '매표소 예정지' : overview && canOpen ? '내 지점' : '지점 매표소';
  return (
    <div className="park-branch-map">
      <svg
        width="100%"
        height="100%"
        aria-label={built ? '지점 연결도로' : '지점 연결 예정 경로'}
        role="img"
      >
        <g ref={group} strokeLinejoin="round" strokeLinecap="round">
          {overview &&
            site?.parcelIds.map((id) => (
              <polygon
                key={id}
                points={corners(id)
                  .map((p) => [p.x, p.y].join(','))
                  .join(' ')}
                vectorEffect="non-scaling-stroke"
                fill="#efae3a30"
                stroke="#ffca68"
                strokeWidth="2"
              />
            ))}
          <polyline
            points={points}
            vectorEffect="non-scaling-stroke"
            className="park-branch-map__edge"
          />
          <polyline
            points={points}
            vectorEffect="non-scaling-stroke"
            className="park-branch-map__road"
            stroke={built ? '#f1c27e' : '#ffdc64'}
            strokeDasharray={built ? undefined : 'var(--planned-gaps)'}
          />
        </g>
      </svg>
      {site?.vehicle && (
        <img
          ref={vehicle}
          alt={site.vehicle === 'bus' ? '지점 단체버스' : '지점 지프'}
          src={
            site.vehicle === 'bus'
              ? '/assets/vehicles/shuttle-front.webp'
              : '/assets/safari-encounter/jeep.webp'
          }
        />
      )}
      <button
        ref={gate}
        type="button"
        className="park-branch-map__gate park-hud__plate"
        disabled={!canOpen || !site}
        onClick={onOpen}
      >
        {title}
      </button>
    </div>
  );
}
