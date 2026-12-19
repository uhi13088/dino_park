import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  getBoundaryCornerCutShape,
  getBoundaryCornerCutsIssue,
  getSafariBarrierEdgeKey,
  getSafariBarrierRouteCrossings,
  getSafariGate,
  safariLegMilliseconds,
  ownsParkTile,
  type BuildingResponse,
  type BoundaryCornerCut,
  type ParkSafariResponse,
  type ParkOperationsResponse,
  type SafariBarrierSegment,
  type SafariTile,
  type SafariZone,
  type SafariZoneKind,
} from '@dino-park/shared';
import { gridToScreen, screenToGrid } from '@game/engine/IsometricGrid';
import { safariBarrierGeometry, SECONDARY_FENCE_HEIGHT } from '@game/engine/SafariBarrierVisual';
import { getBuildingRasterArtwork, SAFARI_CARNIVORE_FENCE_HEIGHT } from '@game/parkArtwork';
import { drawSafariPark, safariMapArt, type SafariCamera } from './drawSafariPark';
import {
  sameSafariTile,
  safariDraftLayout,
  safariTileKey,
  type SafariBarrierEdge,
  type SafariDraft,
  type SafariMapTool,
} from './safariEditor';

type Point = { x: number; y: number };
type Viewport = { width: number; height: number };
type JeepMotion = { position: SafariTile; flipped: boolean; pathProgress: number };
type Gesture = {
  id: number;
  start: Point;
  startCamera: SafariCamera;
  startTile: SafariTile;
  lastTile: SafariTile;
  edit: boolean;
  remove: boolean;
  moved: boolean;
  painted: Set<string>;
};
type SafariMapProps = {
  safari: ParkSafariResponse;
  draft: SafariDraft;
  buildings: readonly BuildingResponse[];
  pathTiles: readonly SafariTile[];
  pathEdges?: ParkOperationsResponse['pathEdges'];
  fences?: ParkOperationsResponse['fenceLayout'];
  zone: SafariZoneKind;
  tool: SafariMapTool | null;
  canEdit: boolean;
  stage?: 0 | 1;
  traveling: boolean;
  route: SafariTile[];
  barrierSelection?: SafariBarrierEdge;
  blockedEdge?: SafariBarrierEdge;
  cornerSelection?: BoundaryCornerCut;
  breachPath?: readonly SafariTile[];
  onArrive: () => void;
  onApply: (tile: SafariTile, remove: boolean) => void;
  onBarrierSelect: (edge: SafariBarrierEdge) => void;
  onCornerSelect: (cut: BoundaryCornerCut) => void;
};

const MIN_ZOOM = 0.18;
const MAX_ZOOM = 1.6;
const GATE_APPROACH_TILES = 1.95;
const GATE_SWING_TILES = 0.7;
const constrain = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const zoomLimit = (value: number) => constrain(value, MIN_ZOOM, MAX_ZOOM);
const movesLeft = (from?: SafariTile, to?: SafariTile) =>
  !!from && !!to && to.x - from.x < to.y - from.y;

function centerOn(tiles: SafariTile[], size: Viewport, maxZoom = 0.96): SafariCamera {
  const points = tiles.map(({ x, y }) => gridToScreen(x, y));
  const xList = points.map(({ x }) => x);
  const yList = points.map(({ y }) => y);
  const left = Math.min(...xList);
  const right = Math.max(...xList);
  const top = Math.min(...yList);
  const bottom = Math.max(...yList);
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2 - 15,
    zoom: Math.min(
      maxZoom,
      zoomLimit(Math.min(size.width / (right - left + 125), size.height / (bottom - top + 142))),
    ),
  };
}

function plotCorners({ width, height, minX = 0, minY = 0 }: ParkSafariResponse['bounds']) {
  return [
    { x: minX, y: minY },
    { x: width - 1, y: minY },
    { x: minX, y: height - 1 },
    { x: width - 1, y: height - 1 },
  ];
}

