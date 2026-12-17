const path = require('node:path'),
  fs = require('node:fs');
const { chromium } = require('@playwright/test');
const world = require('./world-data.cjs');
const root = path.resolve(__dirname, '../../..');
const clay = path.join(root, 'docs/assets/source/clay-3d');
const threeDir = path.dirname(
  path.dirname(require.resolve('three', { paths: [path.join(root, 'apps/client')] })),
);
const inputs = {
  '/wildwood.glb': path.join(clay, 'wildwood/model/Wildwood.glb'),
  '/para.glb': path.join(clay, 'para/model/Para-Detail.glb'),
};
const props = {
  center: world.start.center,
  ratio: 3,
  units:
    (world.start.polygon[2][0] - world.start.polygon[0][0]) /
    (world.start.bounds.width * Math.SQRT2),
  crop: world.cove,
};
async function main() {
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const p = await browser.newPage();
    p.on('pageerror', (e) => console.error(e));
    await p.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.hostname !== 'local.invalid') return route.abort();
      const name = u.pathname;
      if (name === '/')
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<script type="importmap">' +
            JSON.stringify({
              imports: {
                three: '/three/build/three.module.js',
                'three/addons/': '/three/examples/jsm/',
              },
            }) +
            '</script>',
        });
      const file =
        inputs[name] || (name.startsWith('/three/') ? path.join(threeDir, name.slice(7)) : '');
      if (!file || !fs.existsSync(file)) return route.abort();
      return route.fulfill({
        path: file,
        contentType: name.endsWith('.js') ? 'application/javascript' : 'model/gltf-binary',
      });
    });
    await p.goto('https://local.invalid/');
    const results = await p.evaluate(
      async ({ center: [ox, oy], units: u, ratio: r, crop: [x, y, w, h] }) => {
        const T = await import('three');
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const gl = new T.WebGLRenderer({
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
        });
        gl.setSize(w * r, h * r, false);
        gl.toneMapping = T.NeutralToneMapping;
        gl.toneMappingExposure = 1.04;
        gl.shadowMap.enabled = true;
        gl.shadowMap.type = T.PCFShadowMap;
        gl.setClearColor(0, 0);
        const scene = new T.Scene();
        const cam = new T.OrthographicCamera(
          (x - ox) / u,
          (x + w - ox) / u,
          (oy - y) / u,
          (oy - y - h) / u,
          0.2,
          200,
        );
        cam.position.set(0, 50, Math.sqrt(7500));
        cam.lookAt(0, 0, 0);
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        const hemi = new T.HemisphereLight(0xf0fbff, 0xffe1cd, 1.23);
        scene.add(hemi);
        function light(c, l, x, y, z) {
          const lamp = new T.DirectionalLight(c, l);
          lamp.position.set(x, y, z);
          scene.add(lamp, lamp.target);
          return lamp;
        }
        const sun = light(0xfff7e9, 2.56, -29, 45, 32);
        sun.castShadow = true;
        sun.target.position.set(0, 0, 6);
        Object.assign(sun.shadow.camera, {
          left: -25,
          right: 25,
          top: 25,
          bottom: -25,
          near: 0.1,
          far: 110,
        });
        sun.shadow.mapSize.set(3072, 3072);
        sun.shadow.normalBias = 0.021;
        sun.shadow.bias = -0.00018;
        sun.shadow.radius = 2.3;
        light(0xffe2af, 1.37, -3, 7, -8);
        light(0xc9e7ff, 0.79, 7, 4, 1);
        const load = new GLTFLoader();
        const [land, dino] = await Promise.all([
          load.loadAsync('/wildwood.glb'),
          load.loadAsync('/para.glb'),
        ]);
        const wanted = [
          'Boat - ferry',
          'Gate 001',
          'Lookout',
          'Prairie home',
          'Promenade',
          'Pearl Pier',
          'Perimeter',
          'Wayside',
          'Garden',
          'Palmetto',
        ];
        const src = land.parser.json.nodes;
        const corners = [];
        for (const [i, entry] of src.entries()) {
          const n = land.scene.children[i];
          if (i === 8) {
            const box = new T.Box3().setFromObject(n);
            for (const pt of [
              [box.min.x, 0, 0],
              [0, 0, box.min.z],
              [box.max.x, 0, 0],
              [0, 0, box.max.z],
            ]) {
              const p = new T.Vector3(...pt).project(cam);
              corners.push([x + ((1 + p.x) * w) / 2, y + ((1 - p.y) * h) / 2]);
            }
          }
          // Keep the original Wildwood scenery nearest the dock and the perimeter.
          if (
            wanted.includes(entry.name) ||
            [
              1178, 1169, 1170, 1181, 2011, 1211, 965, 1166, 966, 2004, 1946, 1947, 114, 109, 237,
              238, 253, 57, 981, 63, 243, 969, 970, 971, 108, 109, 110, 111, 112, 113, 232, 233,
              234, 235,
            ].includes(i)
          ) {
            n.castShadow = n.receiveShadow = true;
            scene.add(n.clone());
          }
        }
        const para = dino.scene;
        para.scale.setScalar(0.193);
        para.position.set(-0.707, 0.123, 0);
        para.rotation.y = -0.21;
        scene.add(para);
        para.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = o.receiveShadow = true;
            o.frustumCulled = false;
          }
        });
        const mixer = new T.AnimationMixer(para);
        mixer.clipAction(dino.animations.find((a) => a.name === 'Idle')).play();
        mixer.update(0.25);
        const floor = new T.Mesh(
          new T.PlaneGeometry(48, 50),
          new T.ShadowMaterial({ color: 0x281a04, opacity: 0.41, depthWrite: false }),
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(0, -0.13, 6);
        floor.receiveShadow = true;
        scene.add(floor);
        gl.render(scene, cam);
        return { crop: gl.domElement.toDataURL(), corners };
      },
      props,
    );
    const error = Math.max(
      ...world.start.polygon.map(([x, y], i) =>
        Math.hypot(results.corners[i][0] - x, results.corners[i][1] - y),
      ),
    );
    if (!Number.isFinite(error) || error > 0.01)
      throw Error('Wildwood starter footprint does not match the plot: ' + error);
    fs.writeFileSync(
      path.join(__dirname, 'crescent.png'),
      Buffer.from(results.crop.split(',')[1], 'base64'),
    );
    console.log('Starter footprint Δ (px)', error);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
