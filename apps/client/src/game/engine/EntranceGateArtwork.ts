import { Container, Graphics, Mesh, MeshGeometry, type Texture } from 'pixi.js';
import { getParkEntranceLaneOffset } from '@dino-park/game-data';
import type { ParkEntranceSide } from '@dino-park/shared';
import { entranceGateThumbnail } from '../parkArtwork';
import { gridToScreen, ISO_CONFIG } from './IsometricGrid';
import { getGateFacadeSpan, type ParkEntranceFrame } from './ParkExterior';

type Point = [number, number];
type Project = (frontage: number, depth: number, height: number) => Point;

const wallTop = 2.24;
const roofTileUv = [0.68, 0.079, 0.79, 0.045, 0.873, 0.083, 0.756, 0.126];
const stoneTileUv = [0.033, 0.65, 0.091, 0.628, 0.091, 0.875, 0.033, 0.899];
const pavilionLayouts = new WeakMap<Container, string>();
const stone = {
  sun: 0xe6c296,
  side: 0xb38a60,
  far: 0xc4a478,
  crown: 0xf0d3a8,
  bronze: 0xa8733d,
  joint: 0x8c6749,
  glass: 0x456664,
};

export function projectEntranceArtwork(
  side: ParkEntranceSide,
  frontage: number,
  depth: number,
  height: number,
): Point {
  const alongX = side === 'top' || side === 'bottom';
  const inward = depth * (side === 'bottom' || side === 'right' ? -1 : 1);
  const ground = gridToScreen(alongX ? frontage : inward, alongX ? inward : frontage);
  return [
    ground.x - ISO_CONFIG.ORIGIN_X,
    ground.y - ISO_CONFIG.ORIGIN_Y - (height * ISO_CONFIG.TILE_WIDTH) / 2,
  ];
}

function face(graphic: Graphics, points: Point[], color: number, alpha = 1): void {
  graphic.poly(points.flat()).fill({ color, alpha });
}

function edge(
  graphic: Graphics,
  from: Point,
  to: Point,
  color: number,
  width: number,
  alpha = 1,
): void {
  graphic
    .moveTo(...from)
    .lineTo(...to)
    .stroke({ color, width, alpha, cap: 'round' });
}

function quad(
  p: Project,
  left: number,
  right: number,
  depth: number,
  bottom: number,
  top: number,
): Point[] {
  return [
    p(left, depth, bottom),
    p(right, depth, bottom),
    p(right, depth, top),
    p(left, depth, top),
  ];
}

/** Endpoints at floor level followed by the right-to-left crown of a single opening. */
function opening(p: Project, center: number, halfWidth: number, d: number, raised = 0): Point[] {
  const spring = 1.32;
  const rise = 0.54;
  const crown = Array.from({ length: 9 }, (_, step) => {
    const angle = (Math.PI * step) / 8;
    return p(center + Math.cos(angle) * halfWidth, d, spring + Math.sin(angle) * (rise + raised));
  });
  return [p(center + halfWidth, d, 0), ...crown, p(center - halfWidth, d, 0)];
}

