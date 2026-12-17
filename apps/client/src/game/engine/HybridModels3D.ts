import type { Container } from 'pixi.js';
import {
  AnimationMixer,
  Box3,
  Group,
  LoadingManager,
  Mesh,
  NeutralToneMapping,
  Scene,
  SkinnedMesh,
  WebGLRenderer,
  type Light,
  type OrthographicCamera,
  type Raycaster,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { tileWidth, toClay } from './ClaySpace';
import { disposeModel } from './disposeModel';

export interface HybridTarget {
  id: string;
  entity: Container;
  url: string;
  width: number;
}

export async function loadHybridModel(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, redirect: 'error' });
  if (!response.ok) throw new Error('Hybrid model unavailable');
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  // A published binary contains its meshes, animations and textures. Only
  // allow object URLs the loader creates for embedded texture data.
  const manager = new LoadingManager().setURLModifier((resource) => {
    if (resource.startsWith('blob:')) return resource;
    throw new Error('External hybrid resources are unsupported');
  });
  const model = await new GLTFLoader(manager).parseAsync(bytes, '');
  try {
    signal.throwIfAborted();
    return prepareHybridModel(model);
  } catch (error) {
    disposeModel(model.scene);
    throw error;
  }
}

export function prepareHybridModel({ scene, animations }: Pick<GLTF, 'scene' | 'animations'>) {
  const idle = animations.find((c) => c.name === 'Idle' && c.duration > 0);
  if (!idle || !animations.some((c) => c.name === 'Walk' && c.duration > 0))
    throw new Error('Missing hybrid movement');
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene, true);
  const length = box.max.x - box.min.x;
  if (!Number.isFinite(length) || length <= 0) throw new Error('Invalid hybrid dimensions');
  return { scene, idle, length };
}

type Model = ReturnType<typeof prepareHybridModel>;
type Asset = { request: AbortController; model?: Model };
type Actor = { target: HybridTarget; root: Group; mixer: AnimationMixer };

// The bay renders BELOW Pixi's opaque domes, pools and custom enclosures.
// Share its camera and light directions in one transparent pass above them.
// Only create this canvas after a placed lineage's approved GLB has loaded.
export class HybridModels3D {
  private renderer?: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly assets = new Map<string, Asset>();
  private readonly actors = new Map<string, Actor>();
  private targets: HybridTarget[] = [];
  private disabled = false;

  constructor(
    private host: HTMLElement,
    lights: Light[],
  ) {
    for (const lamp of lights) {
      const light = lamp.clone();
      light.castShadow = false;
      this.scene.add(light);
    }
  }

  sync(targets: HybridTarget[]) {
    if (this.disabled) return;
    this.targets = targets;
    const keep = new Map(targets.map((target) => [target.id, target]));
    for (const [id, actor] of this.actors) {
      const next = keep.get(id);
      if (next?.url === actor.target.url && next.entity === actor.target.entity) continue;
      this.release(actor);
      this.actors.delete(id);
    }
    const urls = new Set(targets.map(({ url }) => url));
    for (const [url, asset] of this.assets) {
      if (urls.has(url)) continue;
      asset.request.abort();
      if (asset.model) disposeModel(asset.model.scene);
      this.assets.delete(url);
    }
    if (!urls.size) this.removeCanvas();
    for (const url of urls) {
      if (this.assets.has(url)) continue;
      const asset: Asset = { request: new AbortController() };
      this.assets.set(url, asset);
      void loadHybridModel(url, asset.request.signal).then(
        (model) => {
          if (asset.request.signal.aborted) disposeModel(model.scene);
          else asset.model = model;
        },
        () => {
          // Keep that lineage's original sprite. Do not retry every park tick.
        },
      );
    }
  }

  private addActor(target: HybridTarget, model: Model) {
    const root = new Group();
    // Preserve the GLB's +X forward, Y up and foot origin. Scale the wrapper
    // so that animation channels cannot reset the park size or placement.
    const rig = clone(model.scene);
    root.add(rig);
    root.scale.setScalar(target.width / (tileWidth * model.length));
    const mixer = new AnimationMixer(rig);
    mixer.clipAction(model.idle).play();
    this.scene.add(root);
    const actor = { target, root, mixer };
    this.actors.set(target.id, actor);
    return actor;
  }

  private release({ target, root, mixer }: Actor) {
    if (!target.entity.destroyed) target.entity.children[1].renderable = true;
    root.removeFromParent();
    mixer.stopAllAction();
    mixer.uncacheRoot(root.children[0]);
    root.traverse((node) => {
      if (node instanceof SkinnedMesh) node.skeleton.dispose();
    });
  }

  private createCanvas() {
    const renderer = new WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1.04;
    const canvas = renderer.domElement;
    canvas.dataset.parkHybrids = '0';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.addEventListener('webglcontextlost', this.fallback);
    this.host.appendChild(canvas);
    return renderer;
  }

  draw(camera: OrthographicCamera, width: number, height: number, ratio: number, dt: number) {
    if (!this.targets.length) return;
    try {
      let count = 0;
      for (const target of this.targets) {
        const { entity, id, url } = target;
        const model = this.assets.get(url)?.model;
        if (!model) continue;
        const actor = this.actors.get(id) ?? this.addActor(target, model);
        actor.root.visible = !entity.destroyed && entity.visible;
        if (!actor.root.visible) continue;
        const { x, z } = toClay(entity.x, entity.y);
        actor.root.position.set(x, 0, z);
        actor.root.rotation.y = entity.children[1].scale.x < 0 ? Math.PI + 0.21 : -0.21;
        actor.mixer.update(dt);
        count++;
      }
      if (!count) return this.hide();
      const renderer = (this.renderer ??= this.createCanvas());
      const canvas = renderer.domElement;
      if (
        canvas.width !== Math.floor(width * ratio) ||
        canvas.height !== Math.floor(height * ratio)
      ) {
        renderer.setPixelRatio(ratio);
        renderer.setSize(width, height, false);
      }
      renderer.render(this.scene, camera);
      canvas.hidden = false;
      if (canvas.dataset.parkHybrids !== String(count)) canvas.dataset.parkHybrids = String(count);
      for (const { target, root } of this.actors.values()) {
        // Keep the Pixi contact shadow, label and hit target in the park.
        if (root.visible) target.entity.children[1].renderable = false;
      }
    } catch {
      this.fallback();
    }
  }

  pick(ray: Raycaster) {
    if (!this.renderer || this.renderer.domElement.hidden) return;
    const roots = [...this.actors.values()].filter((a) => a.root.visible).map((a) => a.root);
    const hit = ray.intersectObjects(roots, true)[0]?.object;
    if (!(hit instanceof Mesh)) return;
    for (const { target, root } of this.actors.values()) {
      if (root.getObjectById(hit.id)) return { id: target.id, type: 'dinosaur' as const };
    }
  }

  hide() {
    if (!this.renderer || this.renderer.domElement.hidden) return;
    this.renderer.domElement.hidden = true;
    for (const { target } of this.actors.values()) {
      if (!target.entity.destroyed) target.entity.children[1].renderable = true;
    }
  }

  private removeCanvas() {
    if (!this.renderer) return;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.fallback);
    this.renderer.domElement.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer = undefined;
  }

  private fallback = () => {
    this.dispose();
    this.disabled = true;
  };

  dispose() {
    this.sync([]);
  }
}
