import { AVIARY_ID, aviaryShape } from '@dino-park/game-data';
import * as PIXI from 'pixi.js';
import {
  FIRST_HYBRID_HABITAT_ID,
  habitatFootprintOffsets,
  type BoundaryCornerCut,
  type BoundaryTile,
} from '@dino-park/shared';
import { gridToScreen } from './IsometricGrid';
import { rectangleFenceOutline } from './SafariBarrierVisual';

type Point = { x: number; y: number };
type HabitatMaterials = {
  ground: number;
  grassLight: number;
  grassShade: number;
  rail: number;
  railLight: number;
  railShade: number;
  foundation: number | null;
};

const grassland: HabitatMaterials = {
  ground: 0x9fb862,
  grassLight: 0xb1c674,
  grassShade: 0x8ba255,
  rail: 0xc68f52,
  railLight: 0xe4b679,
  railShade: 0x956b40,
  foundation: null,
};

const hybrid: HabitatMaterials = {
  ground: 0x90ac6b,
  grassLight: 0xa6ba75,
  grassShade: 0x7c9a60,
  rail: 0xb87847,
  railLight: 0xdca370,
  railShade: 0x885339,
  foundation: 0xbea485,
};

const secure: HabitatMaterials = {
  ground: 0x879c55,
  grassLight: 0x9caf62,
  grassShade: 0x768b49,
  rail: 0x647e75,
  railLight: 0xc6aa72,
  railShade: 0x35483e,
  foundation: 0xaaa58d,
};

const habitatGround: Partial<Record<string, number>> = {
  'habitat-forest': 0x729354,
  'habitat-desert': 0xcfaa67,
  'habitat-volcanic': 0x917e66,
  'habitat-glacier': 0xb5c9bb,
};

export const isHabitatWithScenery = (typeId: string) =>
  typeId === AVIARY_ID || typeId === 'habitat-grassland' || typeId === FIRST_HYBRID_HABITAT_ID;

function path(points: Point[]): number[] {
  return points.flatMap(({ x, y }) => [x, y]);
}

function drawRail(
  layer: PIXI.Graphics,
  start: Point,
  end: Point,
  materials: HabitatMaterials,
  height: number,
): void {
  if (materials.foundation !== null) {
    layer
      .moveTo(start.x, start.y)
      .lineTo(end.x, end.y)
      .stroke({ color: materials.railShade, width: 6, alpha: 0.75 })
      .moveTo(start.x, start.y - 1)
      .lineTo(end.x, end.y - 1)
      .stroke({ color: materials.foundation, width: 4 });
  } else {
    layer
      .moveTo(start.x + 1, start.y + 2)
      .lineTo(end.x + 1, end.y + 2)
      .stroke({ color: 0x435b2a, width: 4, alpha: 0.25 });
    if (height > 6) {
      layer
        .moveTo(start.x, start.y - 5)
        .lineTo(end.x, end.y - 5)
        .stroke({ color: materials.railShade, width: 3 });
    }
  }

  layer
    .moveTo(start.x, start.y - height + 2)
    .lineTo(end.x, end.y - height + 2)
    .stroke({ color: materials.railShade, width: 3.5 })
    .moveTo(start.x, start.y - height + 1)
    .lineTo(end.x, end.y - height + 1)
    .stroke({ color: materials.rail, width: 2.5 });
}

function drawPost(layer: PIXI.Graphics, point: Point, materials: HabitatMaterials, height: number) {
  const top = point.y - height - 2;
  layer.rect(point.x - 2, top, 5, height + 3).fill(materials.railShade);
  layer.rect(point.x - 2, top, 3, height + 2).fill(materials.rail);
  layer
    .poly([point.x - 2, top, point.x, top - 1, point.x + 3, top, point.x, top + 1])
    .fill(materials.railLight);
}

