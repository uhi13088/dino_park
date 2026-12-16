import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import {
  getBoundaryCornerCutShape,
  getParkOwnedPlots,
  type BoundaryTile as Point,
  type ParkOperationsResponse as State,
  type ParkEntranceSide as Side,
} from '@dino-park/shared';
import {
  getEntranceThresholdOutline,
  getParkEntranceFrame,
  type ParkEntranceFrame,
} from './ParkExterior';
import { screenToGridPoint } from './IsometricGrid';
import stockade from './clayFence.json';

const key = (p: Point) => p.x + ':' + p.y;
const TAU = Math.PI * 2;
const normals = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] } as const;

export function clayBoundaryKey(
  width: number,
  height: number,
  state: State,
  includePerimeter = true,
) {
  const e = state.entrance;
  return JSON.stringify([
    width,
    height,
    includePerimeter,
    Boolean(state.harbor),
    state.earlyParcel,
    state.islandParcelIds,
    e && [e.x, e.y, e.width, e.height, e.onBoundary, e.side, e.level],
    state.fenceLayout?.perimeter,
    state.pathTiles,
    state.pathEdges,
  ]);
}

export function createClayBoundary(
  width: number,
  height: number,
  state: State,
  includePerimeter = true,
) {
  const group = new Group();
  group.name = 'Park boundaries and visitor paths';
  // Same fixed map origin as Wildwood. Expansion never moves existing tiles.
  group.rotation.y = Math.PI / 4;
  group.position.x = -19 * Math.SQRT1_2;
  const frame = getParkEntranceFrame(
    width,
    height,
    state.entrance,
    state.earlyParcel,
    state.islandParcelIds,
  );
  if (includePerimeter) addPerimeter(group, width, height, state, frame);
  addPaths(group, width, height, state, frame);
  return group;
}