function selectPlotFocus(draft: SafariDraft, bounds: ParkSafariResponse['bounds']) {
  const tiles = [
    ...draft.zones.herbivore.tiles,
    ...draft.zones.carnivore.tiles,
    ...(draft.secondaryBarrier ?? []).flatMap(({ from, to }) => [from, to]),
  ];
  return tiles.length > 0 ? tiles : plotCorners(bounds);
}

function toWorld(point: Point, camera: SafariCamera, size: Viewport): Point {
  return {
    x: camera.x + (point.x - size.width / 2) / camera.zoom,
    y: camera.y + (point.y - size.height / 2) / camera.zoom,
  };
}

function visibleTile(point: Point, camera: SafariCamera, size: Viewport) {
  const world = toWorld(point, camera, size);
  return screenToGrid(world.x, world.y);
}

const neighborSteps: Point[] = [
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: 1 },
];

const corners = [
  { key: 'nw', x: -0.5, y: -0.5 },
  { key: 'ne', x: 0.5, y: -0.5 },
  { key: 'se', x: 0.5, y: 0.5 },
  { key: 'sw', x: -0.5, y: 0.5 },
] as const;

function cornerEdges(cut: BoundaryCornerCut, zone: SafariZone): SafariBarrierEdge[] {
  const { axis, sides } = getBoundaryCornerCutShape(cut);
  return zone.cornerCuts?.some(({ tile }) => sameSafariTile(tile, cut.tile))
    ? [{ from: cut.tile, to: cut.tile, axis }]
    : sides.map((to) => ({ from: cut.tile, to }));
}

function visibleCorner(
  tile: SafariTile,
  world: Point,
  zone: SafariZone,
): BoundaryCornerCut | undefined {
  const existing = zone.cornerCuts?.find((cut) => sameSafariTile(cut.tile, tile));
  if (existing) return existing;
  let nearest: BoundaryCornerCut | undefined;
  let score = Infinity;
  for (const corner of corners) {
    const cut = { tile, corner: corner.key };
    if (getBoundaryCornerCutsIssue([cut], zone.tiles)) continue;
    const point = gridToScreen(tile.x + corner.x, tile.y + corner.y);
    const distance = Math.hypot(world.x - point.x, world.y - point.y);
    if (distance >= score) continue;
    nearest = cut;
    score = distance;
  }
  return nearest;
}

function barrierDistance(point: Point, edge: SafariBarrierEdge, lift = 0) {
  const { left, right } = safariBarrierGeometry(edge);
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const along = constrain(
    ((point.x - left.x) * dx + (point.y + lift - left.y) * dy) / (dx * dx + dy * dy),
    0,
    1,
  );
  return Math.hypot(point.x - left.x - dx * along, point.y + lift - left.y - dy * along);
}

function visibleBarrier(
  point: Point,
  camera: SafariCamera,
  size: Viewport,
  withinPlot: (tile: SafariTile) => boolean,
  segments: readonly SafariBarrierSegment[],
): SafariBarrierEdge | undefined {
  const world = toWorld(point, camera, size);
  const from = screenToGrid(world.x, world.y);
  let nearest: SafariBarrierEdge | undefined;
  let score = 12 / camera.zoom;
  for (const edge of segments) {
    const distance = Math.min(
      barrierDistance(world, edge),
      barrierDistance(world, edge, SECONDARY_FENCE_HEIGHT / 2),
      barrierDistance(world, edge, SECONDARY_FENCE_HEIGHT),
    );
    if (distance <= score) {
      nearest = edge;
      score = distance;
    }
  }
  const edges: SafariBarrierEdge[] = withinPlot(from)
    ? neighborSteps
        .map(({ x, y }) => ({ from, to: { x: from.x + x, y: from.y + y } }))
        .filter(({ to }) => withinPlot(to))
    : [];
  // Keep a direct hit on a raised segment, while allowing a closer bare edge to win.
  score = nearest ? score - 1 / camera.zoom : Infinity;
  for (const edge of edges) {
    const distance = barrierDistance(world, edge);
    if (distance < score) {
      nearest = edge;
      score = distance;
    }
  }
  return nearest;
}

