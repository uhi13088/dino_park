import { projectGround } from './ParkCamera';
import type { Container } from 'pixi.js';
import {
  AnimationMixer,
  Color,
  Group,
  Frustum,
  Matrix4,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  NeutralToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  SkinnedMesh,
  Vector2,
  WebGLRenderer,
  type AnimationAction,
  type Object3D,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import gate from '../../../../../docs/assets/source/clay-3d/facilities/gate/model/001-Gate.glb?url';
import meadow from '../../../../../docs/assets/source/clay-3d/facilities/meadow/model/003-Grassland.glb?url';
import platform from '../../../../../docs/assets/source/clay-3d/facilities/meadow/model/002-Viewing-Platform.glb?url';
import para from '../../../../../docs/assets/source/clay-3d/para/model/Para-Detail.glb?url';
import boardwalk from '../../../../../docs/assets/source/clay-3d/facilities/boardwalk/model/Seaside-Boardwalk.glb?url';
import { getParkOwnedPlots } from '@dino-park/shared';
import { stillView } from '@wildwood/cache.js';
import { bakeSun } from '@wildwood/sunshine.js';
import { alignCamera, inClayBay, toClay, type CameraState } from './ClaySpace';
import { loadBay, fetchBytes, type ClayTerrain } from './ClayTerrain';
import { createClayBoundary, clayBoundaryKey } from './ClayBoundary';
import { ClayGuests, isStarterDeck, getDeckRoute } from './ClayGuests';
import { connectDeck } from './ClayDeck';
import type { ParkScenery } from './ParkScenery';
import { disposeModel } from './disposeModel';
import { HybridModels3D, type HybridTarget } from './HybridModels3D';

const sources = { gate, meadow, platform, para, boardwalk };
type Kind = keyof typeof sources;

export type ModelTarget = {
  id: string;
  kind: Exclude<Kind, 'boardwalk'>;
  entity: Container;
  yaw: number;
  mirrored?: boolean;
  elevation?: number;
};

type Actor = {
  target: ModelTarget;
  root: Object3D;
  mixer?: AnimationMixer;
  motion?: AnimationAction;
};

function showOriginal(target: ModelTarget, visible: boolean) {
  const { entity, kind } = target;
  if (entity.destroyed) return;
  entity.children[0].visible = visible;
  if (kind === 'para') entity.children[1].visible = visible;
  entity.children[kind === 'para' ? 2 : 1].renderable = visible;
}

function releaseActor({ target, root, mixer }: Actor) {
  showOriginal(target, true);
  root.removeFromParent();
  mixer?.stopAllAction();
  mixer?.uncacheRoot(root);
  // Only the rig belongs to this instance. Geometry and textures are shared.
  if (mixer)
    root.traverse((node) => {
      if (node instanceof SkinnedMesh) node.skeleton.dispose();
    });
}

export async function loadParkModels(
  host: HTMLElement,
  signal: AbortSignal,
  onFailure: () => void,
  scenery: ParkScenery,
) {
  const loader = new GLTFLoader();
  const assets = new Map<Kind, GLTF>();
  const cleanup = () => {
    for (const asset of assets.values()) disposeModel(asset.scene);
    assets.clear();
  };
  let bay: ClayTerrain | undefined;
  const results = await Promise.allSettled([
    loadBay(signal).then((value) => {
      bay = value;
    }),
    ...(Object.keys(sources) as Kind[]).map(async (kind) => {
      const gltf = await loader.parseAsync(await fetchBytes(sources[kind], signal), '');
      assets.set(kind, gltf);
      if (
        kind === 'para' &&
        !['Idle', 'Walk'].every((name) => gltf.animations.some((c) => c.name === name))
      )
        throw new Error('Missing park animation');
    }),
  ]);
  try {
    signal.throwIfAborted();
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return new ParkModels3D(host, assets, onFailure, scenery, bay!);
  } catch (error) {
    bay?.dispose();
    cleanup();
    throw error;
  }
}

/** Clay landscape under the interactive Pixi layer. Only the game owns the save and clock. */
export class ParkModels3D {
  private renderer = new WebGLRenderer({
    alpha: false,
    antialias: true,
    powerPreference: 'low-power',
  });
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 250);
  private ray = new Raycaster();
  private actors = new Map<string, Actor>();
  private sun = new DirectionalLight(0xfff7e9, 2.56);
  private fixed = new Group();
  private live = new Group();
  private volume = new Frustum();
  private projection = new Matrix4();
  private cache: ReturnType<typeof stillView>;
  private detail: (pixels: number) => void;
  private guests: ClayGuests;
  private hybrids: HybridModels3D;
  private key = new DirectionalLight(0xfff5df, 0.001);
  private floor = new Mesh(
    new PlaneGeometry(2.99, 2.99),
    new ShadowMaterial({ color: 0x311c0a, opacity: 0.43, depthWrite: false }),
  );
  private width = 0;
  private height = 0;
  private previousView?: CameraState;
  private paused = false;
  private elapsed = 0;
  private clock = 0;
  private dirty = true;
  private boundary?: Group;
  private boundaryKey = '';
  private deck?: Group;
  private plotKey = '';
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(
    private host: HTMLElement,
    private assets: Map<Kind, GLTF>,
    private onFailure: () => void,
    private scenery: ParkScenery,
    private bay: ClayTerrain,
  ) {
    const { renderer, scene, sun, key, floor, live, fixed } = this;
    renderer.setSize(4, 4, false);
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    scene.background = new Color(0x92dac9);
    sun.position.set(-29, 45, 32);
    sun.target.position.set(0, 0, 6);
    Object.assign(sun.shadow.camera, {
      left: -29,
      right: 29,
      top: 25,
      bottom: -25,
      near: 0.1,
      far: 110,
    });
    sun.castShadow = true;
    const size = Math.min(2048, renderer.capabilities.maxTextureSize);
    sun.shadow.mapSize.set(size, size);
    sun.shadow.normalBias = 0.021;
    sun.shadow.bias = -0.00018;
    sun.shadow.radius = 2.3;
    sun.shadow.autoUpdate = false;
    const rim = new DirectionalLight(0xffe2af, 1.37);
    rim.position.set(-3, 7, -8);
    const fill = new DirectionalLight(0xc9e7ff, 0.79);
    fill.position.set(7, 4, 1);
    Object.assign(key.shadow.camera, {
      left: -1.68,
      right: 1.68,
      top: 1.65,
      bottom: -1.65,
      near: 0.1,
      far: 15,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.normalBias = 0.004;
    key.shadow.bias = -0.00028;
    key.shadow.radius = 2.4;
    key.shadow.autoUpdate = false;
    floor.rotation.set(-Math.PI * 0.5, Math.PI / 4, 0, 'YXZ');
    floor.receiveShadow = true;
    this.guests = new ClayGuests(bay.boat, bay.meta);
    this.detail = bay.setupPara(assets.get('para')!.scene);
    fixed.add(bay.solid);
    live.add(bay.sea, this.guests.group, floor);
    const ambient = new HemisphereLight(0xf0fbff, 0xffe1cd, 1.23);
    this.hybrids = new HybridModels3D(host, [sun, rim, fill, ambient]);
    scene.add(fixed, live, key, key.target, sun, sun.target, rim, fill, ambient);
    this.cache = stillView(renderer, scene, this.camera, [fixed], [live]);
    const canvas = renderer.domElement;
    canvas.dataset.parkModels = '0';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.removeProperty('display');
    canvas.hidden = true;
    canvas.addEventListener('webglcontextlost', onFailure);
    host.appendChild(canvas);
  }

  private syncLayout() {
    const { scenery, bay } = this;
    if (!scenery.clayLayout) return;
    const { width, height, state } = scenery.clayLayout;
    const frame = scenery.entranceFrame;
    const plots = getParkOwnedPlots(
      width,
      height,
      state.earlyParcel ?? null,
      state.islandParcelIds ?? [],
    );
    const original =
      isStarterDeck(frame) &&
      width === 20 &&
      height === 20 &&
      plots.length === 1 &&
      !state.fenceLayout?.perimeter?.length;
    const signature = clayBoundaryKey(width, height, state, !original) + Boolean(state.harbor);
    if (signature === this.boundaryKey) return;
    this.boundaryKey = signature;
    const plotKey = JSON.stringify(plots);
    if (this.plotKey !== plotKey) {
      this.plotKey = plotKey;
      bay.clearPlots(plots);
      this.renderer.domElement.dataset.parkPlots = String(plots.length);
    }
    bay.parts.Perimeter.visible = original;
    if (this.boundary) {
      this.boundary.removeFromParent();
      disposeModel(this.boundary);
    }
    this.boundary = createClayBoundary(width, height, state, !original);
    this.fixed.add(this.boundary);
    if (this.deck) {
      this.deck.removeFromParent();
      disposeModel(this.deck);
      this.deck = undefined;
    }
    const boardwalk = this.assets.get('boardwalk')!.scene;
    boardwalk.visible = !!state.harbor && isStarterDeck(frame);
    if (!boardwalk.parent) this.fixed.add(boardwalk);
    if (frame && state.harbor && !boardwalk.visible) {
      this.deck = connectDeck(getDeckRoute(bay.meta, frame, scenery.clayTrail));
      this.fixed.add(this.deck);
    }
    this.dirty = true;
  }
  sync(targets: ModelTarget[], hybrids: HybridTarget[]) {
    this.syncLayout();
    this.hybrids.sync(hybrids);
    const ids = new Set(targets.map((t) => t.id));
    for (const [id, actor] of this.actors) {
      if (!ids.has(id)) {
        releaseActor(actor);
        this.dirty = true;
        this.actors.delete(id);
      }
    }
    for (const target of targets) {
      const { id, kind, mirrored, yaw } = target;
      let actor = this.actors.get(id);
      if (actor && (actor.target.entity !== target.entity || actor.target.kind !== kind)) {
        releaseActor(actor);
        this.dirty = true;
        actor = undefined;
      }
      if (!actor) {
        const source = this.assets.get(kind)!.scene;
        const root = kind === 'para' ? clone(source) : source.clone();
        root.traverse((node) => {
          if (node instanceof Mesh) node.castShadow = node.receiveShadow = true;
          if (node instanceof SkinnedMesh) node.frustumCulled = false;
        });
        actor = { target, root, mixer: kind === 'para' ? new AnimationMixer(root) : undefined };
        if (actor.mixer) {
          this.live.add(root);
        } else {
          this.fixed.add(root);
          this.bay.useFinish(root, kind === 'gate' ? 'Gate 001' : 'Attractions');
        }
        this.dirty = true;
        this.actors.set(id, actor);
      }
      const { root } = actor;
      actor.target = target;
      const scale = kind === 'para' ? 0.193 : 1;
      root.scale.set(mirrored ? -scale : scale, scale, scale);
      if (!actor.mixer) {
        const next = Math.PI / 4 + (mirrored ? -Math.PI / 2 - yaw : yaw);
        const point = toClay(target.entity.x, target.entity.y);
        const depth = kind === 'gate' ? -0.08 : 0;
        const x = point.x + Math.sin(next) * depth;
        const z = point.z + Math.cos(next) * depth;
        if (root.position.x !== x || root.position.z !== z || root.rotation.y !== next)
          this.dirty = true;
        root.rotation.y = next;
        root.position.set(x, 0, z);
      }
      showOriginal(target, this.renderer.domElement.hidden);
    }
  }

  private hide() {
    this.hybrids.hide();
    if (this.renderer.domElement.hidden) return;
    this.renderer.domElement.hidden = true;
    this.scenery.showClay(false);
    for (const { target } of this.actors.values()) showOriginal(target, true);
    this.previousView = undefined;
  }

  setEditing(editing: boolean) {
    this.paused = editing;
    if (editing) this.hide();
  }

  private bake() {
    const { renderer, scene, camera, sun, fixed, live, bay } = this;
    bay.all();
    fixed.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = o !== bay.parts['Cove ground'];
        o.receiveShadow = true;
      }
    });
    live.visible = false;
    bakeSun(renderer, sun, () => renderer.render(scene, camera));
    renderer.render(new Scene(), camera);
    fixed.traverse((o) => {
      o.castShadow = false;
    });
    live.visible = true;
    this.dirty = false;
  }

  draw(view: CameraState, deltaMs: number, walkingId?: string) {
    const width = this.host.clientWidth,
      height = this.host.clientHeight;
    if (
      this.paused ||
      !width ||
      !height ||
      !this.scenery.clayLayout ||
      !inClayBay(view, width, height)
    ) {
      this.hide();
      return;
    }
    const { renderer, camera, cache, volume, bay, live, key, floor } = this;
    const resized = width !== this.width || height !== this.height;
    const changed =
      resized ||
      view.x !== this.previousView?.x ||
      view.y !== this.previousView.y ||
      view.zoom !== this.previousView.zoom ||
      view.yaw !== this.previousView.yaw ||
      view.depthScale !== this.previousView.depthScale;
    this.elapsed += deltaMs;
    for (const { root, target, mixer } of this.actors.values()) {
      const visible = !target.entity.destroyed && target.entity.visible;
      if (!mixer && visible !== root.visible) this.dirty = true;
      root.visible = visible;
    }
    if (!changed && !this.dirty && this.elapsed < 1000 / 30) return;
    if (resized) {
      this.width = width;
      this.height = height;
      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(1570000 / (width * height))),
      );
      renderer.setSize(width, height, false);
    }
    if (changed || this.dirty) {
      cache.invalidate();
      if (changed) {
        const pitch = alignCamera(camera, view, width, height);
        renderer.domElement.dataset.cameraPitch = String(pitch);
        renderer.domElement.dataset.cameraYaw = String(view.yaw ?? 0);
        renderer.domElement.dataset.cameraZoom = String(view.zoom);
        renderer.domElement.dataset.cameraX = String(view.x);
        renderer.domElement.dataset.cameraY = String(view.y);
        this.previousView = view;
        volume.setFromProjectionMatrix(
          this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
      }
      if (this.dirty) this.bake();
      const pixels = width / (2 * camera.right);
      // Terrain patches carry bounds from the original mountain heights.
      // Keep lowered patches visible around expanded and remote plots.
      const graded = !!this.scenery.clayLayout.state.islandParcelIds?.length;
      if (graded)
        for (const plane of volume.planes) plane.constant += Math.abs(plane.normal.y) * 12;
      bay.cull(volume, false, pixels);
      if (graded)
        for (const plane of volume.planes) plane.constant -= Math.abs(plane.normal.y) * 12;
      this.detail(pixels);
      bay.sea.visible = bay.sea.inView(volume);
    }
    const dt = this.reduceMotion.matches ? 0 : Math.min(0.1, this.elapsed / 1000);
    this.clock += dt;
    floor.visible = false;
    let count = 0;
    for (const actor of this.actors.values()) {
      const { root, target, mixer } = actor;
      const { id, entity, kind } = target;
      const point = projectGround(entity.x - view.x, entity.y - view.y, view);
      if (
        !root.visible ||
        Math.abs(point.x) > width / (2 * view.zoom) + 160 ||
        Math.abs(point.y) > height / (2 * view.zoom) + 220
      )
        continue;
      count++;
      if (!mixer) continue;
      const { x, z } = toClay(entity.x, entity.y);
      root.position.set(x, target.elevation ?? 0, z);
      const name = walkingId === id && !this.reduceMotion.matches ? 'Walk' : 'Idle';
      if (actor.motion?.getClip().name !== name) {
        const previous = actor.motion;
        const clip = this.assets.get(kind)!.animations.find((c) => c.name === name)!;
        actor.motion = mixer.clipAction(clip).reset().play();
        if (previous) actor.motion.crossFadeFrom(previous, 0.15, false);
      }
      root.rotation.y = entity.children[1].scale.x < 0 ? Math.PI + 0.21 : -0.21;
      mixer.update(dt);
      if (!floor.visible) {
        floor.visible = true;
        floor.position.set(x, root.position.y + 0.003, z);
        key.position.set(x - 4, 6.6, z + 4.4);
        key.target.position.set(x, 0, z);
      }
    }
    const { boat, sea } = bay;
    this.guests.update(this.scenery, this.clock, volume);
    // Visual representatives in view, independent of the paid admission counter.
    const guests = JSON.stringify(this.guests.frame);
    if (renderer.domElement.dataset.parkGuests !== guests)
      renderer.domElement.dataset.parkGuests = guests;
    const uniforms = sea.material.uniforms;
    uniforms.clock.value = this.clock;
    if (boat.visible)
      uniforms.hull.value.set(
        boat.position.x,
        boat.position.z,
        Math.cos(boat.rotation.y),
        Math.sin(boat.rotation.y),
      );
    else uniforms.hull.value.x = 300;
    if (!changed && !cache.valid && !cache.disabled) cache.stage(live);
    key.shadow.needsUpdate = floor.visible;
    cache.draw();
    this.hybrids.draw(camera, width, height, renderer.getPixelRatio(), dt);
    if (renderer.domElement.hidden) {
      this.scenery.showClay(true);
      for (const { target } of this.actors.values()) showOriginal(target, false);
      renderer.domElement.hidden = false;
    }
    if (renderer.domElement.dataset.parkModels !== String(count))
      renderer.domElement.dataset.parkModels = String(count);
    this.elapsed = 0;
  }
  pick(x: number, y: number) {
    if (this.renderer.domElement.hidden) return;
    this.ray.setFromCamera(
      new Vector2((2 * x) / this.width - 1, 1 - (2 * y) / this.height),
      this.camera,
    );
    const hybrid = this.hybrids.pick(this.ray);
    if (hybrid) return hybrid;
    const roots = [...this.actors.values()].filter((a) => a.root.visible).map((a) => a.root);
    let hit: Object3D | null = this.ray.intersectObjects(roots)[0]?.object;
    if (!hit) return;
    while (hit.parent && !roots.includes(hit)) hit = hit.parent;
    const actor = [...this.actors.values()].find((a) => a.root === hit);
    if (!actor) return;
    return {
      id: actor.target.id,
      type: actor.mixer ? ('dinosaur' as const) : ('building' as const),
    };
  }

  dispose() {
    this.hybrids.dispose();
    const { renderer } = this;
    renderer.domElement.removeEventListener('webglcontextlost', this.onFailure);
    renderer.domElement.remove();
    for (const actor of this.actors.values()) releaseActor(actor);
    this.actors.clear();
    for (const asset of this.assets.values()) disposeModel(asset.scene);
    this.assets.clear();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.sun.shadow.dispose();
    this.key.shadow.dispose();
    this.scenery.showClay(false);
    this.guests.dispose();
    this.cache.dispose();
    if (this.boundary) disposeModel(this.boundary);
    if (this.deck) disposeModel(this.deck);
    this.bay.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
