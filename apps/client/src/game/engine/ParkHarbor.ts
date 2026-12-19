import * as PIXI from 'pixi.js';
import { getParkEntranceLaneOffset } from '@dino-park/game-data';
import {
  getIslandHarborPoints,
  PARK_HARBOR,
  type ParkGateTraffic,
  type ParkGateVisit,
  type ParkIslandLayout,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import { projectIslandArt } from './IslandWorld';
import { interpolateHarborPoint } from './ParkHarborRoute';
import { tileWidth, tileDepth } from './ClaySpace';

type Point = { x: number; y: number };
type Harbor = NonNullable<ParkOperationsResponse['harbor']>;
type EntranceLanes = { index: number; lanes: number; spanAxis: Point };
export type HarborGuestRoute = {
  arrival: Point[];
  departure: Point[];
  gate?: EntranceLanes;
  destination?: { id: string; visitors: number; shop?: boolean };
};
type TimedLeg = { from: Point; to: Point; endSeconds: number };
type TimedPath = { legs: TimedLeg[]; seconds: number; start: Point };
type EntranceQueue = { stopAt: number; waitSeconds: number; gateAt: number; offset: Point };
type Passage = {
  progress: number;
  dx: number;
  dy: number;
  stage: 'landed' | 'gate' | 'inside' | 'exhibit' | 'returning';
  side?: number;
  seat?: number;
  scale?: number;
};
type FirstVisit = { elapsed: number; arrivesAt: number; representatives: number };
type Voyage = {
  elapsed: number;
  inbound: TimedPath | null;
  outbound: TimedPath;
  passengers: number;
  queues: EntranceQueue[];
  exitToShipSeconds: number;
  viewingSeconds: number;
  sailsAt: number;
};
type Ferry = {
  hull: PIXI.Container;
  wake: PIXI.Graphics;
  ramp: PIXI.Graphics;
  sprite: PIXI.Sprite | null;
  guests: PIXI.Graphics[];
  // Shared visual state. Progress runs from the boarding plank (0) to the
  // gate (1) so curved 3D paths can use the same schedule as the map.
  passage: Passage[];
  sailing: number;
  size: Harbor['shipSize'];
  passengerLimit: number;
  voyage: Voyage | null;
  cooldown: number;
  hasSailed: boolean;
  berth: ReturnType<typeof getBerths>[number];
};

const FERRY_SMALL = '/assets/environment/crescent-ferry.webp';
const FERRY_LARGE = '/assets/environment/crescent-ferry-large.webp';
export const harborTexturePaths = [FERRY_SMALL, FERRY_LARGE];

function getBerths(layout: ParkIslandLayout) {
  return [
    {
      landing: getIslandHarborPoints(layout).head,
      mooring: projectIslandArt({ x: 399, y: 597 }, layout),
      channel: projectIslandArt({ x: 369, y: 617 }, layout),
      offshore: projectIslandArt({ x: 326, y: 641 }, layout),
    },
    {
      landing: projectIslandArt({ x: 386, y: 604 }, layout),
      mooring: projectIslandArt({ x: 381, y: 608 }, layout),
      channel: projectIslandArt({ x: 344, y: 628 }, layout),
      offshore: projectIslandArt({ x: 305, y: 647 }, layout),
    },
  ];
}

const SAIL_SECONDS = 7;
const LANDING_DELAY = PARK_HARBOR.landingMs / 1000 - SAIL_SECONDS;
const GUEST_SPACING_SECONDS = 0.7;
const VIEWING_SECONDS = 8;
const ARRIVAL_SPEED = 99;
const QUEUE_FRONT_DISTANCE = 35;
const QUEUE_ROW_DISTANCE = 21;
const QUEUE_OPEN_SECONDS = 0.95;
const QUEUE_ROW_SECONDS = 0.33;
const QUEUE_BLEND_SECONDS = 0.24;
const SHIRTS = [0xf5c667, 0xd77c63, 0x557eb0, 0x725b99, 0xf2f0d9];

function boardingPoint(berth: Ferry['berth']): Point {
  return interpolateHarborPoint(berth.landing, berth.mooring, 0.7);
}

export function createParkVisitor(index: number, label = 'park-visitor'): PIXI.Graphics {
  return new PIXI.Graphics({ eventMode: 'none', label })
    .ellipse(0, 1, 4, 2)
    .fill({ color: 0x25452c, alpha: 0.22 })
    .moveTo(-1.8, -2)
    .lineTo(-2.4, 1)
    .moveTo(1.8, -2)
    .lineTo(2.4, 1)
    .stroke({ color: 0x344d51, width: 2 })
    .roundRect(-3.5, -8, 7, 7, 2)
    .fill(SHIRTS[index % SHIRTS.length])
    .stroke({ color: 0x344331, width: 0.7, alpha: 0.75 })
    .circle(0, -11, 3.5)
    .fill(0xe3b38b)
    .ellipse(0, -13, 4.5, 1.8)
    .fill(index % 2 ? 0x6b553f : 0xf1dd9d);
}

function timeWalk(points: Point[], speed: number): TimedPath {
  const legs: TimedLeg[] = [];
  let seconds = 0;
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1];
    const to = points[index];
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    if (distance === 0) continue;
    seconds += distance / speed;
    legs.push({ from, to, endSeconds: seconds });
  }
  return { legs, seconds, start: points[0] };
}

