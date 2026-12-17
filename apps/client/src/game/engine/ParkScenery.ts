import * as PIXI from 'pixi.js';
import type {
  BoundaryCornerCut,
  ParkIslandLayout,
  ParkOperationsResponse,
  ParkParcelBounds,
} from '@dino-park/shared';
import { gridToScreen } from './IsometricGrid';
import { ParkShuttles } from './ParkShuttles';
import { createParkVisitor, ParkHarbor, type HarborGuestRoute } from './ParkHarbor';
import { projectHarborTrail } from './ParkHarborRoute';
import {
  drawParkBoundary,
  getEntranceThresholdOutline,
  getHarborGateTrail,
  getParkEntranceFrame,
  ParkExterior,
  type ParkEntranceFrame,
} from './ParkExterior';

export { PARK_MEADOW_COLOR, parkEnvironmentTexturePaths } from './ParkExterior';

type Tile = { x: number; y: number };
type PathEdges = ParkOperationsResponse['pathEdges'];
type Exhibit = NonNullable<ParkOperationsResponse['admission']>['exhibits'][number];

type ViewingStep = { from: Tile; to: Tile; seconds: number; watching?: boolean };
type ViewingWalk = {
  points: Tile[];
  stopIndices: number[];
  steps: ViewingStep[];
  duration: number;
  arrival: number;
};

type VisitorGroup = {
  route: Tile[];
  viewing: ViewingWalk[];
  walkers: PIXI.Graphics[];
  waiting: number;
  marker?: PIXI.Graphics;
};

const roadTileKey = ({ x, y }: Tile) => `${x},${y}`;
const projectPath = (tiles: readonly Tile[]) => tiles.map(({ x, y }) => gridToScreen(x, y));

function buildViewingWalk(
  route: Tile[],
  frontage: readonly Tile[],
  options: { cornerIndex?: number; viewingTiles?: ReadonlySet<string>; departure?: Tile[] } = {},
): ViewingWalk | undefined {
  const { cornerIndex, viewingTiles, departure } = options;
  if (frontage.length < (viewingTiles ? 1 : 2)) return undefined;
  const points = frontage.map(({ x, y }) => gridToScreen(x, y));
  const gatePathEnd = route[route.length - 1];
  if (points[0].x !== gatePathEnd?.x || points[0].y !== gatePathEnd?.y) return undefined;
  const stopIndices = points
    .map((_, index) => index)
    .filter((index) =>
      viewingTiles
        ? viewingTiles.has(roadTileKey(frontage[index]))
        : cornerIndex === undefined ||
          index === 0 ||
          index === cornerIndex - 1 ||
          index === points.length - 1,
    );
  if (!stopIndices.length) return undefined;

  const steps: ViewingStep[] = [];
  let duration = 0;
  const addStep = (from: Tile, to: Tile, walkSpeed: number) => {
    const seconds = Math.hypot(to.x - from.x, to.y - from.y) / walkSpeed;
    if (seconds <= 0) return;
    steps.push({ from, to, seconds });
    duration += seconds;
  };
  for (let i = 1; i < route.length; i++) addStep(route[i - 1], route[i], 55);
  const arrival = duration;
  for (const [i, point] of points.entries()) {
    if (i > 0) addStep(points[i - 1], point, viewingTiles ? 38 : 29);
    if (!stopIndices.includes(i)) continue;
    const seconds = viewingTiles ? 1 + (i % 2) * 0.25 : 1.6 + (i % 2) * 0.45;
    steps.push({ from: point, to: point, seconds, watching: true });
    duration += seconds;
  }
  const end = points[points.length - 1];
  if (departure && departure[0]?.x === end.x && departure[0].y === end.y) {
    for (let i = 1; i < departure.length; i++) addStep(departure[i - 1], departure[i], 48);
  } else {
    for (let i = points.length - 1; i > 0; i--) addStep(points[i], points[i - 1], 37);
    for (let i = route.length - 1; i > 0; i--) addStep(route[i], route[i - 1], 55);
  }
  return { points, stopIndices, steps, duration, arrival };
}