function drawFacade(
  p: Project,
  left: number,
  right: number,
  depth: number,
  lanes: number,
  halfOpening: number,
  exterior: boolean,
  isOpen: boolean,
): Container {
  const facade = new Container();
  const wall = new Graphics();
  const openings = Array.from({ length: lanes }, (_, lane) => {
    const center = getParkEntranceLaneOffset(lanes, lane);
    return opening(p, center, halfOpening, depth);
  });
  const middle = (left + right) / 2;
  const surface = exterior ? stone.sun : stone.far;
  face(
    wall,
    [
      p(left, depth, wallTop),
      p(right, depth, wallTop),
      p(right, depth, 0),
      ...openings.slice().reverse().flat(),
      p(left, depth, 0),
    ],
    surface,
  );
  const corniceBase = wallTop - 0.175;
  face(wall, quad(p, left, right, depth, corniceBase, wallTop), stone.crown);
  edge(wall, p(left, depth, corniceBase), p(right, depth, corniceBase), stone.bronze, 2.4);
  facade.addChild(wall);

  for (const [lane, cutout] of openings.entries()) {
    const center = getParkEntranceLaneOffset(lanes, lane);
    const bay = new Graphics({
      label: exterior ? `entrance-bay-${lane + 1}` : 'entrance-inner-arch',
    });
    if (!isOpen) {
      face(bay, cutout, 0x764f36);
      edge(bay, p(center, depth, 0.06), p(center, depth, 1.69), 0x493727, 1.6);
      for (const height of [0.42, 1.06]) {
        edge(
          bay,
          p(center - halfOpening + 0.05, depth, height),
          p(center + halfOpening - 0.05, depth, height),
          0x523e35,
          1.7,
        );
      }
    }
    const ring = opening(p, center, halfOpening + 0.085, depth, 0.096);
    for (let index = 0; index < cutout.length - 1; index++) {
      face(
        bay,
        [ring[index], ring[index + 1], cutout[index + 1], cutout[index]],
        index < 5 ? stone.crown : 0xd2a776,
      );
      edge(bay, cutout[index], cutout[index + 1], stone.joint, 1.9);
    }
    if (exterior) {
      const windowWidth = lanes === 1 || lane === 0 ? 0.26 : 0.1;
      const windowRight = center - halfOpening - (lanes === 1 ? 0.055 : 0.095);
      const windowLeft = windowRight - windowWidth;
      face(bay, quad(p, windowLeft - 0.025, windowRight + 0.025, depth, 0.67, 1.17), stone.bronze);
      face(bay, quad(p, windowLeft, windowRight, depth, 0.72, 1.12), stone.glass);
      edge(
        bay,
        p(windowLeft - 0.025, depth, 0.69),
        p(windowRight + 0.025, depth, 0.69),
        stone.crown,
        2.4,
      );
    }
    facade.addChild(bay);
  }

  if (exterior) {
    const seal = new Graphics();
    const badgeHeight = wallTop - 0.15;
    face(
      seal,
      [
        p(middle, depth, badgeHeight + 0.095),
        p(middle + 0.16, depth, badgeHeight),
        p(middle, depth, badgeHeight - 0.1),
        p(middle - 0.16, depth, badgeHeight),
      ],
      stone.glass,
    );
    edge(
      seal,
      p(middle, depth, badgeHeight - 0.06),
      p(middle + 0.045, depth, badgeHeight + 0.058),
      0xeec180,
      1.6,
    );
    facade.addChild(seal);
  }
  return facade;
}

function drawEndWall(p: Project, frontage: number, depth: number, texture: Texture): Container {
  const endWall = new Container();
  const wall = new Graphics();
  endWall.addChild(
    texturedPanel(
      [
        p(frontage, 0, wallTop),
        p(frontage, depth, wallTop),
        p(frontage, depth, 0),
        p(frontage, 0, 0),
      ],
      texture,
      stoneTileUv,
      0xe3be97,
    ),
  );
  for (const height of [0.22, 0.62, 1.02, 1.42, 1.82]) {
    edge(wall, p(frontage, 0, height), p(frontage, depth, height), stone.joint, 0.8, 0.48);
  }
  face(
    wall,
    [p(frontage, 0, wallTop), p(frontage, depth / 2, wallTop + 0.57), p(frontage, depth, wallTop)],
    stone.side,
  );
  edge(wall, p(frontage, 0, 0.16), p(frontage, depth, 0.16), stone.crown, 2.6);
  endWall.addChild(wall);
  return endWall;
}

function texturedPanel(points: Point[], texture: Texture, uv: number[], tint: number): Mesh {
  const panel = new Mesh({
    geometry: new MeshGeometry({
      positions: new Float32Array(points.flat()),
      uvs: new Float32Array(uv),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    }),
    texture,
  });
  panel.tint = tint;
  return panel;
}