function sampleWalk(path: TimedPath, seconds: number): Point {
  if (seconds <= 0) return path.start;
  let startSeconds = 0;
  for (const leg of path.legs) {
    if (seconds <= leg.endSeconds) {
      return interpolateHarborPoint(
        leg.from,
        leg.to,
        (seconds - startSeconds) / (leg.endSeconds - startSeconds),
      );
    }
    startSeconds = leg.endSeconds;
  }
  return path.legs.at(-1)?.to ?? path.start;
}

function entranceQueues(
  gate: EntranceLanes,
  gateAt: number,
  passengers: number,
  ticketInterval?: number,
): EntranceQueue[] {
  const frontAt = Math.max(0, gateAt - QUEUE_FRONT_DISTANCE / ARRIVAL_SPEED);
  const firstRelease = frontAt + (passengers - 1) * GUEST_SPACING_SECONDS + QUEUE_OPEN_SECONDS;
  const lanes = Math.min(passengers, gate.lanes);
  return Array.from({ length: passengers }, (_, index) => {
    const row = Math.floor(index / lanes);
    const stopAt = Math.max(0, frontAt - (row * QUEUE_ROW_DISTANCE) / ARRIVAL_SPEED);
    const releaseAt = firstRelease + row * QUEUE_ROW_SECONDS;
    const lane =
      lanes === 1
        ? Math.floor(gate.lanes / 2)
        : Math.round(((index % lanes) * (gate.lanes - 1)) / (lanes - 1));
    const offset = getParkEntranceLaneOffset(gate.lanes, lane);
    return {
      stopAt,
      waitSeconds:
        ticketInterval === undefined
          ? releaseAt - index * GUEST_SPACING_SECONDS - stopAt
          : (index + 1) * ticketInterval - index * GUEST_SPACING_SECONDS,
      gateAt,
      offset: { x: gate.spanAxis.x * offset, y: gate.spanAxis.y * offset },
    };
  });
}

function drawWharf(graphic: PIXI.Graphics, start: Point, end: Point, width: number) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const halfWidth = width / 2;
  const across = {
    x: (-(end.y - start.y) / length) * halfWidth,
    y: ((end.x - start.x) / length) * halfWidth,
  };
  const along = (point: Point, offset: number, drop = 0) => ({
    x: point.x + across.x * offset,
    y: point.y + across.y * offset + drop,
  });
  const corners = [along(start, -1), along(end, -1), along(end, 1), along(start, 1)];
  const outline = (drop: number) => corners.flatMap(({ x, y }) => [x, y + drop]);

  graphic.poly(outline(19)).fill({ color: 0x204750, alpha: 0.22 });
  for (let d = 0.12; d <= 0.98; d += Math.min(0.3, 115 / length)) {
    const position = interpolateHarborPoint(start, end, d);
    for (const side of [-0.9, 0.9]) {
      const post = along(position, side);
      graphic.roundRect(post.x - 5, post.y - 3, 10, 32, 2).fill(0x654632);
      graphic.rect(post.x - 4, post.y + 4, 3, 19).fill(0xa2764a);
    }
  }
  graphic.poly(outline(9)).fill(0x644331);
  graphic.poly(outline(3)).fill(0x945e3c);
  graphic.poly(outline(0)).fill(0xc5905f).stroke({ width: 2, color: 0x835a3d });
  const boards = Math.ceil(length / 16);
  for (let i = 1; i < boards; i++) {
    const plank = interpolateHarborPoint(start, end, i / boards);
    const left = along(plank, -0.94);
    const right = along(plank, 0.94);
    graphic
      .moveTo(left.x, left.y)
      .lineTo(right.x, right.y)
      .stroke({
        width: i % 4 === 0 ? 2.5 : 1.5,
        color: i % 3 === 0 ? 0xe6b47c : 0xa06b45,
        alpha: 0.8,
      });
  }
  for (const side of [-1, 1]) {
    const p = along(start, side);
    const q = along(end, side);
    graphic.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ width: 3, color: 0xe5b586 });
  }
}

function drawHarbor(dock: PIXI.Graphics, shipCount: number, layout: ParkIslandLayout) {
  dock.clear();
  if (!shipCount) return;
  const { landfall, head } = getIslandHarborPoints(layout);
  const berths = getBerths(layout);
  drawWharf(dock, landfall, head, 76);
  if (shipCount > 1) drawWharf(dock, head, berths[1].landing, 70);

  for (const { landing } of berths.slice(0, shipCount)) {
    dock
      .roundRect(landing.x - 19, landing.y - 10, 38, 21, 3)
      .fill(0xa4734c)
      .stroke({ width: 2, color: 0xe2a872 })
      .moveTo(landing.x - 17, landing.y - 3)
      .lineTo(landing.x + 17, landing.y - 3)
      .stroke({ width: 1.4, color: 0x795237 });
    for (const x of [landing.x - 21, landing.x + 21]) {
      dock.roundRect(x - 4, landing.y - 15, 8, 19, 2).fill(0x63452d);
      dock.ellipse(x, landing.y - 14, 4, 2).fill(0xf2cc9d);
    }
  }
}

