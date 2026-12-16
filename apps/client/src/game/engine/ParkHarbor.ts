import * as PIXI from 'pixi.js';
import { getParkEntranceLaneOffset } from '@dino-park/game-data';
import {
  getIslandHarborPoints,
  PARK_HARBOR,
  type ParkIslandLayout,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import { projectIslandArt } from './IslandWorld';
import { interpolateHarborPoint } from './ParkHarborRoute';

type Point = { x: number; y: number };
type Harbor = NonNullable<ParkOperationsResponse['harbor']>;
type EntranceLanes = { index: number; lanes: number; spanAxis: Point };
export type HarborGuestRoute = { arrival: Point[]; departure: Point[]; gate?: EntranceLanes };
type TimedLeg = { from: Point; to: Point; endSeconds: number };
type TimedPath = { legs: TimedLeg[]; seconds: number; start: Point };
type EntranceQueue = { stopAt: number; waitSeconds: number; gateAt: number; offset: Point };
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
  passage: { progress: number; dx: number; dy: number }[];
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

function entranceQueues(gate: EntranceLanes, gateAt: number, passengers: number): EntranceQueue[] {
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
      waitSeconds: releaseAt - index * GUEST_SPACING_SECONDS - stopAt,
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
    const shipKey = harbor ? `${layout}:${harbor.shipSize}:${harbor.shipCount}` : '';
    if (this.shipKey !== shipKey) {
      this.shipKey = shipKey;
      for (const ferry of this.ferries) {
        ferry.hull.destroy({ children: true });
        for (const guest of ferry.guests) guest.destroy();
      }
      drawHarbor(this.dock, harbor?.shipCount ?? 0, layout);
      this.ferries = harbor
        ? getBerths(layout)
            .slice(0, harbor.shipCount)
            .map((berth, index) => this.createFerry(berth, index, harbor.shipSize))
        : [];
    }

    const routeKey = JSON.stringify(routes);
    if (routeKey !== this.routeKey) {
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
    this.update(0);
  }

  update(deltaMs: number): void {
    const delta = this.reducedMotion ? 0 : deltaMs / 1000;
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
    }
  }

  private createFerry(berth: Ferry['berth'], index: number, size: Harbor['shipSize']): Ferry {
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
    const guests = Array.from({ length: passengerLimit }, (_, guestIndex) => {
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
    const passengerBudget = Math.floor(
      (this.admissionsPerMinute * this.roundTripSeconds) / (60 * this.ferries.length),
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
    const gateAt =
      gate && inbound
        ? timeWalk(inboundPoints.slice(0, pier.length + gate.index + 1), ARRIVAL_SPEED).seconds
        : 0;
    const queues = gateAt && gate ? entranceQueues(gate, gateAt, passengers) : [];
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

  private placeFerry(ferry: Ferry): void {
    const { voyage, berth, hull, wake, ramp, sprite, guests } = ferry;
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

    for (const [index, guest] of guests.entries()) {
      const walkAt = (voyage?.elapsed ?? 0) - SAIL_SECONDS - 0.15 - index * GUEST_SPACING_SECONDS;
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
      const passage = (ferry.passage[index] ??= { progress: -1, dx: 0, dy: 0 });
      const timeLeft = departureAt + voyage.outbound.seconds - walkAt;
      passage.progress =
        walkingIn && queue && inboundAt <= queue.gateAt
          ? inboundAt / queue.gateAt
          : voyage.exitToShipSeconds > 0 && timeLeft <= voyage.exitToShipSeconds
            ? timeLeft / voyage.exitToShipSeconds
            : -1;
      passage.dx = guest.x - point.x;
      passage.dy = guest.y - point.y;
      guest.scale.y = 1.55 * (watching || waiting ? 1 : 1 + Math.sin(walkAt * 15) * 0.06);
    }
  }
}