type Piece = keyof typeof stockade;
// From the original post, span and planting NPZs. See facilities/fence/src/runtime.mjs.
function fenceGeometry(piece: Piece) {
  const { count, data } = stockade[piece];
  const {
    buffer,
    byteOffset: off,
    byteLength,
  } = gunzipSync(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
  const geometry = new BufferGeometry();
  const v = new Int16Array(buffer, off, count * 3);
  const n = new Int8Array(buffer, off + count * 6, count * 3);
  const c = new Uint8Array(buffer, off + count * 9, count * 3);
  const rgb = new Float32Array(count * 3);
  const color = new Color();
  for (let i = 0; i < c.length; i += 3) {
    color.setRGB(c[i] / 255, c[i + 1] / 255, c[i + 2] / 255, SRGBColorSpace).toArray(rgb, i);
  }
  geometry.setAttribute(
    'position',
    new BufferAttribute(
      Float32Array.from(v, (x) => x / 1000),
      3,
    ),
  );
  geometry.setAttribute('normal', new BufferAttribute(n, 3, true));
  geometry.setAttribute('color', new BufferAttribute(rgb, 3));
  geometry.setIndex(
    new BufferAttribute(
      new Uint16Array(buffer, off + count * 12, (byteLength - count * 12) / 2),
      1,
    ),
  );
  return geometry;
}

function pose(x: number, y: number, angle: number, length = 1, elevation = 0) {
  const a = Math.cos(angle),
    b = Math.sin(angle);
  return new Matrix4().set(
    a * length,
    0,
    -b,
    x,
    0,
    1,
    0,
    elevation,
    b * length,
    0,
    a,
    y,
    0,
    0,
    0,
    1,
  );
}

function addPerimeter(
  group: Group,
  width: number,
  height: number,
  state: State,
  frame: ParkEntranceFrame | null,
) {
  const plots = getParkOwnedPlots(width, height, state.earlyParcel, state.islandParcelIds);
  const owns = ({ x, y }: Point) =>
    plots.some((p) => x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height);
  const gate = frame && screenToGridPoint(frame.center.x, frame.center.y);
  const batches = new Map<Piece, Matrix4[]>();
  function put(piece: Piece, m: Matrix4) {
    if (!batches.has(piece)) batches.set(piece, []);
    batches.get(piece)!.push(m);
  }
  const posts = new Map<string, { pt: Point; dx: number; dy: number }>();
  function post(pt: Point, dx: number, dy: number) {
    const p = posts.get(key(pt));
    if (p) {
      p.dx += dx;
      p.dy += dy;
    } else posts.set(key(pt), { pt, dx, dy });
  }
  function run(a: Point, b: Point, dx: number, dy: number) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.max(1, Math.round(length / 2));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    for (let i = 0; i <= count; i++) {
      const x = a.x + ((b.x - a.x) * i) / count,
        y = a.y + ((b.y - a.y) * i) / count;
      post({ x, y }, dx, dy);
      if (i === count) break;
      put('span', pose(x, y, angle, length / count / 2));
      if (i % 2 || count === 1) continue;
      const facing = -Math.atan2(dx, dy);
      const plant = (s: number) =>
        pose(x + dy * s + dx * 0.27, y - dx * s + dy * 0.27, facing, 1, -0.022);
      put('sprig', plant(0.32));
      if (i % 6 !== 2) put('daisies', plant(0.52));
    }
  }

  // Collect exposed edges before merging rails so shared parcel seams never get a fence.
  const cuts = new Set<string>();
  for (const cut of state.fenceLayout?.perimeter ?? []) {
    const { tile } = cut;
    const { sides, start, end } = getBoundaryCornerCutShape(cut);
    if (!owns(tile) || sides.some(owns)) continue;
    if (
      frame &&
      gate &&
      sides.some((n) => {
        const [dx, dy] = normals[frame.side];
        const index = dx ? tile.y : tile.x;
        return (
          n.x - tile.x === dx &&
          n.y - tile.y === dy &&
          index >= frame.from &&
          index < frame.to &&
          (dx ? tile.x + dx / 2 === gate.x : tile.y + dy / 2 === gate.y)
        );
      })
    )
      continue;
    for (const n of sides) cuts.add(key(tile) + '/' + key(n));
    run(start, end, 0, 0);
  }
  for (const side of Object.keys(normals) as Side[]) {
    const [dx, dy] = normals[side];
    const rows = new Map<number, Set<number>>();
    for (const plot of plots) {
      const axis = dx
        ? plot.x + (dx > 0 ? plot.width : 0) - 0.5
        : plot.y + (dy > 0 ? plot.height : 0) - 0.5;
      const start = dx ? plot.y : plot.x;
      const end = start + (dx ? plot.height : plot.width);
      if (!rows.has(axis)) rows.set(axis, new Set());
      for (let i = start; i < end; i++) {
        const tile = dx ? { x: axis - dx / 2, y: i } : { x: i, y: axis - dy / 2 };
        const n = { x: tile.x + dx, y: tile.y + dy };
        if (owns(n) || cuts.has(key(tile) + '/' + key(n))) continue;
        rows.get(axis)!.add(i);
      }
    }
    for (const [axis, indices] of rows) {
      const point = (i: number) => (dx ? { x: axis, y: i - 0.5 } : { x: i - 0.5, y: axis });
      const opening =
        gate && frame?.side === side && (dx ? gate.x : gate.y) === axis ? frame : null;
      const edge = (a: number, b: number) => {
        if (a < b) run(point(a), point(b), dx, dy);
      };
      const sorted = [...indices].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; ) {
        const a = sorted[i++];
        while (i < sorted.length && sorted[i] === sorted[i - 1] + 1) i++;
        const b = sorted[i - 1] + 1;
        if (!opening || opening.to <= a || opening.from >= b) {
          edge(a, b);
          continue;
        }
        // The ends in install.py are single-tile return panels facing the gate.
        for (const [start, sign] of [
          [opening.from - 1, 1],
          [opening.to + 1, -1],
        ]) {
          if (start < a || start > b) continue;
          const p = point(start);
          const angle = (dx ? Math.PI / 2 : 0) + (sign > 0 ? 0 : Math.PI);
          put('return', pose(p.x, p.y, angle));
          if (start === a || start === b) post(p, dx, dy);
        }
        edge(a, opening.from - 1);
        edge(opening.to + 1, b);
      }
    }
  }
  for (const { pt, dx, dy } of posts.values()) {
    const corner = dx !== 0 && dy !== 0;
    put(corner ? 'corner' : 'pier', pose(pt.x, pt.y, corner ? -Math.atan2(dx, dy) : 0));
  }
  const finish = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  for (const [part, matrices] of batches) {
    const mesh = new InstancedMesh(fenceGeometry(part), finish, matrices.length);
    mesh.name = 'Stockade ' + part;
    mesh.castShadow = mesh.receiveShadow = true;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
  }
}