/** Choose one connected walk through the server's road tiles. Never cross a habitat. */
export function getVisitorRoute(
  tiles: Tile[],
  entrance: ParkOperationsResponse['entrance'],
  edges?: PathEdges,
): Tile[] {
  if (!tiles.length || !entrance) return [];
  const key = (tile: Tile) => `${tile.x},${tile.y}`;
  const allowed = new Map(tiles.map((tile) => [key(tile), tile]));
  const connections = new Map<string, Tile[]>();
  for (const { from, to } of edges ?? []) {
    if (!allowed.has(key(from)) || !allowed.has(key(to))) continue;
    connections.set(key(from), [...(connections.get(key(from)) ?? []), to]);
    connections.set(key(to), [...(connections.get(key(to)) ?? []), from]);
  }
  const center = {
    x: entrance.x + (entrance.width - 1) / 2,
    y: entrance.y + (entrance.height - 1) / 2,
  };
  const start = [...tiles].sort(
    (a, b) =>
      Math.abs(a.x - center.x) +
      Math.abs(a.y - center.y) -
      Math.abs(b.x - center.x) -
      Math.abs(b.y - center.y),
  )[0];
  const queue = [start];
  const previous = new Map<string, Tile | null>([[key(start), null]]);
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    const neighbors = edges
      ? (connections.get(key(tile)) ?? [])
      : [
          allowed.get(`${tile.x + 1},${tile.y}`),
          allowed.get(`${tile.x - 1},${tile.y}`),
          allowed.get(`${tile.x},${tile.y + 1}`),
          allowed.get(`${tile.x},${tile.y - 1}`),
        ];
    for (const next of neighbors) {
      if (!next || previous.has(key(next))) continue;
      previous.set(key(next), tile);
      queue.push(next);
    }
  }
  const route: Tile[] = [];
  let tile: Tile | null = queue[queue.length - 1];
  while (tile) {
    route.unshift(tile);
    tile = previous.get(key(tile)) ?? null;
  }
  return route;
}

/** Map decoration mirrors server state; drawn visitors never award currency. */
export class ParkScenery {
  readonly exterior: ParkExterior;
  readonly ground = new PIXI.Graphics();
  readonly backFence = new PIXI.Graphics();
  readonly frontFence = new PIXI.Graphics();
  readonly visitors = new PIXI.Container();
  readonly shuttleTraffic = new PIXI.Container({ eventMode: 'none' });
  readonly harborTraffic = new PIXI.Container({ eventMode: 'none' });
  readonly crowdMarkers = new PIXI.Container({ eventMode: 'none' });
  clayLayout?: { width: number; height: number; state: ParkOperationsResponse };

  showClay(active: boolean) {
    for (const layer of [
      this.exterior,
      this.ground,
      this.backFence,
      this.frontFence,
      this.visitors,
      this.harborTraffic,
    ]) {
      layer.renderable = !active;
    }
  }

  private route: Tile[] = [];
  private groups = new Map<string | null, VisitorGroup>();
  private seconds = 0;
  private firstVisit?: ParkHarbor['firstVisit'];
  private joinedAt = new WeakMap<PIXI.Graphics, number>();
  private nextWalkIn = 0;
  private worldKey = '';
  private exteriorKey = '';
  private boundaryKey = '';
  private perimeterCornerCuts: readonly BoundaryCornerCut[] = [];
  private earlyParcel: ParkParcelBounds | null = null;
  private islandParcelIds: readonly string[] = [];
  private islandLayout: ParkIslandLayout = 'legacy';
  entranceFrame: ParkEntranceFrame | null = null;
  private entrancePreview: ParkEntranceFrame | null = null;
  harborTrail: Tile[] = [];
  clayTrail: Tile[] = [];
  private hasHarbor = false;
  private reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly shuttles: ParkShuttles;
  readonly harbor: ParkHarbor;
  private readonly iceCreamVisitors = new PIXI.Container({ eventMode: 'none' });

  get shuttlePath() {
    return this.shuttles.path;
  }

  constructor(textures: Readonly<Record<string, PIXI.Texture>> = {}) {
    this.exterior = new ParkExterior(textures);
    this.shuttles = new ParkShuttles(textures, this.shuttleTraffic, this.reducedMotion);
    this.harbor = new ParkHarbor(textures, this.harborTraffic, this.reducedMotion);
    this.exterior.addChild(this.harbor.dock);
  }