export function createHabitatScenery(
  typeId: string,
  width: number,
  height: number,
  cuts: readonly BoundaryCornerCut[] = [],
  level = 1,
  textures: Readonly<Record<string, PIXI.Texture>> = {},
  expansion: readonly BoundaryTile[] = [],
  mirrored = false,
  managed = false,
) {
  if (typeId === AVIARY_ID) return aviaryScenery(expansion, width, height);
  const secured = typeId === 'habitat-carnivore';
  const materials = secured ? secure : typeId === FIRST_HYBRID_HABITAT_ID ? hybrid : grassland;
  const ground = new PIXI.Graphics();
  const front = new PIXI.Graphics();
  front.eventMode = 'none';

  const left = -width / 2 + 0.06;
  const right = width / 2 - 0.06;
  const top = -height / 2 + 0.06;
  const bottom = height / 2 - 0.06;
  const far = gridToScreen(right, top);
  const east = gridToScreen(right, bottom);
  const near = gridToScreen(left, bottom);
  const west = gridToScreen(left, top);

  const outline =
    cuts.length || level >= 5
      ? rectangleFenceOutline({ x: 0, y: 0, width, height }, cuts).map(({ x, y }) =>
          gridToScreen(x - (width - 1) / 2, y - (height - 1) / 2),
        )
      : [];

  const expandedTiles = expansion.length ? habitatFootprintOffsets(width, height, expansion) : [];
  const tileCenter = ({ x, y }: BoundaryTile) =>
    gridToScreen(x - (width - 1) / 2, y - (height - 1) / 2);
  const clipped = new Map(
    cuts.map(({ tile, corner }) => [
      `${tile.x},${tile.y}`,
      ['nw', 'ne', 'se', 'sw'].indexOf(corner),
    ]),
  );
  const prop = (x: number, y: number) => {
    const point = gridToScreen(x, y);
    return { x: mirrored && expandedTiles.length ? -point.x : point.x, y: point.y };
  };
  if (expandedTiles.length) {
    const terrain = habitatGround[typeId] ?? materials.ground;
    const texture = textures['/assets/environment/park-meadow.webp'];
    for (const tile of expandedTiles) {
      const point = tileCenter(tile);
      const removed = clipped.get(`${tile.x},${tile.y}`);
      const polygon = path(
        [
          { x: point.x - 32, y: point.y },
          { x: point.x, y: point.y - 16 },
          { x: point.x + 32, y: point.y },
          { x: point.x, y: point.y + 16 },
        ].filter((_, index) => index !== removed),
      );
      ground.poly(polygon).fill(terrain);
      if (texture) ground.poly(polygon).fill({ texture, alpha: 0.55, textureSpace: 'local' });
    }
  } else if (outline.length) {
    const terrain = habitatGround[typeId] ?? materials.ground;
    const texture = textures['/assets/environment/park-meadow.webp'];
    ground.poly(path(outline)).fill(terrain);
    if (texture) {
      ground.poly(path(outline)).fill({ texture, alpha: 0.58, textureSpace: 'local' });
    }
    ground
      .poly(path(outline))
      .stroke({ color: materials.foundation ?? 0xc2a37b, width: 5, alignment: 1 })
      .poly(path(outline))
      .stroke({ color: 0x62563a, width: 1.5, alignment: 1, alpha: 0.7 });
  } else {
    ground.poly(path([far, east, near, west])).fill(materials.ground);
    ground
      .poly(path([gridToScreen(right - 0.7, top), east, gridToScreen(left + 0.9, bottom), west]))
      .fill(materials.grassLight);
    ground
      .poly(
        path([west, near, gridToScreen(left + 0.6, bottom), gridToScreen(left + 0.4, top + 0.7)]),
      )
      .fill(materials.grassShade);
    const texture = textures['/assets/environment/park-meadow.webp'];
    if (managed && texture) {
      ground
        .poly(path([far, east, near, west]))
        .fill({ texture, alpha: 0.55, textureSpace: 'local' });
    }
  }

  if (!managed) {
    const pool = prop(right - 0.8, bottom - 0.7);
    ground.ellipse(pool.x, pool.y, 21, 10).fill(0xb5a77a);
    ground.ellipse(pool.x, pool.y, 18, 8).fill(0x718f75);
    ground.ellipse(pool.x - 1, pool.y - 1, 16, 7).fill(0x82a9a0);
    ground.ellipse(pool.x - 5, pool.y - 3, 7, 1).fill({ color: 0xbacbb1, alpha: 0.7 });
    const planting = prop(right - 0.75, top + 0.42);
    ground.ellipse(planting.x, planting.y, 13, 6).fill(materials.grassShade);
    ground
      .ellipse(planting.x - 4, planting.y - 2, 5, 3.3)
      .fill(0x819e58)
      .ellipse(planting.x + 3, planting.y - 3, 6, 3.8)
      .fill(0x94a95c)
      .ellipse(planting.x + 8, planting.y - 1, 4, 2.7)
      .fill(0x719050);
    if (cuts.length || expandedTiles.length) {
      const brush = textures['/assets/environment/forest-understory.webp'];
      if (brush) {
        const cluster = new PIXI.Sprite(brush);
        const plan = prop(right - 1.15, top + 0.8);
        cluster.anchor.set(0.5, 0.65);
        cluster.width = 43;
        cluster.height = (43 * brush.height) / brush.width;
        cluster.position.set(plan.x, plan.y);
        ground.addChild(cluster);
      }
    }
    const feeder = prop(left + 0.85, top + 0.65);
    ground
      .poly([
        feeder.x,
        feeder.y - 5,
        feeder.x + 11,
        feeder.y,
        feeder.x,
        feeder.y + 5,
        feeder.x - 11,
        feeder.y,
      ])
      .fill(0xb79358)
      .stroke({ color: 0x807549, width: 1.5 });
    ground.ellipse(feeder.x, feeder.y, 6, 2.3).fill(0x78955b);
  }

  if (expandedTiles.length) {
    const filled = new Set(expandedTiles.map(({ x, y }) => `${x},${y}`));
    const toScreen = (x: number, y: number) => tileCenter({ x, y });
    for (const { x, y } of expandedTiles) {
      const corners = [
        toScreen(x - 0.5, y - 0.5),
        toScreen(x + 0.5, y - 0.5),
        toScreen(x + 0.5, y + 0.5),
        toScreen(x - 0.5, y + 0.5),
      ];
      const neighbors = [`${x},${y - 1}`, `${x + 1},${y}`, `${x},${y + 1}`, `${x - 1},${y}`];
      const removed = clipped.get(`${x},${y}`);
      const edges = neighbors.flatMap((neighbor, index) => {
        const next = (index + 1) % 4;
        return filled.has(neighbor) || index === removed || next === removed
          ? []
          : [[corners[index], corners[next]]];
      });
      if (removed !== undefined)
        edges.push([corners[(removed + 3) % 4], corners[(removed + 1) % 4]]);
      for (const [start, end] of edges) {
        const isFront = end.x < start.x || (end.x === start.x && end.y > start.y);
        const layer = isFront ? front : ground;
        const height = secured ? (level >= 5 ? 24 : 17) : (isFront ? 8 : 13) + (level >= 5 ? 3 : 0);
        drawRail(layer, start, end, materials, height);
        drawPost(layer, start, materials, height);
        drawPost(layer, end, materials, height);
        if (secured) {
          for (const rise of [5, 10, 15]) {
            layer
              .moveTo(start.x, start.y - rise)
              .lineTo(end.x, end.y - rise)
              .stroke({ color: materials.rail, width: 1.25, alpha: 0.8 });
          }
        }
      }
    }
    return { ground, front };
  }

  if (outline.length) {
    for (const [index, start] of outline.entries()) {
      const end = outline[(index + 1) % outline.length];
      const isFront = end.x < start.x;
      const layer = isFront ? front : ground;
      const height = secured
        ? level >= 5
          ? 24
          : level >= 2
            ? 21
            : 17
        : (isFront ? 8 : 13) + (level >= 5 ? 3 : 0);
      drawRail(layer, start, end, materials, height);
      const span = Math.max(Math.abs(end.x - start.x) / 34, Math.abs(end.y - start.y) / 15);
      const posts = Math.max(1, Math.round(span));
      for (let post = 0; post <= posts; post++) {
        const x = start.x + ((end.x - start.x) * post) / posts;
        const y = start.y + ((end.y - start.y) * post) / posts;
        if (post > 0 && post < posts) drawPost(layer, { x, y }, materials, height);
        else {
          const cap = y - height - 2;
          layer.ellipse(x + 1, y + 1, 5.3, 3.2).fill({ color: 0x354428, alpha: 0.28 });
          layer
            .poly([x - 4, cap, x, cap + 2, x, y + 2, x - 4, y])
            .fill(secured ? 0x536e62 : 0xbd985f);
          layer
            .poly([x, cap + 2, x + 4, cap, x + 4, y, x, y + 2])
            .fill(secured ? 0x3b514a : 0x85613e);
          layer.poly([x - 4, cap, x, cap - 2, x + 4, cap, x, cap + 2]).fill(materials.railLight);
        }
      }
      if (secured) {
        for (const rise of [5, 10, 15]) {
          layer
            .moveTo(start.x, start.y - rise)
            .lineTo(end.x, end.y - rise)
            .stroke({ color: materials.rail, width: 1.25, alpha: 0.8 });
        }
      }
    }
    return { ground, front };
  }

  drawRail(ground, west, far, materials, 13);
  drawRail(ground, far, east, materials, 13);
  drawPost(ground, far, materials, 13);
  for (let column = 1; column < width; column++) {
    drawPost(ground, gridToScreen(left + column, top), materials, 13);
    drawPost(front, gridToScreen(left + column, bottom), materials, 6);
  }
  for (let row = 1; row < height; row++) {
    drawPost(ground, gridToScreen(right, top + row), materials, 13);
    drawPost(front, gridToScreen(left, top + row), materials, 6);
  }
  drawRail(front, west, near, materials, 6);
  drawRail(front, east, near, materials, 6);
  for (const corner of [west, near, east]) drawPost(front, corner, materials, 6);

  return { ground, front };
}

