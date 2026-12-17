import {
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Sphere,
  SphereGeometry,
  Vector3,
} from 'three';
import type { ParkEntranceFrame } from './ParkExterior';
import type { ParkScenery } from './ParkScenery';
import { tileDepth, tileWidth, toClay } from './ClaySpace';
import { gridToScreen } from './IsometricGrid';
import type { WildwoodLayout } from './ClayTerrain';

type Point = { x: number; y: number };
type Deck = Pick<WildwoodLayout, 'tracks' | 'layout'>;

export function isStarterDeck(frame: ParkEntranceFrame | null) {
  const center = gridToScreen(2.5, 19.5);
  return frame?.side === 'bottom' && frame.center.x === center.x && frame.center.y === center.y;
}

// The ground is flat at the gate, but slopes towards the fixed Wildwood pier.
// Keep the same height profile as the authored boards (wildwood/src/trail.py).
export function getDeckRoute(
  meta: Deck,
  frame: ParkEntranceFrame | null,
  harborTrail: readonly Point[],
) {
  if (!frame || !harborTrail.length) return [];
  const [[px, pz], [bx, bz]] = meta.layout.pier;
  const length = Math.hypot(px - bx, pz - bz);
  const point = (x: number, z: number) => {
    const inland = ((x - px) * (px - bx) + (z - pz) * (pz - bz)) / length;
    const y =
      0.04 -
      0.249 * MathUtils.smoothstep(z, 11.55, 17.45) +
      0.073 * (1 - MathUtils.smoothstep(inland, 0.32, 1.012));
    return new Vector3(x, y, z);
  };
  const { x, z } = toClay(frame.center.x, frame.center.y);
  if (isStarterDeck(frame)) {
    // The reference path continues *inside* the gate to the demo lookout.
    // Cut it at the entrance. Inside roads come from the live park.
    const deck = [];
    for (const [u, v] of meta.tracks) {
      if (u + v <= x + z) break;
      deck.push(point(u, v));
    }
    return [...deck, point(x, z)];
  }
  const deck = [point(px, pz)];
  for (let i = harborTrail.length - 2; i >= 0; i--) {
    const tile = harborTrail[i];
    const screen = gridToScreen(tile.x, tile.y);
    const pos = toClay(screen.x, screen.y);
    const next = point(pos.x, pos.z);
    if (next.distanceToSquared(deck[deck.length - 1]) > 0.0001) deck.push(next);
  }
  return deck;
}

const shirts = [0xe94e35, 0x187da5, 0xffbe18, 0x117666, 0xff8468, 0x3968c8, 0xffd276, 0x519436];
const skin = [0xffc183, 0xba653a, 0xffd398, 0xdd8f51];
const hair = [0x55291f, 0x44201a, 0x942e19, 0x3a2522];

// The original route passes the end of the pier. The second vessel docks
// bow-first at its west face and backs out along its own channel.
function crossing(index: number) {
  const course =
    index === 0
      ? [
          [-8, 36],
          [-5.94, 28.29],
          [-3.4, 25.71],
          [3.4, 25.1],
          [5.57, 25.927],
          [9.42, 27.418],
          [12.85, 30.1],
          [14.16, 33.36],
          [12.55, 36.91],
        ]
      : [
          [-13, 33],
          [-10, 28],
          [-5, 23.8],
          [0.15, 21.95],
          [2.15, 22.43],
        ];
  return new CatmullRomCurve3(course.map(([x, z]) => new Vector3(x, 0, z)));
}

/** Wildwood visitor silhouettes and water glints, driven by ParkScenery's
 * walkers and ParkHarbor's scheduled queue, embarkation and sail times. */
export class ClayGuests {
  readonly group = new Group();
  private readonly rendered = {
    ships: 0,
    landed: 0,
    gate: 0,
    inside: 0,
    exhibit: 0,
    returning: 0,
    regular: 0,
  };