  setShuttleFocus(exhibitId: string | null): void {
    this.shuttles.focus(exhibitId);
  }

  previewEntrance(width: number, height: number, frame: ParkEntranceFrame | null): void {
    const previous = this.entrancePreview;
    if (
      previous?.side === frame?.side &&
      previous?.from === frame?.from &&
      previous?.to === frame?.to &&
      previous?.offset === frame?.offset &&
      previous?.lanes === frame?.lanes
    ) {
      return;
    }
    this.entrancePreview = frame;
    this.drawGatePreviews(width, height);
  }

  private drawGatePreviews(width: number, height: number): void {
    const preview = this.entrancePreview;
    const visibleFrame = preview ?? this.entranceFrame;
    const trail =
      preview && this.hasHarbor
        ? getHarborGateTrail(
            width,
            height,
            preview,
            this.earlyParcel,
            this.islandLayout,
            this.islandParcelIds,
          )
        : this.harborTrail;
    this.exterior.drawApproach(width, height, visibleFrame, trail);
    drawParkBoundary(
      this.backFence,
      this.frontFence,
      width,
      height,
      visibleFrame,
      this.perimeterCornerCuts,
      this.earlyParcel,
      this.islandParcelIds,
    );
  }

  sync(
    width: number,
    height: number,
    state: ParkOperationsResponse,
    layout: ParkIslandLayout = state.islandLayout ?? 'legacy',
  ): void {
    const wasOpen = this.clayLayout?.state.isOpen;
    this.clayLayout = { width, height, state };
    this.shuttles.sync(state.shuttle);
    const land = state.earlyParcel;
    const earlyParcel =
      land && (land.x + land.width > width || land.y + land.height > height) ? land : null;
    this.hasHarbor = Boolean(state.harbor);
    const entrance = state.entrance;
    const parcelIds = state.islandParcelIds ?? [];
    const frame = getParkEntranceFrame(width, height, entrance, earlyParcel, parcelIds);
    const exteriorKey = JSON.stringify([
      width,
      height,
      frame,
      earlyParcel,
      this.hasHarbor,
      layout,
      parcelIds,
    ]);
    const perimeterCornerCuts = state.fenceLayout?.perimeter ?? [];
    const boundaryKey = JSON.stringify([exteriorKey, perimeterCornerCuts]);
    const exhibits = state.admission?.exhibits ?? [];
    const viewingPaths = exhibits.flatMap(
      ({ viewingPath, viewingRoutes }) =>
        viewingRoutes?.map((route) => route.viewingPath) ?? (viewingPath ? [viewingPath] : []),
    );
    const worldKey = JSON.stringify([
      width,
      height,
      state.pathTiles,
      state.pathEdges,
      frame,
      entrance?.x,
      entrance?.y,
      earlyParcel,
      viewingPaths,
    ]);
    if (exteriorKey !== this.exteriorKey) {
      this.exteriorKey = exteriorKey;
      this.entranceFrame = frame;
      this.harborTrail = this.hasHarbor
        ? getHarborGateTrail(width, height, frame, earlyParcel, layout, parcelIds)
        : [];
      // Old saves keep their island projection. Only the clay pier uses the new shore.
      this.clayTrail =
        this.hasHarbor && layout === 'legacy'
          ? getHarborGateTrail(width, height, frame, earlyParcel, 'crescent-v2', parcelIds)
          : this.harborTrail;
      this.exterior.draw(width, height, frame, earlyParcel, this.harborTrail, layout, parcelIds);
    }
    if (boundaryKey !== this.boundaryKey) {
      this.boundaryKey = boundaryKey;
      this.perimeterCornerCuts = perimeterCornerCuts;
      this.earlyParcel = earlyParcel;
      this.islandParcelIds = parcelIds;
      this.islandLayout = layout;
      this.drawGatePreviews(width, height);
    }
    if (worldKey !== this.worldKey) {
      this.worldKey = worldKey;
      this.route = getVisitorRoute(state.pathTiles, state.entrance, state.pathEdges);
      this.drawRoad(width, height, state.pathTiles, frame, entrance, state.pathEdges);
      this.drawViewingPavers(viewingPaths);
    }
    const visibleGroups = new Set<string | null>();
    const live = state.harbor?.traffic !== undefined;
    let hasExhibitRoutes = false;
    for (const exhibit of exhibits) {
      const { id, visitorPath, visitors, crowdingPercent } = exhibit;
      if (!visitorPath || visitors === undefined) continue;
      hasExhibitRoutes = true;
      if (!visitorPath.length || visitors <= 0) continue;
      const count = Math.min(12, Math.ceil(visitors / 3));
      const waiting = Math.round((count * crowdingPercent) / 100);
      // The manifest already contains every guest. Keep only the crowding
      // signal for a live exhibit, not another set of representative walkers.
      if (live && !waiting) continue;
      this.syncGroup(id, visitorPath, live ? 0 : count, waiting, exhibit);
      visibleGroups.add(id);
    }

    if (!live && !state.roadsAuthored && !hasExhibitRoutes && this.route.length > 1) {
      const visitorsOnMap = state.occupancy
        ? Math.ceil(state.occupancy.current / 4)
        : state.isOpen && state.visitorsPerMinute > 0
          ? Math.max(3, Math.ceil(state.visitorsPerMinute / 4))
          : 0;
      if (visitorsOnMap > 0) {
        this.syncGroup(null, this.route, Math.min(10, visitorsOnMap), 0);
        visibleGroups.add(null);
      }
    }

    for (const [id, group] of this.groups) {
      if (visibleGroups.has(id)) continue;
      for (const graphic of group.walkers) graphic.destroy();
      group.marker?.destroy();
      this.groups.delete(id);
    }
    this.syncIceCreamVisitors(live ? undefined : state.iceCream);
    const harborCanUnload =
      state.isOpen &&
      state.visitorsPerMinute > 0 &&
      entrance?.connected !== false &&
      !state.goldVault?.admissionPaused;
    // The timestamp from the server survives a refresh. Older snapshots can
    // still identify an observed empty opening without replaying occupied parks.
    const opening =
      state.harbor &&
      state.harbor.openingElapsedSeconds === undefined &&
      state.occupancy?.current === 0 &&
      (wasOpen === false || (wasOpen === undefined && state.totalVisitors === 0));
    this.harbor.sync(
      opening ? { ...state.harbor!, openingElapsedSeconds: 0 } : state.harbor,
      harborCanUnload,
      !harborCanUnload && (state.occupancy?.current ?? 0) > 0,
      this.getHarborVisitRoutes(exhibits, !state.roadsAuthored, live ? state : undefined),
      state.visitorsPerMinute,
      layout,
    );
    this.update(0);
  }