// The rim follows the saved footprint, including asymmetric expansions. The front
// ribs stay translucent so residents remain visible and selectable through glass.
function aviaryScenery(extra: readonly BoundaryTile[], width: number, height: number) {
  const shape = aviaryShape(extra) ?? aviaryShape()!;
  const ground = new PIXI.Graphics();
  const front = new PIXI.Graphics();
  front.eventMode = 'none';
  const cx = shape.x + (shape.width - width) / 2,
    cy = shape.y + (shape.height - height) / 2;
  const point = (x: number, y: number) =>
    gridToScreen(cx + (x * shape.width) / 2, cy + (y * shape.height) / 2);
  const outline = path([point(-1, -1), point(1, -1), point(1, 1), point(-1, 1)]);
  ground.poly(outline).fill(0x91ab61).stroke({ color: 0x866346, width: 6, alignment: 1 });
  ground.poly(outline).stroke({ color: 0xffdf9f, width: 3, alignment: 1 });
  const center = point(0, 0),
    r = point(1, 0).x - center.x;
  const radius = r * 1.36,
    heightPx = radius * 0.76;
  ground
    .ellipse(center.x, center.y, radius, radius / 2)
    .fill(0x84aa77)
    .stroke({ color: 0x5a604a, width: 5 });
  ground.ellipse(center.x, center.y - 3, radius, radius / 2).stroke({ color: 0xf6d796, width: 4 });
  const count = 8 + 2 * shape.stage;
  for (let i = 0; i < count; i++) {
    const a = (2 * Math.PI * i) / count;
    const dx = radius * Math.cos(a),
      dy = radius * 0.5 * Math.sin(a);
    const target = dy > 0 ? front : ground;
    const trace = (angle: number, t: number) => ({
      x: center.x + radius * Math.cos(angle) * Math.cos(t),
      y: center.y - 3 + radius * 0.5 * Math.sin(angle) * Math.cos(t) - heightPx * Math.sin(t),
    });
    const rib = Array.from({ length: 13 }, (_, j) => trace(a, (j * Math.PI) / 24));
    const other = Array.from({ length: 13 }, (_, j) =>
      trace(a + (2 * Math.PI) / count, ((12 - j) * Math.PI) / 24),
    );
    target
      .poly(path([...rib, ...other]))
      .fill({ color: i % 2 ? 0xd6fff3 : 0x8edace, alpha: dy > 0 ? 0.075 : 0.26 });
    target
      .poly(path(rib), false)
      .stroke({ width: 3, color: 0x497478, alpha: dy > 0 ? 0.36 : 0.85 });
    target.poly(path(rib), false).stroke({ width: 1, color: 0xfff2ce, alpha: 0.68 });
    target.ellipse(center.x + dx, center.y + dy - 4, 4, 3).fill(0xc47f3e);
  }
  front.ellipse(center.x, center.y - heightPx - 3, 10, 5).fill(0x91613b);
  front.ellipse(center.x, center.y - heightPx - 6, 9, 5).fill(0xffcd6e);
  return { ground, front };
}
