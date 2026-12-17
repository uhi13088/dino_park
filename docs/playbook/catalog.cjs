const path = require('node:path');
const { createRequire } = require('node:module');
const es = createRequire(require.resolve('vite/package.json', { paths: ['apps/client'] }))(
  'esbuild',
);
module.exports = function catalog(key) {
  const m = { exports: {} };
  const code = es.buildSync({
    entryPoints: [key.endsWith('.ts') ? key : 'packages/game-data/src/' + key + '/index.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    alias: {
      '@dino-park/shared': path.resolve('packages/shared/src/index.ts'),
      '@dino-park/game-data': path.resolve('packages/game-data/src/index.ts'),
    },
    logLevel: 'error',
    write: false,
  }).outputFiles[0].text;
  new Function('module', 'exports', 'require', code)(m, m.exports, require);
  return m.exports;
};