  private syncIceCreamVisitors(stall: ParkOperationsResponse['iceCream']): void {
    const stop = stall?.connected ? stall.stop : null;
    const count = stop && stall ? Math.min(3, stall.currentGuests) : 0;
    while (this.iceCreamVisitors.children.length > count) {
      this.iceCreamVisitors.removeChildAt(this.iceCreamVisitors.children.length - 1).destroy();
    }
    while (this.iceCreamVisitors.children.length < count) {
      this.iceCreamVisitors.addChild(
        createParkVisitor(this.iceCreamVisitors.children.length + 1, 'ice-cream-customer'),
      );
    }
    if (!count || !stop || !stall) {
      this.iceCreamVisitors.removeFromParent();
      return;
    }
    if (!this.iceCreamVisitors.parent) this.visitors.addChild(this.iceCreamVisitors);
    const point = gridToScreen(stop.x, stop.y);
    const prev = stall.path[stall.path.length - 2];
    const approach = prev ? gridToScreen(prev.x, prev.y) : point;
    const lateral = Math.sign(approach.x - point.x) || 1;
    this.iceCreamVisitors.position.set(point.x, point.y);
    this.iceCreamVisitors.children.forEach((guest, index) => {
      guest.position.set(lateral * (index - 1) * 7, Math.sign(approach.y - point.y) * index * 3);
    });
  }