  /** Counts only instances submitted for this camera, never paid admissions. */
  get frame(): Readonly<typeof this.rendered> {
    return this.rendered;
  }
  private readonly vessels: Group[];
  private readonly courses = [crossing(0), crossing(1)];
  private readonly memories = new WeakMap<Point, { x: number; z: number; yaw: number }>();
  private readonly part = new Object3D();
  private readonly pose = new Object3D();
  private readonly matrix = new Matrix4();
  private readonly color = new Color();
  private readonly sphere = new Sphere();
  private readonly position = new Vector3();
  private readonly heading = new Vector3();
  private people = new InstancedMesh(
    new SphereGeometry(1, 9, 6),
    new MeshStandardMaterial({ roughness: 0.818 }),
    15 * 128,
  );
  private glints = new InstancedMesh(
    new CircleGeometry(1, 10).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ transparent: true, opacity: 0.52, depthWrite: false }),
    2 * 128 + 2 * 29,
  );
  private trail?: readonly Point[];
  private paths: CatmullRomCurve3[] = [];

  constructor(
    boat: Group,
    private readonly meta: Deck,
  ) {
    this.vessels = [boat, boat.clone()];
    this.group.add(...this.vessels);
    this.attachBatches();
  }

  private attachBatches() {
    this.group.add(this.people, this.glints);
    for (const mesh of [this.people, this.glints]) {
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
    }
    this.people.receiveShadow = true;
  }

  private reserve(count: number) {
    if (count * 15 <= this.people.instanceMatrix.count) return;
    const capacity = MathUtils.ceilPowerOfTwo(count);
    for (const mesh of [this.people, this.glints]) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.people = new InstancedMesh(this.people.geometry, this.people.material, 15 * capacity);
    this.glints = new InstancedMesh(
      this.glints.geometry,
      this.glints.material,
      2 * capacity + 2 * 29,
    );
    this.attachBatches();
  }

  private dot(
    mesh: InstancedMesh,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    angle = 0,
  ) {
    this.part.position.set(x, y, z);
    this.part.rotation.x = angle;
    this.part.scale.set(w, h, d);
    this.part.updateMatrix();
    mesh.setMatrixAt(mesh.count, this.matrix.multiplyMatrices(this.pose.matrix, this.part.matrix));
    mesh.setColorAt(mesh.count++, this.color.setHex(color));
  }

  private walker(visitor: Point, index: number, time: number, view: Frustum, scale = 1) {
    const { pose, people, position } = this;
    if (people.count + 15 > people.instanceMatrix.count) return false;
    this.sphere.center.copy(position);
    this.sphere.center.y += 0.39;
    this.sphere.radius = 0.58;
    if (!view.intersectsSphere(this.sphere)) return false;
    const { x, z } = position;
    const last = this.memories.get(visitor) ?? { x, z, yaw: Math.PI };
    const walking = Math.hypot(x - last.x, z - last.z) > 0.0001;
    if (walking) last.yaw = Math.atan2(x - last.x, z - last.z);
    last.x = x;
    last.z = z;
    this.memories.set(visitor, last);
    pose.position.copy(position);
    pose.rotation.set(0, last.yaw, 0);
    pose.scale.setScalar(scale * (index % 4 === 3 ? 0.81 : 0.937));
    pose.updateMatrix();
    const body = shirts[index % 8],
      hat = index % 2 ? 0xffca4e : 0xf5e2b0;
    const step = walking ? Math.sin(time * 10.711 + index * 2.74) : 0;
    const bob = Math.abs(step) * 0.022 + 0.006 * Math.cos(time * 3 + index);
    const c = Math.cos(last.yaw),
      s = Math.sin(last.yaw);
    this.dot(
      this.glints,
      0.099 * c + 0.09 * s,
      0.017,
      0.099 * s - 0.09 * c,
      0.216,
      0.19,
      0.199,
      0x6f4121,
    );
    this.dot(this.glints, 0, 0.018, 0, 0.132, 0.11, 0.111, 0x572f13);
    this.dot(people, 0, 0.312 + bob, 0, 0.14, 0.161, 0.121, body);
    this.dot(people, 0, 0.307 + bob, -0.107, 0.103, 0.119, 0.061, index % 3 ? 0xab4927 : 0x236e69);
    this.dot(people, 0, 0.525 + bob, 0.014, 0.164, 0.171, 0.159, skin[index % 4]);
    this.dot(people, 0, 0.592 + bob, -0.027, 0.176, 0.145, 0.167, hair[index % 4]);
    for (const k of [-1, 1]) {
      this.dot(people, k * 0.066, 0.533 + bob, 0.158, 0.016, 0.024, 0.014, 0x351d16);
      this.dot(
        people,
        k * 0.144,
        0.303 + bob,
        -k * 0.065 * step,
        0.046,
        0.096,
        0.049,
        skin[index % 4],
        k * 0.57 * step,
      );
      this.dot(
        people,
        k * 0.066,
        0.155,
        k * 0.045 * step,
        0.059,
        0.126,
        0.055,
        0x29556c,
        -k * step * 0.593,
      );
      this.dot(
        people,
        k * 0.066,
        0.041 + Math.max(0, k * step * 0.038),
        0.022 + k * 0.092 * step,
        0.063,
        0.045,
        0.098,
        0x5d3526,
      );
    }
    if (index % 3 !== 2) {
      this.dot(people, 0, 0.651 + bob, 0.037, 0.224, 0.03, 0.238, hat);
      this.dot(people, 0, 0.686 + bob, 0, 0.16, 0.115, 0.156, hat);
      this.dot(people, 0, 0.679 + bob, 0, 0.169, 0.046, 0.169, body);
    } else this.dot(people, 0.094, 0.701 + bob, -0.049, 0.081, 0.081, 0.081, hair[index % 4]);
    return true;
  }

  private ferry(index: number, sailing: number, large: boolean, t: number, view: Frustum) {
    const boat = this.vessels[index],
      course = this.courses[index];
    const u = index === 0 ? 0.5 + 0.5 * sailing : 1 - Math.abs(sailing);
    course.getPoint(u, boat.position);
    course.getTangent(u, this.heading);
    boat.position.y = -0.467 + Math.sin(t * 2.52) * 0.032;
    const size = large ? 1.2 : 1;
    boat.scale.setScalar(size);
    if (large) {
      // Keep the enlarged hull clear of the timber berth.
      const side = index === 0 ? -0.21 : -0.5;
      boat.position.x += side * (index === 0 ? this.heading.z : this.heading.x);
      boat.position.z += side * (index === 0 ? -this.heading.x : this.heading.z);
    }
    this.sphere.center.copy(boat.position);
    this.sphere.radius = 4.72 * size;
    boat.visible = view.intersectsSphere(this.sphere);
    if (!boat.visible) return;
    this.rendered.ships++;
    boat.rotation.set(
      0.019 * Math.sin(t * 1.934),
      -Math.atan2(this.heading.z, this.heading.x),
      0.021 * Math.sin(t * 2.1),
      'YXZ',
    );
    this.pose.position.copy(boat.position);
    this.pose.position.y = -0.454;
    this.pose.rotation.set(0, boat.rotation.y, 0);
    this.pose.scale.setScalar(size);
    this.pose.updateMatrix();
    this.dot(this.glints, 0, -0.002, 0, 2.454, 0.009, 1.023, 0x07586a);
    const wake = Math.sin(Math.abs(sailing) * Math.PI);
    for (let i = 0; i < 28; i++) {
      const f = (i / 28 + t * 0.26) % 1;
      const spread = (0.042 + 0.052 * Math.sin(f * Math.PI)) * (1 - f) * 1.32;
      const across =
        ((i % 2) * 2 - 1) *
        (0.599 + Math.sin(f * Math.PI) * 0.383 + 0.29 * f + 0.124 * Math.cos(i * 13) + f * wake);
      this.dot(
        this.glints,
        (1.91 - 3.84 * f - 1.87 * f * wake) * (index === 1 && sailing > 0 ? -1 : 1),
        0.003,
        across,
        spread * 1.93,
        0.012,
        spread * 0.69,
        0xd0fff7,
      );
    }
  }

  update(
    scenery: Pick<ParkScenery, 'harbor' | 'clayTrail' | 'visitors' | 'entranceFrame'>,
    time: number,
    view: Frustum,
  ) {
    if (this.trail !== scenery.clayTrail) {
      this.trail = scenery.clayTrail;
      const deck = getDeckRoute(this.meta, scenery.entranceFrame, this.trail);
      const [headX, headZ] = this.meta.layout.pier[1];
      this.paths = !deck.length
        ? []
        : [new Vector3(5.79, -0.122, 25.04), new Vector3(4.45, -0.122, 23.13)].map((start) => {
            const path = new CatmullRomCurve3([
              start,
              new Vector3(headX, -0.128, headZ),
              new Vector3(7.56, -0.134, 20.59),
              ...deck,
            ]);
            path.arcLengthDivisions = 960;
            return path;
          });
    }
    this.reserve(
      scenery.harbor.crossings.reduce((n, ferry) => n + ferry.guests.length, 0) +
        scenery.visitors.children.length +
        3,
    );
    this.people.count = this.glints.count = 0;
    const counts = this.rendered;
    counts.ships =
      counts.landed =
      counts.gate =
      counts.inside =
      counts.exhibit =
      counts.returning =
      counts.regular =
        0;
    for (const vessel of this.vessels) vessel.visible = false;
    let id = 0;
    for (const [slot, ferry] of scenery.harbor.crossings.entries()) {
      if (ferry.hull.visible) this.ferry(slot, ferry.sailing, ferry.size === 'large', time, view);
      for (const [i, guest] of ferry.guests.entries()) {
        const index = id++;
        if (!guest.visible) continue;
        const passage = ferry.passage[i],
          path = this.paths[slot];
        if (path && passage.progress >= 0) {
          path.getPointAt(passage.progress, this.position);
          if (passage.side) {
            path.getTangentAt(passage.progress, this.heading);
            this.position.x += this.heading.z * passage.side;
            this.position.z -= this.heading.x * passage.side;
          }
          this.position.x += passage.dx / tileWidth;
          this.position.z += passage.dy / tileDepth;
        } else {
          const { x, z } = toClay(guest.x, guest.y);
          this.position.set(x, 0.04, z);
        }
        if (this.walker(guest, passage.seat ?? index, time, view, passage.scale))
          counts[passage.stage]++;
      }
    }
    // Walkers are in screen coordinates relative to the original map.
    // Customers of the ice cream shop are grouped at the shop's stop.
    for (const child of scenery.visitors.children) {
      if (!scenery.visitors.visible) break;
      if (!child.visible) continue;
      const visitors = child.label === 'park-visitor' ? [child] : child.children;
      for (const visitor of visitors) {
        if (!visitor.visible) continue;
        const { x, z } = toClay(
          visitor === child ? child.x : child.x + visitor.x,
          visitor === child ? child.y : child.y + visitor.y,
        );
        this.position.set(x, 0.04, z);
        if (this.walker(visitor, id++, time, view)) counts.regular++;
      }
    }
    for (const batch of [this.people, this.glints]) {
      batch.visible = batch.count > 0;
      if (batch.visible) {
        for (const attribute of [batch.instanceMatrix, batch.instanceColor!]) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, batch.count * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      }
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const batch of [this.people, this.glints]) {
      batch.dispose();
      batch.geometry.dispose();
      batch.material.dispose();
    }
  }
}