/** Representative guests follow the server's open/closing state without changing settlement. */
export class ParkHarbor {
  readonly dock = new PIXI.Graphics({ eventMode: 'none', label: 'crescent-bay-pier' });
  private ferries: Ferry[] = [];
  private routes: readonly HarborGuestRoute[] = [];
  private shipKey = '';
  private routeKey = '';
  private acceptsArrivals = false;
  private hasDepartures = false;
  private roundTripSeconds: number = PARK_HARBOR.roundTripSeconds;
  private admissionsPerMinute = Infinity;
  private layout: ParkIslandLayout = 'legacy';
  private opening?: FirstVisit;
  private manifest?: GateManifest;

  get hasManifest() {
    return !!this.manifest;
  }

  isViewing(id: string) {
    return this.manifest?.viewing.has(id) ?? false;
  }

  get firstVisit(): Readonly<FirstVisit> | undefined {
    return this.opening;
  }

  get crossings(): readonly Readonly<Ferry>[] {
    return this.ferries;
  }

  constructor(
    private readonly textures: Readonly<Record<string, PIXI.Texture>>,
    private readonly traffic: PIXI.Container,
    private readonly reducedMotion: boolean,
  ) {}

  sync(
    harbor: Harbor | undefined,
    acceptsArrivals: boolean,
    hasDepartures: boolean,
    routes: readonly HarborGuestRoute[],
    admissionsPerMinute = Infinity,
    layout: ParkIslandLayout = 'legacy',
  ): void {
    this.roundTripSeconds = harbor?.roundTripSeconds ?? PARK_HARBOR.roundTripSeconds;
    this.admissionsPerMinute = admissionsPerMinute;
    this.layout = layout;
    const live = harbor?.traffic;
    const shipKey = harbor ? `${layout}:${harbor.shipSize}:${harbor.shipCount}:${!!live}` : '';
    const fleetChanged = this.shipKey !== shipKey;
    if (fleetChanged) {
      this.shipKey = shipKey;
      for (const ferry of this.ferries) {
        ferry.hull.destroy({ children: true });
        for (const guest of ferry.guests) guest.destroy();
      }
      drawHarbor(this.dock, harbor?.shipCount ?? 0, layout);
      this.ferries = harbor
        ? getBerths(layout)
            .slice(0, harbor.shipCount)
            .map((berth, index) => this.createFerry(berth, index, harbor.shipSize, !!live))
        : [];
      this.manifest = live
        ? new GateManifest(this.traffic, this.ferries, this.reducedMotion)
        : undefined;
    }
    if (this.manifest && live) {
      this.opening = undefined;
      this.manifest.sync(live, routes, layout);
      this.update(0);
      return;
    }

    const routeKey = JSON.stringify(routes);
    const routeChanged = routeKey !== this.routeKey;
    if (routeChanged) {
      this.routeKey = routeKey;
      this.routes = routes;
      for (const ferry of this.ferries) ferry.voyage = null;
    }
    if (!acceptsArrivals && this.acceptsArrivals) {
      for (const [index, ferry] of this.ferries.entries()) {
        if (!ferry.voyage && hasDepartures)
          ferry.cooldown = Math.min(ferry.cooldown, 10 + index * 15);
        const route = this.routes[index % this.routes.length];
        if (!ferry.voyage?.inbound || ferry.voyage.elapsed >= SAIL_SECONDS || !route) continue;
        if (hasDepartures) {
          ferry.voyage = {
            ...this.startVoyage(ferry, route, false),
            elapsed: ferry.voyage.elapsed,
          };
        } else {
          ferry.voyage = null;
        }
      }
    }
    this.acceptsArrivals = acceptsArrivals;
    this.hasDepartures = hasDepartures;
    // Rebuild from the opening epoch on a fresh load, not from each heartbeat.
    // A delayed response must never send an already walking guest back to sea.
    const elapsed = harbor?.openingElapsedSeconds;
    if (!acceptsArrivals || !routes[0]?.gate || this.reducedMotion || !this.ferries.length) {
      if (this.opening && !hasDepartures && this.ferries[0]) this.ferries[0].voyage = null;
      this.opening = undefined;
    } else if (elapsed !== undefined || this.opening) {
      const target = Math.max(this.opening?.elapsed ?? 0, elapsed ?? 0);
      if (!this.opening || fleetChanged || routeChanged) {
        this.opening = { elapsed: 0, arrivesAt: Infinity, representatives: 0 };
        for (const [index, ferry] of this.ferries.entries()) {
          ferry.voyage = null;
          ferry.cooldown = (index * this.roundTripSeconds) / 2;
        }
        this.update(0);
      }
      this.update((target - this.opening.elapsed) * 1000);
      return;
    }
    this.update(0);
  }