  private getHarborVisitRoutes(
    exhibits: readonly Exhibit[],
    allowLegacyRoute: boolean,
    live?: ParkOperationsResponse,
  ): HarborGuestRoute[] {
    if (!this.harborTrail.length) return [];
    const departureTrail = projectHarborTrail(this.harborTrail);
    const arrivalTrail = [...departureTrail].reverse();
    const routes: HarborGuestRoute[] = [];
    const frame = this.entranceFrame;
    const gate = frame && {
      index: arrivalTrail.length - 1,
      lanes: frame.lanes,
      spanAxis: {
        x: (frame.end.x - frame.start.x) / (frame.to - frame.from),
        y: (frame.end.y - frame.start.y) / (frame.to - frame.from),
      },
    };
    const connect = (
      arrival: readonly Tile[],
      departure: readonly Tile[],
      destination?: HarborGuestRoute['destination'],
    ) => {
      routes.push({
        arrival: [...arrivalTrail, ...projectPath(arrival)],
        departure: [...projectPath(departure), ...departureTrail],
        ...(gate ? { gate } : {}),
        ...(live && destination ? { destination } : {}),
      });
    };
    for (const exhibit of exhibits) {
      const destination = { id: exhibit.id, visitors: exhibit.visitors ?? 0 };
      const viewing = exhibit.viewingRoutes?.[0];
      if (viewing?.arrivalPath.length && viewing.departurePath.length) {
        connect(
          [...viewing.arrivalPath, ...viewing.viewingPath],
          viewing.departurePath,
          destination,
        );
      } else if (exhibit.visitorPath?.length) {
        connect(exhibit.visitorPath, [...exhibit.visitorPath].reverse(), destination);
      }
    }
    if (!routes.length && allowLegacyRoute && this.route.length > 1) {
      connect(this.route, [...this.route].reverse());
    }
    const shop = live?.iceCream;
    if (shop?.connected && shop.currentGuests && shop.path.length) {
      connect(shop.path, [...shop.path].reverse(), {
        id: shop.buildingId,
        visitors: shop.currentGuests,
        shop: true,
      });
    }
    // A disconnected viewing road must not erase a queue already at the gate.
    if (live && !routes.length && gate) connect([], []);
    return routes;
  }

  private syncGroup(
    id: string | null,
    path: Tile[],
    count: number,
    waiting: number,
    exhibit?: Exhibit,
  ): void {
    const route = projectPath(path);
    const group = this.groups.get(id) ?? { route, walkers: [], waiting, viewing: [] };
    group.route = route;
    const viewingTiles = exhibit?.viewingTiles && new Set(exhibit.viewingTiles.map(roadTileKey));
    group.viewing = [];
    if (viewingTiles && exhibit?.viewingRoutes?.length) {
      for (const route of exhibit.viewingRoutes) {
        const { arrivalPath, viewingPath, departurePath } = route;
        const walk = buildViewingWalk(projectPath(arrivalPath), viewingPath, {
          viewingTiles,
          departure: projectPath(departurePath),
        });
        if (walk) group.viewing.push(walk);
      }
    } else if (exhibit?.viewingPath) {
      const walk = buildViewingWalk(route, exhibit.viewingPath, {
        cornerIndex: exhibit.viewingCornerIndex,
      });
      if (walk) group.viewing.push(walk);
    }
    group.waiting = waiting;
    this.groups.set(id, group);

    while (group.walkers.length > count) group.walkers.pop()?.destroy();
    for (let i = group.walkers.length; i < count; i++) {
      const graphic = createParkVisitor(i);
      this.visitors.addChild(graphic);
      group.walkers.push(graphic);
    }

    if (waiting === 0) {
      group.marker?.destroy();
      group.marker = undefined;
      return;
    }
    if (!group.marker) {
      group.marker = new PIXI.Graphics()
        .poly([-11, -6, 11, -6, 11, 7, 2, 7, -2, 11, -2, 7, -11, 7])
        .fill({ color: 0xffc36a, alpha: 0.96 })
        .stroke({ color: 0x673a24, width: 1.5, join: 'round' })
        .roundRect(-1.2, -3.8, 2.4, 5.5, 1)
        .fill(0x673a24)
        .circle(0, 4.2, 1.2)
        .fill(0x673a24);
      this.crowdMarkers.addChild(group.marker);
    }
    const destination = route[route.length - 1];
    group.marker.position.set(destination.x + 10, destination.y - 23);
  }

