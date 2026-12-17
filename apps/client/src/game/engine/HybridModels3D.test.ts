import type { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnimationClip, BoxGeometry, Group, Mesh, OrthographicCamera } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { HybridModels3D, prepareHybridModel } from './HybridModels3D';
import { tileWidth } from './ClaySpace';

const render = vi.hoisted(() => vi.fn());
vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas');
    render = render;
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    dispose = vi.fn();
    forceContextLoss = vi.fn();
  },
}));

function model() {
  const scene = new Group();
  scene.add(new Mesh(new BoxGeometry(4, 2, 1)));
  return { scene, animations: ['Idle', 'Walk'].map((name) => new AnimationClip(name, 2, [])) };
}

const target = (id: string) => ({
  id,
  entity: {
    x: 124,
    y: 160,
    visible: true,
    children: [{}, { renderable: true, scale: { x: 1 } }],
  } as unknown as Container,
  url: '/api/experimental-hybrids/art/hybrid-a/model',
  width: 80,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  render.mockReset();
});

describe('hybrid bodies in the clay park', () => {
  it('measures the exported forward axis and requires both animation clips', () => {
    const source = model();
    expect(prepareHybridModel(source).length).toBe(4);
    source.animations.pop();
    expect(() => prepareHybridModel(source)).toThrow('Missing hybrid movement');
  });

  it('shares a lineage download, uses the park camera, and restores existing sprites on exit', async () => {
    const bytes = vi.fn().mockResolvedValue(new ArrayBuffer(0));
    const request = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: bytes });
    vi.stubGlobal('fetch', request);
    const source = model();
    const disposed = vi.spyOn((source.scene.children[0] as Mesh).geometry, 'dispose');
    vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockResolvedValue(source as GLTF);
    const host = document.createElement('div');
    const park = new HybridModels3D(host, []);
    const camera = new OrthographicCamera();
    const a = target('a');
    const b = target('b');
    park.sync([a, b]);
    const draw = () => park.draw(camera, 844, 390, 1, 1 / 30);
    draw();
    expect(host.childElementCount).toBe(0);
    expect(a.entity.children[1].renderable).toBe(true);
    await vi.waitFor(() => {
      draw();
      expect(host.querySelector('canvas')?.dataset.parkHybrids).toBe('2');
    });
    expect(request).toHaveBeenCalledTimes(1);
    const [scene, view] = render.mock.lastCall!;
    expect(view).toBe(camera);
    expect(scene.children[0].scale.x).toBeCloseTo(80 / (4 * tileWidth));
    expect(a.entity.children[1].renderable).toBe(false);
    park.hide();
    expect(a.entity.children[1].renderable).toBe(true);
    draw();
    park.sync([b]);
    expect(a.entity.children[1].renderable).toBe(true);
    expect(disposed).not.toHaveBeenCalled();
    host.querySelector('canvas')!.dispatchEvent(new Event('webglcontextlost'));
    expect(host.childElementCount).toBe(0);
    expect(b.entity.children[1].renderable).toBe(true);
    expect(disposed).toHaveBeenCalledOnce();
    park.dispose();
  });

  it('does not remove the map artwork or retry every frame after a failed download', async () => {
    const request = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal('fetch', request);
    const host = document.createElement('div');
    const park = new HybridModels3D(host, []);
    const a = target('a');
    park.sync([a]);
    await Promise.resolve();
    park.sync([a]);
    park.draw(new OrthographicCamera(), 844, 390, 1, 1 / 30);
    expect(request).toHaveBeenCalledOnce();
    expect(host.childElementCount).toBe(0);
    expect(a.entity.children[1].renderable).toBe(true);
    park.dispose();
  });
});