// Use the same connections as guest routing. Only legacy saves without an
// explicit graph infer edges from orthogonal neighbors.
function addPaths(
  group: Group,
  width: number,
  height: number,
  state: State,
  frame: ParkEntranceFrame | null,
) {
  type Node = Point & { links: Set<Node> };
  const nodes = new Map<string, Node>();
  function node(p: Point) {
    if (!nodes.has(key(p))) nodes.set(key(p), { ...p, links: new Set() });
    return nodes.get(key(p))!;
  }
  function connect(a: Node, b: Node) {
    if (a === b) return;
    a.links.add(b);
    b.links.add(a);
  }
  for (const p of state.pathTiles) node(p);
  if (state.pathEdges) {
    for (const { from, to } of state.pathEdges) {
      const a = nodes.get(key(from)),
        b = nodes.get(key(to));
      if (a && b) connect(a, b);
    }
  } else {
    for (const a of nodes.values()) {
      for (const k of [a.x + 1 + ':' + a.y, a.x + ':' + (a.y + 1)]) {
        const b = nodes.get(k);
        if (b) connect(a, b);
      }
    }
  }
  let arch: Node | undefined;
  if (frame && state.entrance) {
    const [, p, q] = getEntranceThresholdOutline(
      width,
      height,
      frame,
      state.entrance,
      state.pathTiles,
    );
    const gate = screenToGridPoint(frame.center.x, frame.center.y);
    const [dx, dy] = normals[frame.side];
    // The authored boardwalk ends at +.515 beyond the fence. The opening of
    // Gate 001 is not centred (facilities/boardwalk/src/trail.py, road()).
    const offset = frame.lanes === 1 ? 1.39 * 0.352 : 0;
    const portal = (depth: number) =>
      node({ x: gate.x + dy * offset + dx * depth, y: gate.y - dx * offset + dy * depth });
    arch = portal(state.harbor ? 0.53 : 0);
    const inside = portal(-1.05);
    connect(arch, inside);
    connect(inside, node({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }));
  }
  if (!nodes.size) return;
  const sand: number[] = [],
    kerbs: Matrix4[] = [];
  const r = 0.42,
    surface = 0.036;
  const point = (a: Point, t: number, d: number) => ({
    x: a.x + d * Math.cos(t),
    y: a.y + d * Math.sin(t),
  });
  const tri = (a: Point, b: Point, c: Point) =>
    sand.push(a.x, surface, a.y, c.x, surface, c.y, b.x, surface, b.y);
  function stones(a: Point, b: Point, steps = 0) {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < 0.04) return;
    const count = steps || Math.max(1, Math.round(d / 0.4));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      kerbs.push(
        pose(
          a.x + (b.x - a.x) * f,
          a.y + (b.y - a.y) * f,
          angle,
          (d / count - 0.004) / 0.4,
          surface + 0.002,
        ),
      );
    }
  }
  function arc(a: Node, t: number, angle: number) {
    const n = Math.max(1, Math.ceil(angle / (Math.PI / 6)));
    for (let i = 0; i < n; i++) {
      const b = point(a, t + (angle * i) / n, r),
        c = point(a, t + (angle * (i + 1)) / n, r);
      tri(a, b, c);
      stones(b, c, 1);
    }
  }
  for (const a of nodes.values()) {
    if (!a.links.size) {
      arc(a, 0, TAU);
      continue;
    }
    const rays = [...a.links]
      .map((b) => ({ b, t: Math.atan2(b.y - a.y, b.x - a.x) }))
      .sort((l, r) => l.t - r.t);
    rays.forEach(({ b, t }, i) => {
      const turn = i + 1 < rays.length ? rays[i + 1].t - t : rays[0].t + TAU - t;
      if (turn > Math.PI + 0.001 && a !== arch) arc(a, t + Math.PI / 2, turn - Math.PI);
      if (key(a) > key(b)) return;
      const leftRadius = a === arch ? 0.866 : r;
      const rightRadius = b === arch ? 0.866 : r;
      const u = point(a, t - Math.PI / 2, leftRadius),
        v = point(a, t + Math.PI / 2, leftRadius);
      const w = point(b, t - Math.PI / 2, rightRadius),
        z = point(b, t + Math.PI / 2, rightRadius);
      tri(u, w, v);
      tri(v, w, z);
      // Trim each side independently at inside bends, T junctions and crossings.
      function trim(origin: Node, target: Node, side: number) {
        const axis = Math.atan2(target.y - origin.y, target.x - origin.x);
        let gap = Math.PI;
        for (const p of origin.links) {
          if (p === target) continue;
          gap = Math.min(
            gap,
            (TAU + side * (Math.atan2(p.y - origin.y, p.x - origin.x) - axis)) % TAU,
          );
        }
        return r / Math.tan(gap / 2);
      }
      for (const sign of [-1, 1]) {
        const left = trim(a, b, sign),
          right = trim(b, a, -sign);
        if (left + right < Math.hypot(a.x - b.x, a.y - b.y)) {
          stones(point(sign > 0 ? v : u, t, left), point(sign > 0 ? z : w, t, -right));
        }
      }
    });
  }
  const ground = new BufferGeometry();
  ground.setAttribute('position', new Float32BufferAttribute(sand, 3));
  ground.computeVertexNormals();
  const path = new Mesh(ground, new MeshStandardMaterial({ color: 0xf9d391, roughness: 1 }));
  path.name = 'Visitor path';
  path.receiveShadow = true;
  group.add(path);
  if (kerbs.length) {
    const stones = new InstancedMesh(
      new RoundedBoxGeometry(0.4, 0.118, 0.142, 1, 0.025),
      new MeshStandardMaterial({ roughness: 0.92 }),
      kerbs.length,
    );
    stones.name = 'Sandstone borders';
    const palette = [0xeba852, 0xf1b157, 0xf2b55f, 0xefae53, 0xf6b866, 0xeba74f].map(
      (c) => new Color(c),
    );
    kerbs.forEach((m, i) => {
      stones.setMatrixAt(i, m);
      stones.setColorAt(i, palette[i % palette.length]);
    });
    stones.receiveShadow = true;
    group.add(stones);
  }
}