  update(deltaMs: number): void {
    if (this.manifest) {
      this.manifest.update(deltaMs);
      for (const [index, ferry] of this.ferries.entries()) {
        this.placeHull(ferry, this.manifest.sailing(index, this.roundTripSeconds));
      }
      return;
    }
    const delta = this.reducedMotion ? 0 : deltaMs / 1000;
    if (this.opening) {
      this.opening.elapsed += delta;
      if (this.opening.elapsed >= this.roundTripSeconds) this.opening = undefined;
    }
    for (const [index, ferry] of this.ferries.entries()) {
      const route = this.routes[index % this.routes.length];
      if (
        !ferry.voyage &&
        route &&
        !this.reducedMotion &&
        (this.acceptsArrivals || this.hasDepartures)
      ) {
        ferry.cooldown = Math.max(0, ferry.cooldown - delta);
        if (ferry.cooldown === 0) {
          ferry.voyage = this.startVoyage(ferry, route, this.acceptsArrivals);
        }
      }
      if (ferry.voyage) {
        ferry.voyage.elapsed += delta;
        if (ferry.voyage.elapsed >= ferry.voyage.sailsAt + SAIL_SECONDS) {
          ferry.cooldown = Math.max(0, this.roundTripSeconds - ferry.voyage.elapsed);
          ferry.voyage = null;
        }
      }
      this.placeFerry(ferry);
      if (this.opening && index === 0) {
        this.opening.representatives = ferry.voyage
          ? ferry.guests.filter(
              (guest, i) => guest.visible && ferry.passage[i].stage !== 'returning',
            ).length
          : 0;
      }
    }
  }

  private createFerry(
    berth: Ferry['berth'],
    index: number,
    size: Harbor['shipSize'],
    live: boolean,
  ): Ferry {
    const hull = new PIXI.Container({
      eventMode: 'none',
      label: `crescent-bay-ferry-${index + 1}`,
    });
    const wake = new PIXI.Graphics();
    const ramp = new PIXI.Graphics();
    const board = boardingPoint(berth);
    drawWharf(
      ramp,
      { x: berth.landing.x - berth.mooring.x, y: berth.landing.y - berth.mooring.y },
      { x: board.x - berth.mooring.x, y: board.y - berth.mooring.y },
      28,
    );
    const texture =
      this.textures[size === 'large' ? FERRY_LARGE : FERRY_SMALL] ?? this.textures[FERRY_SMALL];
    const sprite = texture ? new PIXI.Sprite(texture) : null;
    const width = size === 'large' ? 295 : 220;
    hull.addChild(wake, ramp);
    if (sprite) {
      sprite.anchor.set(0.5, 0.83);
      sprite.scale.set(width / sprite.texture.width);
      hull.addChild(sprite);
    } else {
      hull.addChild(
        new PIXI.Graphics()
          .poly([-98, 18, -90, -3, 95, -48, 81, -15, -70, 28])
          .fill(0xb55d40)
          .poly([-90, -3, -37, -18, -38, -40, 46, -65, 52, -40, 95, -48, 81, -28, -75, 8])
          .fill(0xf7dba6)
          .poly([-29, -37, 38, -58, 39, -48, -29, -26])
          .fill(0x3d6d70),
      );
    }
    this.traffic.addChild(hull);
    const passengerLimit = size === 'large' ? 5 : 3;
    const guests = Array.from({ length: live ? 0 : passengerLimit }, (_, guestIndex) => {
      const guest = createParkVisitor(guestIndex + index, 'ferry-passenger');
      guest.scale.set(1.55);
      this.traffic.addChild(guest);
      return guest;
    });
    return {
      hull,
      wake,
      ramp,
      sprite,
      guests,
      passage: [],
      sailing: 0,
      size,
      passengerLimit,
      voyage: null,
      cooldown: (index * this.roundTripSeconds) / 2,
      hasSailed: false,
      berth,
    };
  }