function canPaintRemove(
  draft: SafariDraft,
  zone: SafariZoneKind,
  tool: SafariMapTool | null,
  tile: SafariTile,
) {
  if (!tool || tool === 'stop' || tool === 'barrier') return false;
  return draft.zones[zone][tool === 'fence' ? 'tiles' : tool].some(
    (entry) => safariTileKey(entry) === safariTileKey(tile),
  );
}

function edgeCamera(camera: SafariCamera, bounds: ParkSafariResponse['bounds']): SafariCamera {
  const corners = plotCorners(bounds).map(({ x, y }) => gridToScreen(x, y));
  const x = corners.map((point) => point.x);
  const y = corners.map((point) => point.y);
  return {
    ...camera,
    x: constrain(camera.x, Math.min(...x) - 70, Math.max(...x) + 70),
    y: constrain(camera.y, Math.min(...y) - 70, Math.max(...y) + 70),
  };
}

function drawCursorPath(gesture: Gesture, tile: SafariTile, paint: (tile: SafariTile) => void) {
  // Interpolate drag samples along cardinal grid steps. A diagonal by itself only touches a corner.
  let { x, y } = gesture.lastTile;
  while (x !== tile.x || y !== tile.y) {
    if (Math.abs(tile.x - x) >= Math.abs(tile.y - y)) x += Math.sign(tile.x - x);
    else y += Math.sign(tile.y - y);
    paint({ x, y });
  }
  gesture.lastTile = tile;
}