function drawPavilionPier(
  p: Project,
  center: number,
  near: number,
  exterior: boolean,
  eastSideVisible: boolean,
): Graphics {
  const tower = new Graphics();
  const l = center - 0.145;
  const r = center + 0.145;
  const far = near + (exterior ? 0.24 : -0.24);
  const visibleSide = eastSideVisible ? r : l;
  const crown = wallTop + 0.22;
  face(
    tower,
    [
      p(visibleSide, far, 0),
      p(visibleSide, near, 0),
      p(visibleSide, near, crown),
      p(visibleSide, far, crown),
    ],
    stone.side,
  );
  face(tower, quad(p, l, r, near, 0, crown), stone.crown);
  for (const top of [0.15, 0.4, wallTop - 0.17, crown]) {
    face(tower, quad(p, l - 0.025, r + 0.025, near, top - 0.088, top), stone.bronze);
  }
  const tip = p(center, (near + far) / 2, crown + 0.41);
  face(tower, [p(l, near, crown), p(r, near, crown), tip], 0x987050);
  face(tower, [p(visibleSide, near, crown), p(visibleSide, far, crown), tip], 0x795342);
  return tower;
}

function drawPavilion(p: Project, lanes: number, texture: Texture, isOpen: boolean): Container {
  const pavilion = new Container({ label: 'entrance-pavilion-shell' });
  const { left, right } = getGateFacadeSpan(lanes);
  const depth = 2.3 + (lanes - 1) * 0.1;
  const outsideFacing = p(0, 1, 0)[1] < p(0, 0, 0)[1];
  const eastSideVisible = p(1, 0, 0)[1] > p(0, 0, 0)[1];
  const nearWall = eastSideVisible ? right : left;
  const halfOpening = lanes === 1 ? 0.61 : 0.21;
  const front = drawFacade(p, left, right, 0, lanes, halfOpening, true, isOpen);
  const back = drawFacade(p, left, right, depth, lanes, halfOpening, false, isOpen);
  const floor = new Graphics();
  face(
    floor,
    [p(left, -0.09, 0), p(right, -0.09, 0), p(right, depth, 0), p(left, depth, 0)],
    0x533f2c,
    0.34,
  );
  pavilion.addChild(
    floor,
    outsideFacing ? back : front,
    drawEndWall(p, nearWall, depth, texture),
    outsideFacing ? front : back,
  );

  const eave = wallTop + 0.05;
  const ridge = wallTop + 0.57;
  const ridgeDepth = depth / 2;
  for (let lane = 0; lane < lanes; lane++) {
    const from = left + ((right - left) * lane) / lanes;
    const to = left + ((right - left) * (lane + 1)) / lanes;
    pavilion.addChild(
      texturedPanel(
        [
          p(from, depth, eave),
          p(to, depth, eave),
          p(to, ridgeDepth, ridge),
          p(from, ridgeDepth, ridge),
        ],
        texture,
        roofTileUv,
        0xb9a689,
      ),
      texturedPanel(
        [p(from, ridgeDepth, ridge), p(to, ridgeDepth, ridge), p(to, 0, eave), p(from, 0, eave)],
        texture,
        roofTileUv,
        0xe4d2b8,
      ),
    );
  }
  const fascia = new Graphics();
  const nearDepth = outsideFacing ? 0 : depth;
  edge(fascia, p(left, nearDepth, eave), p(right, nearDepth, eave), stone.bronze, 2.6);
  edge(fascia, p(left, ridgeDepth, ridge), p(right, ridgeDepth, ridge), 0xb18857, 2.6);
  pavilion.addChild(fascia);

  const towerOffset = lanes === 1 ? 0.13 : 0.21;
  pavilion.addChild(
    drawPavilionPier(p, left + towerOffset, nearDepth, outsideFacing, eastSideVisible),
    drawPavilionPier(p, right - towerOffset, nearDepth, outsideFacing, eastSideVisible),
  );
  return pavilion;
}

export function placeEntranceGateArtwork(
  pavilion: Container,
  frame: ParkEntranceFrame | null,
  lanes: number,
  textures: Readonly<Record<string, Texture>>,
  isOpen: boolean,
): number {
  const side = frame?.side ?? 'bottom';
  const layout = `${side}:${lanes}:${isOpen}`;
  if (pavilionLayouts.get(pavilion) !== layout) {
    for (const child of pavilion.removeChildren()) child.destroy({ children: true });
    const project: Project = (frontage, depth, height) =>
      projectEntranceArtwork(side, frontage, depth, height);
    pavilion.addChild(drawPavilion(project, lanes, textures[entranceGateThumbnail(true)], isOpen));
    pavilionLayouts.set(pavilion, layout);
  }
  return pavilion.getLocalBounds().minY - 7;
}