  private startVoyage(ferry: Ferry, route: HarborGuestRoute, acceptsArrivals: boolean): Voyage {
    ferry.hasSailed = true;
    const pier = [
      boardingPoint(ferry.berth),
      ferry.berth.landing,
      getIslandHarborPoints(this.layout).head,
    ];
    const inboundPoints = [...pier, ...route.arrival];
    const inbound = acceptsArrivals ? timeWalk(inboundPoints, ARRIVAL_SPEED) : null;
    const returnPier = [...pier].reverse();
    const outbound = timeWalk([...route.departure, ...returnPier], 92);
    const viewingSeconds = inbound ? VIEWING_SECONDS : 0;
    const passengerBudget = Math.max(
      this.opening && this.admissionsPerMinute > 0 ? 1 : 0,
      Math.floor((this.admissionsPerMinute * this.roundTripSeconds) / (60 * this.ferries.length)),
    );
    const passengers = inbound
      ? Math.min(passengerBudget, Math.max(ferry.passengerLimit, route.gate?.lanes ?? 1))
      : ferry.passengerLimit;
    while (ferry.guests.length < passengers) {
      const guest = createParkVisitor(ferry.guests.length, 'ferry-passenger');
      guest.scale.set(1.55);
      this.traffic.addChild(guest);
      ferry.guests.push(guest);
    }
    const gate = route.gate;
    let gateAt =
      gate && inbound
        ? timeWalk(inboundPoints.slice(0, pier.length + gate.index + 1), ARRIVAL_SPEED).seconds
        : 0;
    const opening =
      this.opening && ferry === this.ferries[0] && inbound && gateAt ? this.opening : undefined;
    if (opening && inbound) {
      // The two island projections have different pier distances. Fit only the
      // approach to the server clock, retaining normal walking speed inside.
      const walkSeconds = PARK_HARBOR.openingTravelSeconds - SAIL_SECONDS - LANDING_DELAY;
      const change = walkSeconds - gateAt;
      for (const leg of inbound.legs) {
        leg.endSeconds += change * Math.min(1, leg.endSeconds / gateAt);
      }
      inbound.seconds += change;
      gateAt = walkSeconds;
    }
    // These are representative passengers. Keep a visibly moving queue even
    // when a fractional admission rate spans multiple sailings.
    const ticketInterval = Math.max(
      GUEST_SPACING_SECONDS,
      Math.min(5, 60 / Math.max(1, this.admissionsPerMinute)),
    );
    const queues =
      gateAt && gate
        ? entranceQueues(gate, gateAt, passengers, opening ? ticketInterval : undefined)
        : [];
    if (opening && inbound) {
      opening.arrivesAt =
        SAIL_SECONDS + LANDING_DELAY + inbound.seconds + (queues[0]?.waitSeconds ?? 0);
    }
    const lastGuestDelay = Math.max(
      0,
      ...Array.from(
        { length: passengers },
        (_, index) => index * GUEST_SPACING_SECONDS + (queues[index]?.waitSeconds ?? 0),
      ),
    );
    const sailsAt =
      SAIL_SECONDS +
      (inbound?.seconds ?? 0) +
      viewingSeconds +
      outbound.seconds +
      lastGuestDelay +
      1;
    const exitToShipSeconds = gate
      ? timeWalk([...route.departure.slice(-gate.index - 1), ...returnPier], 92).seconds
      : 0;
    return {
      elapsed: 0,
      inbound,
      outbound,
      passengers,
      queues,
      viewingSeconds,
      sailsAt,
      exitToShipSeconds,
    };
  }

  private placeHull(ferry: Ferry, voyage: Pick<Voyage, 'elapsed' | 'sailsAt'> | null): void {
    const { berth, hull, wake, ramp, sprite } = ferry;
    hull.visible = !!voyage || !ferry.hasSailed;
    const returning = Boolean(voyage && voyage.elapsed >= voyage.sailsAt);
    const sailing = Boolean(voyage && (returning || voyage.elapsed < SAIL_SECONDS));
    ramp.visible = !sailing;
    ferry.sailing = 0;
    let point = berth.mooring;
    if (voyage && sailing) {
      const t = returning
        ? 1 - (voyage.elapsed - voyage.sailsAt) / SAIL_SECONDS
        : voyage.elapsed / SAIL_SECONDS;
      ferry.sailing = (returning ? 1 : -1) * (1 - t);
      point =
        t < 0.58
          ? interpolateHarborPoint(berth.offshore, berth.channel, t / 0.58)
          : interpolateHarborPoint(berth.channel, berth.mooring, (t - 0.58) / 0.42);
    }
    hull.position.set(point.x, point.y);
    hull.alpha = !voyage
      ? 1
      : returning
        ? Math.min(1, (voyage.sailsAt + SAIL_SECONDS - voyage.elapsed) / 1.25)
        : Math.min(1, voyage.elapsed / 1.25);
    if (sprite) sprite.scale.x = (returning ? -1 : 1) * Math.abs(sprite.scale.x);
    wake.clear().ellipse(0, 4, 107, 17).fill({ color: 0x17465d, alpha: 0.23 });
    if (sailing) {
      const side = returning ? 1 : -1;
      wake
        .moveTo(27 * side, 14)
        .lineTo(103 * side, 28)
        .lineTo(174 * side, 35)
        .moveTo(38 * side, 8)
        .lineTo(111 * side, 5)
        .lineTo(163 * side, 9)
        .stroke({ color: 0xc3f1e7, width: 3, alpha: 0.63, cap: 'round' });
    }
  }

