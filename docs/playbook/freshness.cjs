const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const project = path.resolve(__dirname, '../..');

// The web book is an output. Never watch dist, staging or backup directories,
// even when an old viewer in dist is reused as an optional 3D asset.
const sources = [
  ['.', /^(TASK|DESIGN)\.md$/],
  ['docs', /^(README|dino_park_.*)\.md$/],
  ['docs/playbook', /\.(cjs|js|py|css|html|md)$/],
  ['docs/playbook/guide', /\.(md|json|html|txt|png|jpe?g|webp|avif|gif|svg)$/i, true],
  ['docs/current', /\.md$/, true],
  ['docs/proposals/crescent-bay-entrance', /^wildwood-3d\.html$/],
  ['docs/proposals/leader-specialties', /^(?:levels\.(?:cjs|html)|park-levels-25-50\.md)$/],
  ['docs/proposals/ecosystem', /\.(cjs|js|css|html)$/],
  ['docs/proposals/island-masterplan', /\.(cjs|js|css|html|png)$/],
  ['docs/models', /\.(py|cjs|json)$/],
  ['docs/assets/reference/tripo', /\.(md|txt|png|webp)$/, true],
  [
    'docs/assets/source/clay-3d/para',
    /^(src\/viewer(-template\.html|\.js)|model\/Para-Detail\.glb|checks\/base\.glb)$/,
    true,
  ],
  ['apps/client/public/assets/environment', /^park-island-terrain\.webp$/],
  ['docs/assets/source/clay-3d', /^(?:(?:facilities|para|wildwood)\/)?README\.md$/, true],
  ['docs/handoff/2026-12-16-clay-3d/screens', /^live-(park|gate)\.png$/],
  ['docs/visuals/research-tree-v06', /\.png$/],
  ['packages/game-data/src', /\.(ts|json)$/, true],
  ['packages/shared/src', /\.(ts|json)$/, true],
  ['apps/server/src/modules', /\.(ts|json)$/, true],
  ['apps/client/src', /\.(tsx?|json|css)$/, true],
  ...['exploration/maps', 'ui/park-hud'].map((name) => [
    'apps/client/public/assets/' + name,
    /\.webp$/,
    true,
  ]),
];

function included(file, pattern) {
  return !/(^|\/)(\.|~\$)|\.(test|spec)\./.test(file) && pattern.test(file);
}

// Fingerprint the file inventory, not hundreds of MB of reference art.
// ctime catches an atomic replacement even if size and mtime are preserved.
function sourceRevision() {
  const hash = createHash('sha256');
  for (const [folder, pattern, recursive = false] of sources) {
    const root = path.join(project, folder);
    if (!fs.existsSync(root)) continue;
    for (const file of fs.readdirSync(root, { recursive }).sort()) {
      const name = file.split(path.sep).join('/');
      if (!included(name, pattern)) continue;
      const stat = fs.statSync(path.join(root, file), { throwIfNoEntry: false });
      if (stat?.isFile())
        hash.update(JSON.stringify([folder, name, stat.size, stat.mtimeMs, stat.ctimeMs]));
    }
  }
  return hash.digest('hex');
}

function watchSources(onChange) {
  // The periodic check also handles missing directories, dropped events and
  // machines without recursive watch support.
  for (const [folder, pattern, recursive = false] of sources) {
    try {
      const watcher = fs.watch(path.join(project, folder), { recursive }, (_, file) => {
        if (!file || included(file.split(path.sep).join('/'), pattern)) onChange();
      });
      watcher.on('error', () => watcher.close());
    } catch {
      // Fall back to the inventory check in the server.
    }
  }
}

module.exports = { sourceRevision, watchSources };