export default function SafariMap({
  safari,
  draft,
  buildings,
  pathTiles,
  pathEdges,
  fences,
  zone,
  tool,
  canEdit,
  stage,
  traveling,
  route,
  barrierSelection,
  blockedEdge,
  cornerSelection,
  breachPath,
  onArrive,
  onApply,
  onBarrierSelect,
  onCornerSelect,
}: SafariMapProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const firstFit = useRef(false);
  const [size, setSize] = useState<Viewport>({ width: 0, height: 0 });
  const [camera, setCamera] = useState<SafariCamera>({ x: 0, y: 390, zoom: MIN_ZOOM });
  const [focused, setFocused] = useState(false);
  const [tile, setTile] = useState<SafariTile>();
  const [jeepMotion, setJeepMotion] = useState<JeepMotion>();
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(new Map());
  const editing = stage === undefined;
  const tour = safari.tour;
  const view = stage !== undefined && !traveling ? tour?.views[stage] : undefined;
  const gate = useMemo(
    () => (editing ? getSafariGate(safariDraftLayout(draft), route) : tour?.gate),
    [draft, editing, route, tour?.gate],
  );
  const paths = useMemo(() => {
    const used = new Set(Object.values(safariMapArt));
    for (const building of buildings) {
      const path = getBuildingRasterArtwork(building.typeId)?.path;
      if (path) used.add(path);
    }
    return [...used].sort().join('|');
  }, [buildings]);
  const jeep = traveling
    ? (jeepMotion?.position ?? (stage === 1 ? tour?.path.at(-1) : tour?.path[0]))
    : view?.tile;
  const jeepFlipped = traveling
    ? (jeepMotion?.flipped ??
      (stage === 1
        ? movesLeft(tour?.path.at(-1), tour?.path.at(-2))
        : movesLeft(tour?.path[0], tour?.path[1])))
    : stage === 1
      ? movesLeft(tour?.path.at(-2), tour?.path.at(-1))
      : movesLeft(tour?.path[0], tour?.path[1]);
  const gateEntry = gate
    ? (tour?.path.findIndex((tile) => sameSafariTile(tile, gate.inside)) ?? -1)
    : -1;
  const gateCrossing = gateEntry - 0.5;
  const gateOpening =
    traveling && gateEntry > 0
      ? constrain(
          (GATE_APPROACH_TILES - Math.abs((jeepMotion?.pathProgress ?? 0) - gateCrossing)) /
            GATE_SWING_TILES,
          0,
          1,
        )
      : 0;
  const jeepCrossings = useMemo(
    () => getSafariBarrierRouteCrossings(safari.layout, tour?.path ?? []),
    [safari.layout, tour?.path],
  );

  useEffect(() => {
    let current = true;
    for (const src of paths.split('|')) {
      const image = new Image();
      image.src = src;
      void image
        .decode()
        .then(() => {
          if (!current) return;
          setImages((loaded) => (loaded.has(src) ? loaded : new Map(loaded).set(src, image)));
        })
        .catch(() => undefined);
    }
    return () => {
      current = false;
    };
  }, [paths]);

  useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const resize = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (size.width === 0 || firstFit.current) return;
    firstFit.current = true;
    setCamera(centerOn(selectPlotFocus(draft, safari.bounds), size));
  }, [draft, safari.bounds, size]);

  useEffect(() => {
    if (!view || !size.width) return;
    const visiblePen = draft.zones[view.zoneKind].tiles;
    const approach = view.zoneKind === 'carnivore' && gate ? [gate.outside] : [];
    setCamera(centerOn([view.tile, ...visiblePen, ...approach], size, 1.25));
  }, [draft.zones, gate, size, view]);

  useEffect(() => {
    if (!traveling || !tour || tour.path.length < 2) {
      setJeepMotion(undefined);
      return;
    }
    const path = tour.path;
    const duration = safariLegMilliseconds(path);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let beginning: number | undefined;
    const follow = (now: number) => {
      beginning ??= now;
      const fraction = Math.min(1, (now - beginning) / duration);
      const index = (stage === 1 ? 1 - fraction : fraction) * (path.length - 1);
      const tileIndex = Math.min(path.length - 2, Math.floor(index));
      const a = path[tileIndex]!;
      const b = path[tileIndex + 1]!;
      const tween = index - tileIndex;
      const position = { x: a.x + (b.x - a.x) * tween, y: a.y + (b.y - a.y) * tween };
      const center = gridToScreen(position.x, position.y);
      setJeepMotion({
        position,
        flipped: stage === 1 ? movesLeft(b, a) : movesLeft(a, b),
        pathProgress: index,
      });
      setCamera((previous) => ({ ...previous, x: center.x, y: center.y - 20 }));
      if (fraction < 1) frame = requestAnimationFrame(follow);
      else onArrive();
    };
    if (reducedMotion) {
      const timer = window.setTimeout(onArrive, duration);
      return () => window.clearTimeout(timer);
    }
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [traveling, tour, onArrive, stage]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !ctx || !size.width || !size.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(size.width * dpr);
    const height = Math.round(size.height * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSafariPark(ctx, {
      viewport: size,
      camera,
      safari,
      draft,
      buildings,
      pathTiles,
      pathEdges,
      fences,
      images,
      activeZone: zone,
      selectedTile: editing && focused ? tile : undefined,
      selectedEdges: editing
        ? tool === 'barrier' && barrierSelection
          ? [barrierSelection]
          : tool === 'fence' && cornerSelection
            ? cornerEdges(cornerSelection, draft.zones[zone])
            : undefined
        : undefined,
      blockedEdge: editing ? blockedEdge : undefined,
      breachPath,
      route: editing ? route : tour?.path,
      tourView: view,
      gate: gate ?? undefined,
      gateOpening,
      jeep,
      jeepFlipped,
      barrierOpening: (segment) => {
        if (segment.kind !== 'gate') return 0;
        if (segment.open) return 1;
        const crossing = jeepCrossings.get(getSafariBarrierEdgeKey(segment));
        if (!traveling || crossing === undefined || !jeepMotion) return 0;
        return constrain(
          (GATE_APPROACH_TILES - Math.abs(jeepMotion.pathProgress - crossing)) / GATE_SWING_TILES,
          0,
          1,
        );
      },
      edit: editing && canEdit,
    });
  }, [
    buildings,
    camera,
    canEdit,
    draft,
    editing,
    focused,
    gate,
    gateOpening,
    images,
    jeep,
    jeepCrossings,
    jeepFlipped,
    jeepMotion,
    barrierSelection,
    blockedEdge,
    cornerSelection,
    breachPath,
    pathTiles,
    pathEdges,
    fences,
    safari,
    route,
    size,
    tile,
    tool,
    tour,
    traveling,
    view,
    zone,
  ]);

  const inBounds = ({ x, y }: SafariTile) =>
    ownsParkTile(
      safari.bounds.baseWidth ?? safari.bounds.width,
      safari.bounds.baseHeight ?? safari.bounds.height,
      safari.bounds.earlyParcel,
      x,
      y,
      safari.bounds.islandParcelIds,
    );
  const pointerPosition = ({
    clientX,
    clientY,
    currentTarget,
  }: PointerEvent<HTMLCanvasElement>) => {
    const rect = currentTarget.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const paint = (action: Gesture, position: SafariTile) => {
    const key = safariTileKey(position);
    if (!inBounds(position) || action.painted.has(key)) return;
    action.painted.add(key);
    onApply(position, action.remove);
  };
  const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (gesture.current || event.button > 0) return;
    const point = pointerPosition(event);
    const nextTile = visibleTile(point, camera, size);
    gesture.current = {
      id: event.pointerId,
      edit: editing && canEdit && tool !== null,
      start: point,
      startCamera: camera,
      startTile: nextTile,
      lastTile: nextTile,
      remove: canPaintRemove(draft, zone, tool, nextTile),
      moved: false,
      painted: new Set(),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const point = pointerPosition(event);
    const nextTile = visibleTile(point, camera, size);
    const action = gesture.current;
    if (!action) {
      if (event.pointerType === 'mouse' && inBounds(nextTile)) setTile(nextTile);
      return;
    }
    if (action.id !== event.pointerId) return;
    const dx = point.x - action.start.x;
    const dy = point.y - action.start.y;
    const moved = Math.hypot(dx, dy) > 6;
    if (!moved && !action.moved) return;
    if (action.edit && tool !== 'barrier') {
      if (!action.moved && tool !== 'stop') paint(action, action.startTile);
      if (tool !== 'stop') drawCursorPath(action, nextTile, (p) => paint(action, p));
      if (inBounds(nextTile)) setTile(nextTile);
    } else if (!traveling) {
      setCamera(
        edgeCamera(
          {
            ...action.startCamera,
            x: action.startCamera.x - dx / action.startCamera.zoom,
            y: action.startCamera.y - dy / action.startCamera.zoom,
          },
          safari.bounds,
        ),
      );
    }
    action.moved = true;
  };
  const pointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const action = gesture.current;
    if (!action || action.id !== event.pointerId) return;
    gesture.current = null;
    const point = pointerPosition(event);
    const nextTile = visibleTile(point, camera, size);
    if (action.edit && tool === 'barrier' && !action.moved) {
      const edge = visibleBarrier(point, camera, size, inBounds, draft.secondaryBarrier ?? []);
      if (edge) onBarrierSelect(edge);
    } else if (action.edit && tool !== 'barrier' && (!action.moved || tool === 'stop')) {
      const world = toWorld(point, camera, size);
      const pen = draft.zones[zone];
      const lift = zone === 'carnivore' ? SAFARI_CARNIVORE_FENCE_HEIGHT : 13;
      const corner =
        tool === 'fence'
          ? (visibleCorner(nextTile, world, pen) ??
            [lift, lift / 2]
              .map((height) => {
                const ground = { x: world.x, y: world.y + height };
                const cut = visibleCorner(screenToGrid(ground.x, ground.y), ground, pen);
                return cut &&
                  cornerEdges(cut, pen).some(
                    (edge) => barrierDistance(world, edge, height) <= 9 / camera.zoom,
                  )
                  ? cut
                  : undefined;
              })
              .find((cut) => cut))
          : undefined;
      if (corner) onCornerSelect(corner);
      else paint(action, nextTile);
    }
    if (inBounds(nextTile)) setTile(nextTile);
  };
  const mapKeys = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!editing || traveling) return;
    const current = tile ?? screenToGrid(camera.x, camera.y);
    if (canEdit && tool && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (!inBounds(current)) return;
      if (tool === 'barrier') {
        const existing = draft.secondaryBarrier?.find(
          ({ from, to }) => sameSafariTile(from, current) || sameSafariTile(to, current),
        );
        onBarrierSelect(existing ?? { from: current, to: current, axis: 'horizontal' });
      } else {
        const corner =
          tool === 'fence'
            ? visibleCorner(current, gridToScreen(current.x, current.y), draft.zones[zone])
            : undefined;
        if (corner) onCornerSelect(corner);
        else onApply(current, canPaintRemove(draft, zone, tool, current));
      }
      return;
    }
    const directions: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    if (tool === 'fence' && canEdit && event.shiftKey && inBounds(current)) {
      const cursorCorner = {
        ArrowLeft: 'nw',
        ArrowRight: 'se',
        ArrowUp: 'ne',
        ArrowDown: 'sw',
      } as const;
      const cut = {
        tile: current,
        corner: cursorCorner[event.key as keyof typeof cursorCorner],
      };
      if (!getBoundaryCornerCutsIssue([cut], draft.zones[zone].tiles)) onCornerSelect(cut);
      return;
    }
    if (tool === 'barrier' && canEdit && event.shiftKey && inBounds(current)) {
      const to = { x: current.x + direction.x, y: current.y + direction.y };
      if (inBounds(to)) onBarrierSelect({ from: current, to });
      return;
    }
    const next = {
      x: constrain(current.x + direction.x, safari.bounds.minX ?? 0, safari.bounds.width - 1),
      y: constrain(current.y + direction.y, safari.bounds.minY ?? 0, safari.bounds.height - 1),
    };
    const p = gridToScreen(next.x, next.y);
    setTile(next);
    if (
      Math.abs(p.x - camera.x) * camera.zoom > size.width / 2 - 48 ||
      Math.abs(p.y - camera.y) * camera.zoom > size.height / 2 - 48
    )
      setCamera((currentCamera) => ({ ...currentCamera, x: p.x, y: p.y - 8 }));
  };

  return (
    <div className="safari-map" ref={frameRef}>
      <canvas
        ref={canvasRef}
        role="application"
        tabIndex={0}
        aria-label={
          !editing
            ? '지프 관람 지도'
            : tool === 'fence'
              ? '사파리 지도. 방향키로 이동, Enter로 울타리 모서리 선택 또는 편집'
              : tool === 'barrier'
                ? '사파리 지도. 방향키로 이동, Enter로 차단선 선택'
                : '사파리 지도. 방향키로 칸 선택, Enter로 편집'
        }
        data-camera-x={camera.x}
        data-camera-y={camera.y}
        data-camera-zoom={camera.zoom}
        data-gate-open={gateOpening >= 0.95}
        data-jeep-x={jeep?.x}
        data-jeep-y={jeep?.y}
        data-map-action={editing ? (tool ?? 'pan') : 'watch'}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerLeave={() => {
          if (!focused && !gesture.current) setTile(undefined);
        }}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          gesture.current = null;
        }}
        onLostPointerCapture={() => {
          gesture.current = null;
        }}
        onKeyDown={mapKeys}
      />
      {!traveling && (
        <div className="safari-map__camera" aria-label="지도 보기">
          <button
            type="button"
            aria-label="지도 축소"
            onClick={() =>
              setCamera((current) => ({ ...current, zoom: zoomLimit(current.zoom / 1.28) }))
            }
          >
            −
          </button>
          <button
            type="button"
            aria-label={view ? '정차 지점에 맞추기' : '사파리 전체 보기'}
            onClick={() =>
              setCamera(
                centerOn(
                  view
                    ? [view.tile, ...draft.zones[view.zoneKind].tiles]
                    : selectPlotFocus(draft, safari.bounds),
                  size,
                ),
              )
            }
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M9 5H5v4m10-4h4v4M5 15v4h4m10-4v4h-4M9 12h6m-3-3v6"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            aria-label="지도 확대"
            onClick={() =>
              setCamera((current) => ({ ...current, zoom: zoomLimit(current.zoom * 1.28) }))
            }
          >
            +
          </button>
        </div>
      )}
    </div>
  );
}
