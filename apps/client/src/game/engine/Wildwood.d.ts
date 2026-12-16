declare module 'virtual:wildwood-mesh' {
  const url: string;
  export default url;
}
declare module '@wildwood/geometry.js' {
  import type { Group, Object3D, Frustum, Mesh, MeshStandardMaterial } from 'three';
  export function landscape(options: {
    meta: object;
    bytes: Uint8Array;
    base: MeshStandardMaterial;
    coatings: Record<string, MeshStandardMaterial>;
    boat: Group;
    scene: Group;
  }): Promise<{
    fixed: Mesh[];
    parts: Record<string, Mesh>;
    cull(volume: Frustum, wide: boolean, px: number): void;
    all(): void;
    setupPara(root: Object3D): (px: number) => void;
    exclude(mask: (x: number, z: number, radius: number) => boolean): void;
  }>;
}
declare module '@wildwood/brush.js' {
  import type { MeshStandardMaterial } from 'three';
  export function finishes(
    material: MeshStandardMaterial,
    contact: ArrayBuffer,
    images: { relief: string; tooth: string },
  ): Promise<Record<string, MeshStandardMaterial>>;
}
declare module '@wildwood/water.js' {
  import type { Mesh, ShaderMaterial, BufferGeometry, Frustum } from 'three';
  export function ocean(
    meta: object,
    prism: ArrayBuffer,
    brine: ArrayBuffer,
    edgeUrl: string,
  ): Promise<Mesh<BufferGeometry, ShaderMaterial> & { inView(frustum: Frustum): boolean }>;
}
declare module '@wildwood/cache.js' {
  import type { WebGLRenderer, Scene, Camera, Object3D } from 'three';
  export function stillView(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    fixed: Object3D[],
    animated: Object3D[],
  ): {
    invalidate(): void;
    dispose(): void;
    stage(grid: Object3D): void;
    draw(): void;
    readonly pending: boolean;
    readonly valid: boolean;
    readonly disabled: boolean;
  };
}
declare module '@wildwood/sunshine.js' {
  import type { WebGLRenderer, DirectionalLight } from 'three';
  export function bakeSun(renderer: WebGLRenderer, sun: DirectionalLight, render: () => void): void;
}