  private placeFerry(ferry: Ferry): void {
    const { voyage, guests } = ferry;
    this.placeHull(ferry, voyage);
    for (const [index, guest] of guests.entries()) {
      const walkAt =
        (voyage?.elapsed ?? 0) - SAIL_SECONDS - LANDING_DELAY - index * GUEST_SPACING_SECONDS;
      const queue = voyage?.queues[index];
      const waitSeconds = queue?.waitSeconds ?? 0;
      const departureAt =
        (voyage?.inbound?.seconds ?? 0) + waitSeconds + (voyage?.viewingSeconds ?? 0);
      const visible = Boolean(
        voyage &&
        index < voyage.passengers &&
        walkAt >= 0 &&
        walkAt <= departureAt + voyage.outbound.seconds,
      );
      guest.visible = visible;
      if (!voyage || !visible) continue;
      const walkingIn = voyage.inbound && walkAt < voyage.inbound.seconds + waitSeconds;
      const waiting = queue && walkAt >= queue.stopAt && walkAt < queue.stopAt + waitSeconds;
      const inboundAt = queue
        ? walkAt - Math.min(waitSeconds, Math.max(0, walkAt - queue.stopAt))
        : walkAt;
      const point =
        walkingIn && voyage.inbound
          ? sampleWalk(voyage.inbound, inboundAt)
          : sampleWalk(voyage.outbound, walkAt - departureAt);
      const watching = Boolean(voyage.inbound && !walkingIn && walkAt < departureAt);
      const laneBlend =
        queue && walkingIn
          ? Math.max(
              0,
              Math.min(
                1,
                1 + (inboundAt - queue.stopAt) / QUEUE_BLEND_SECONDS,
                1 + (queue.gateAt - inboundAt) / QUEUE_BLEND_SECONDS,
              ),
            )
          : 0;
      const naturalOffset = (index % 2 ? -3 : 3) * (1 - laneBlend);
      guest.position.set(
        point.x + naturalOffset + (queue?.offset.x ?? 0) * laneBlend,
        point.y + (queue?.offset.y ?? 0) * laneBlend,
      );
      const passage: Passage = (ferry.passage[index] ??= {
        progress: -1,
        dx: 0,
        dy: 0,
        stage: 'landed',
      });
      const timeLeft = departureAt + voyage.outbound.seconds - walkAt;
      passage.progress =
        walkingIn && queue && inboundAt <= queue.gateAt
          ? inboundAt / queue.gateAt
          : voyage.exitToShipSeconds > 0 && timeLeft <= voyage.exitToShipSeconds
            ? timeLeft / voyage.exitToShipSeconds
            : -1;
      passage.dx = guest.x - point.x;
      passage.dy = guest.y - point.y;
      if (watching) passage.stage = 'exhibit';
      else if (walkingIn && queue && inboundAt < queue.gateAt) {
        passage.stage = waiting || walkAt >= queue.stopAt ? 'gate' : 'landed';
      } else if (!walkingIn && passage.progress >= 0) passage.stage = 'returning';
      else passage.stage = 'inside';
      guest.scale.y = 1.55 * (watching || waiting ? 1 : 1 + Math.sin(walkAt * 15) * 0.06);
    }
  }
}

// A manifest is authoritative for admission. A local clock may advance the
// ferry and the queue between snapshots, but it can never issue a ticket.
type Stop = {
  id: string;
  capacity: number;
  shop: boolean;
  arrival: TimedPath;
  departure: TimedPath;
  slots: Set<number>;
};
type Rider = {
  guest: PIXI.Graphics;
  passage: Passage;
  ship: number;
  landAt: number;
  rank: number;
  previousRank: number;
  movedAt: number;
  ticket?: ParkGateVisit;
  releaseAt: number;
  stop?: Stop;
  slot: number;
};

const APPROACH_MS = PARK_HARBOR.openingTravelSeconds * 1000 - PARK_HARBOR.landingMs;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function rankAt(rider: Rider, at: number) {
  const fraction = clamp(
    (at - rider.movedAt) / (270 * Math.max(1, Math.abs(rider.rank - rider.previousRank))),
  );
  return rider.previousRank + (rider.rank - rider.previousRank) * fraction;
}

// Keep a clear exit lane. The head of each queue meets its own window;
// the remainder winds left and right, following the actual approach.
function queueSlot(rank: number, lanes: number, spacing: number) {
  if (rank < lanes)
    return {
      depth: 0,
      side: (rank - (lanes - 1) / 2) * Math.min(0.55, 1.05 / Math.max(1, lanes - 1)),
    };
  const place = rank - lanes;
  const row = 1 + Math.floor(place / 6);
  return { depth: row * spacing, side: (row % 2 ? 1 : -1) * ((place % 6) - 2.5) * 0.218 };
}

/** Move laterally in the ground plane, not along a fixed screen axis. */
function onRoad(rider: Rider, path: TimedPath, fraction: number, side: number) {
  const point = sampleWalk(path, fraction * path.seconds);
  const direction = fraction >= 0.998 ? -1 : 1;
  const ahead = sampleWalk(path, (fraction + direction * 0.002) * path.seconds);
  const x = (ahead.x - point.x) / tileWidth;
  const y = (ahead.y - point.y) / tileDepth;
  const distance = Math.hypot(x, y) || 1;
  const width = (direction * side) / distance;
  rider.guest.position.set(point.x + y * width * tileWidth, point.y - x * width * tileDepth);
  rider.passage.side = side;
}