  update(deltaMs: number): void {
    this.shuttles.update(deltaMs);
    this.harbor.update(deltaMs);
    if (this.harbor.hasManifest) {
      this.visitors.visible = false;
      this.crowdMarkers.visible = true;
      for (const [id, group] of this.groups) {
        if (group.marker) group.marker.visible = !!id && this.harbor.isViewing(id);
      }
      return;
    }
    const opening = this.harbor.firstVisit;
    if (opening !== this.firstVisit) {
      this.firstVisit = opening;
      if (opening) {
        this.joinedAt = new WeakMap();
        this.nextWalkIn = 0;
      }
    }
    const arrived = !opening || opening.elapsed >= opening.arrivesAt;
    this.visitors.visible = this.crowdMarkers.visible = arrived;
    this.iceCreamVisitors.visible = arrived;
    if (this.groups.size === 0 || (this.reducedMotion && deltaMs > 0)) return;
    if (!this.reducedMotion) this.seconds += deltaMs / 1000;
    // The first ferry's passengers already walk the full visit. Only render
    // the remaining representatives, staggered from the gate, in both views.
    let reserved = opening?.representatives ?? 0;
    for (const [id, { route, walkers, waiting, viewing, marker }] of this.groups) {
      if (marker) marker.visible = true;
      const distance = route.length - 1;
      const stationaryViewers = id === null ? 0 : Math.ceil((walkers.length - waiting) / 2);
      const standing = distance === 0 ? walkers.length : waiting + stationaryViewers;
      for (let i = 0; i < walkers.length; i++) {
        const graphic = walkers[i];
        let joined = this.joinedAt.get(graphic);
        if (opening && joined === undefined) {
          if (!arrived || reserved > 0 || this.seconds < this.nextWalkIn) {
            if (reserved > 0) reserved--;
            graphic.visible = false;
            continue;
          }
          joined = this.seconds;
          this.joinedAt.set(graphic, joined);
          this.nextWalkIn = joined + 0.9;
        }
        graphic.visible = true;
        let walkingTime: number | undefined;
        if (joined !== undefined && this.entranceFrame) {
          const from = this.entranceFrame.center;
          const to = i >= waiting ? (viewing[0]?.steps[0]?.from ?? route[0]) : route[0];
          const threshold = Math.hypot(to.x - from.x, to.y - from.y) / 55;
          const age = this.seconds - joined;
          if (age < threshold) {
            graphic.position.set(
              from.x + (to.x - from.x) * (age / threshold),
              from.y + (to.y - from.y) * (age / threshold),
            );
            continue;
          }
          walkingTime = age - threshold;
        }
        if (i < waiting) {
          // A short line forms on the approach rather than on the habitat itself.
          const position = Math.min(
            walkingTime ?? Infinity,
            Math.max(0, distance - Math.floor(i / 2) * 0.36),
          );
          this.positionVisitor(graphic, route, position, i % 2 ? -5 : 5, 0);
        } else if (viewing.length) {
          this.positionViewingVisitor(
            graphic,
            viewing,
            i - waiting,
            walkers.length - waiting,
            walkingTime,
          );
        } else if (i < standing) {
          const viewer = i - waiting;
          this.positionVisitor(
            graphic,
            route,
            Math.min(distance, walkingTime ?? Infinity),
            ((viewer % 4) - 1.5) * 8,
            Math.floor(viewer / 4) * 5 - 5,
          );
        } else {
          const phase = (i - standing) / (walkers.length - standing);
          const progress =
            (walkingTime ?? this.seconds / 2 + phase * distance * 2) % (distance * 2);
          const position = progress <= distance ? progress : distance * 2 - progress;
          this.positionVisitor(graphic, route, position, id !== null && i % 2 ? 4 : 0, 0);
        }
      }
    }
  }