class GateManifest {
  readonly viewing = new Set<string>();
  private riders = new Map<string, Rider>();
  private approaches: TimedPath[] = [];
  private ships: number[] = [];
  private lanes = 1;
  private at = 0;
  private packetAt = -Infinity;
  private spacing = 0.34;

  constructor(
    private readonly layer: PIXI.Container,
    private readonly ferries: Ferry[],
    private readonly still: boolean,
  ) {}

  sync(snapshot: ParkGateTraffic, routes: readonly HarborGuestRoute[], layout: ParkIslandLayout) {
    if (snapshot.at < this.packetAt) return;
    const fresh = this.packetAt === -Infinity;
    this.at = Math.max(snapshot.at, this.at);
    this.packetAt = snapshot.at;
    const first = routes[0];
    if (first?.gate) {
      const outside = first.arrival.slice(0, first.gate.index + 1);
      this.lanes = first.gate.lanes;
      this.approaches = this.ferries.map(({ berth }) =>
        timeWalk(
          [boardingPoint(berth), berth.landing, getIslandHarborPoints(layout).head, ...outside],
          1,
        ),
      );
    }
    const stops = routes.flatMap(({ arrival, departure, destination, gate }) => {
      if (!gate || arrival.length <= gate.index + 1) return [];
      const id = destination?.id ?? 'road';
      return [
        {
          id,
          capacity: destination?.visitors ?? 0,
          shop: !!destination?.shop,
          arrival: timeWalk(arrival.slice(gate.index), 84),
          departure: timeWalk(departure.slice(0, departure.length - gate.index), 80),
          slots: new Set<number>(),
        },
      ];
    });
    for (const ferry of this.ferries) {
      ferry.guests.length = ferry.passage.length = 0;
    }
    const next = new Map<string, Rider>();
    const obtain = (departAt: number, seat: number, ship: number) => {
      const key = departAt + ':' + seat;
      const known = next.get(key);
      if (known) return known;
      const rider: Rider = this.riders.get(key) ?? {
        guest: this.layer.addChild(createParkVisitor(seat, 'ferry-passenger')),
        passage: { progress: 0, dx: 0, dy: 0, stage: 'landed', seat },
        ship: this.ferries[ship] ? ship : 0,
        rank: -1,
        previousRank: -1,
        movedAt: this.at,
        landAt: departAt + PARK_HARBOR.landingMs,
        releaseAt: 0,
        slot: -1,
      };
      next.set(key, rider);
      const ferry = this.ferries[rider.ship];
      ferry.guests.push(rider.guest);
      ferry.passage.push(rider.passage);
      return rider;
    };
    const voyages = [...snapshot.voyages].sort((a, b) => a.departAt - b.departAt);
    const paid = new Set(snapshot.visits.map((v) => v.departAt + ':' + v.seat));
    let rank = 0;
    for (const { ship, departAt, count, processed, intervalMs } of voyages) {
      this.ships[ship] = departAt;
      for (let seat = processed; seat < count; seat++) {
        if (paid.has(departAt + ':' + seat)) continue;
        const rider = obtain(departAt, seat, ship);
        rider.landAt = departAt + PARK_HARBOR.landingMs + seat * intervalMs;
        if (rider.rank !== rank) {
          rider.previousRank = rider.rank < 0 ? rank : rankAt(rider, this.at);
          rider.rank = rank;
          rider.movedAt = this.at;
        }
        rank++;
      }
    }
    this.spacing = Math.min(0.34, 65 / Math.max(1, rank));
    let released = 0;
    for (const ticket of [...snapshot.visits].sort((a, b) => a.enteredAt - b.enteredAt)) {
      const { departAt, seat } = ticket;
      const ship = voyages.find((v) => v.departAt === departAt)?.ship ?? 0;
      const rider = obtain(departAt, seat, ship);
      if (!rider.ticket) {
        // On a reconnect, resume at the server's actual point in the visit.
        // On a live confirmation, walk from the very same place in line.
        const entering = !fresh && !this.still && departAt !== 0 && ticket.leavesAt > this.at;
        if (entering) {
          const current = Math.max(0, rankAt(rider, this.at));
          rider.rank = rider.previousRank = current;
          rider.movedAt = this.at;
          rider.releaseAt = this.at + 420 + 240 * released++ + current * 90;
        } else rider.releaseAt = ticket.enteredAt;
      }
      rider.ticket = ticket;
      const old = rider.stop;
      const fixed = ticket.firstStop;
      let stop = stops.find((s) => s.id === (fixed === undefined ? old?.id : fixed?.exhibitId));
      if (fixed !== undefined && old?.id !== stop?.id) {
        rider.stop = undefined;
        rider.slot = -1;
      }
      if (!stop && !old && fixed === undefined) {
        // Attribute each person to a single destination. A shop customer
        // uses their existing ticket instead of adding a second character.
        stop = stops.find((s) => s.shop && s.slots.size < s.capacity);
        if (!stop) {
          for (const candidate of stops) {
            if (candidate.shop) continue;
            if (
              !stop ||
              candidate.capacity - candidate.slots.size > stop.capacity - stop.slots.size
            )
              stop = candidate;
          }
        }
      }
      if (stop) {
        if (rider.slot < 0 || stop.slots.has(rider.slot)) {
          rider.slot = 0;
          while (stop.slots.has(rider.slot)) rider.slot++;
        }
        stop.slots.add(rider.slot);
        rider.stop = stop;
      }
    }
    for (const [key, rider] of this.riders) if (!next.has(key)) rider.guest.destroy();
    this.riders = next;
  }

  sailing(index: number, roundTrip: number) {
    const start = this.ships[index];
    if (start === undefined) return null;
    this.ferries[index].hasSailed = true;
    const elapsed = (this.at - start) / 1000;
    return elapsed < 0 || elapsed >= roundTrip
      ? null
      : { elapsed, sailsAt: roundTrip - SAIL_SECONDS };
  }

  update(deltaMs: number) {
    if (!this.still) this.at += deltaMs;
    this.viewing.clear();
    for (const rider of this.riders.values()) {
      const { guest, passage, ticket, ship, stop } = rider;
      const pier = this.approaches[ship];
      const outside = !ticket || this.at < rider.releaseAt;
      const returning = ticket && this.at >= ticket.leavesAt;
      guest.visible = outside
        ? !!pier && this.at >= rider.landAt
        : returning
          ? !!pier && this.at < ticket.leavesAt + PARK_HARBOR.returnWalkMs
          : !!stop;
      if (!guest.visible) continue;
      if (outside) this.approach(rider, pier);
      else if (returning) {
        passage.stage = 'returning';
        passage.progress = 1 - (this.at - ticket.leavesAt) / PARK_HARBOR.returnWalkMs;
        onRoad(rider, pier, passage.progress, 0.65);
      } else if (stop && ticket) {
        this.visit(rider, stop, ticket);
      }
      passage.scale =
        passage.stage === 'gate'
          ? Math.min(0.78, this.spacing * 2.4)
          : passage.stage === 'exhibit'
            ? 0.74
            : 0.9;
      guest.scale.set(1.55 * passage.scale);
    }
  }

  private approach(rider: Rider, pier: TimedPath) {
    const progress = clamp((this.at - rider.landAt) / APPROACH_MS);
    const place = Math.max(0, rankAt(rider, this.at));
    const rank = Math.floor(place);
    const a = queueSlot(rank, this.lanes, this.spacing);
    const b = queueSlot(rank + 1, this.lanes, this.spacing);
    const depth = a.depth + (b.depth - a.depth) * (place - rank);
    const side = a.side + (b.side - a.side) * (place - rank);
    const release = rider.ticket
      ? clamp((this.at - rider.movedAt) / (rider.releaseAt - rider.movedAt))
      : 0;
    rider.passage.stage = progress < 1 ? 'landed' : 'gate';
    rider.passage.progress = progress * (1 - ((0.8 + depth) / 15) * (1 - release));
    const offset = ((rider.passage.seat! % 3) - 1) * 0.32;
    const blend = clamp((progress - 0.72) / 0.28);
    onRoad(rider, pier, rider.passage.progress, (offset + (side - offset) * blend) * (1 - release));
  }

  private visit(rider: Rider, stop: Stop, ticket: ParkGateVisit) {
    const { passage, slot, releaseAt } = rider;
    const duration = Math.max(1, ticket.leavesAt - releaseAt);
    const depart = Math.max(releaseAt, ticket.firstStop?.busAt ?? releaseAt);
    const inbound = ticket.firstStop
      ? Math.max(0, ticket.firstStop.arrivesAt - depart)
      : Math.min(duration * 0.35, stop.arrival.seconds * 1000);
    const outbound = Math.min(
      duration * 0.35,
      stop.departure.seconds * 1000,
      Math.max(0, ticket.leavesAt - depart - inbound - 3000),
    );
    const elapsed = Math.max(0, this.at - depart);
    const remaining = ticket.leavesAt - this.at;
    const col = slot % 3;
    const row = Math.floor(slot / 3);
    const offset = (col - 1) * 0.25;
    passage.progress = -1;
    if (remaining <= outbound) {
      passage.stage = 'inside';
      onRoad(rider, stop.departure, 1 - remaining / outbound, offset);
      return;
    }
    // Fill the viewing frontage from the destination back along the road.
    // Before leaving, walk to the start of the exit path without cutting corners.
    const stagger = Math.min(0.77, (row * 0.19) / Math.max(0.01, stop.arrival.seconds));
    const position = Math.min(
      inbound ? elapsed / inbound : 1,
      1 - stagger * clamp((remaining - outbound) / Math.max(1000, row * 190)),
    );
    passage.stage = elapsed < inbound ? 'inside' : 'exhibit';
    if (passage.stage === 'exhibit') this.viewing.add(stop.id);
    onRoad(rider, stop.arrival, position, offset * clamp(elapsed / 600));
  }
}