  private positionViewingVisitor(
    graphic: PIXI.Graphics,
    walks: readonly ViewingWalk[],
    index: number,
    count: number,
    walkingTime?: number,
  ): void {
    const offset = index === 0 ? 0 : index % 2 === 0 ? -3 : 3;
    if (this.reducedMotion) {
      const visit = walks[index % walks.length];
      const point = visit.points[visit.stopIndices[index % visit.stopIndices.length]];
      graphic.position.set(point.x + offset, point.y);
      graphic.scale.y = 1;
      graphic.alpha = 1;
      return;
    }

    const duration = walks.reduce((sum, walk) => sum + walk.duration, 0);
    let time =
      (walkingTime ?? this.seconds + walks[0].arrival + (index * duration) / count) % duration;
    let visit = walks[0];
    for (const walk of walks) {
      visit = walk;
      if (time < walk.duration) break;
      time -= walk.duration;
    }
    for (const { from, to, seconds, watching } of visit.steps) {
      if (time >= seconds) {
        time -= seconds;
        continue;
      }
      const progress = time / seconds;
      graphic.position.set(
        from.x + (to.x - from.x) * progress + offset,
        from.y + (to.y - from.y) * progress,
      );
      graphic.scale.y = watching ? 1 : 1 + Math.sin(this.seconds * 16 + index) * 0.035;
      graphic.alpha = 1;
      return;
    }
  }

  private positionVisitor(
    graphic: PIXI.Graphics,
    route: Tile[],
    position: number,
    offsetX: number,
    offsetY: number,
  ): void {
    const index = Math.floor(position);
    const ratio = position - index;
    const a = route[index];
    const b = route[index + 1] ?? a;
    graphic.position.set(a.x + (b.x - a.x) * ratio + offsetX, a.y + (b.y - a.y) * ratio + offsetY);
    graphic.scale.y = 1;
    graphic.alpha = this.reducedMotion ? 1 : Math.min(1, 0.2 + position * 2);
  }

  private drawRoad(
    width: number,
    height: number,
    tiles: Tile[],
    frame: ParkEntranceFrame | null,
    entrance: ParkOperationsResponse['entrance'],
    edges?: PathEdges,
  ): void {
    this.ground.clear();
    if (frame && entrance) {
      const threshold = getEntranceThresholdOutline(width, height, frame, entrance, tiles);
      this.ground
        .poly(
          threshold.flatMap((tile) => {
            const { x, y } = gridToScreen(tile.x, tile.y);
            return [x, y];
          }),
        )
        .fill(0xcebc8d);
    }
    if (edges?.length) {
      for (const { from, to } of edges) {
        const a = gridToScreen(from.x, from.y);
        const b = gridToScreen(to.x, to.y);
        this.ground
          .moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ color: 0xe7d7ac, width: 18, cap: 'round' });
      }
      for (const { from, to } of edges) {
        const a = gridToScreen(from.x, from.y);
        const b = gridToScreen(to.x, to.y);
        this.ground
          .moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ color: 0xc9b686, width: 15, cap: 'round' });
      }
      const connected = new Set(
        edges.flatMap(({ from, to }) => [`${from.x},${from.y}`, `${to.x},${to.y}`]),
      );
      tiles = tiles.filter(({ x, y }) => !connected.has(`${x},${y}`));
    }
    for (const tile of tiles) {
      const { x, y } = gridToScreen(tile.x, tile.y);
      this.ground.poly([x, y - 16, x + 32, y, x, y + 16, x - 32, y]).fill(0xc9b686);
      this.ground
        .poly([x, y - 12, x + 24, y, x, y + 12, x - 24, y])
        .stroke({ color: 0xe7d7ac, width: 1, alpha: 0.6 });
    }
  }

  private drawViewingPavers(paths: readonly Tile[][]): void {
    const seen = new Set<string>();
    for (const path of paths) {
      for (let index = 1; index < path.length; index++) {
        const from = path[index - 1];
        const to = path[index];
        const key = [`${from.x},${from.y}`, `${to.x},${to.y}`].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const a = gridToScreen(from.x, from.y);
        const b = gridToScreen(to.x, to.y);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (!distance) continue;
        for (const portion of [0.25, 0.5, 0.75]) {
          const x = a.x + dx * portion;
          const y = a.y + dy * portion;
          const offsetX = (-dy * 6) / distance;
          const offsetY = (dx * 6) / distance;
          this.ground
            .moveTo(x - offsetX, y - offsetY)
            .lineTo(x + offsetX, y + offsetY)
            .stroke({ color: 0xab9467, width: 1, alpha: 0.62 });
        }
      }
    }
  }
}
