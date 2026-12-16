import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

// The approved export stores the culled, three-LOD mesh and the matching index
// table together. Keep that single source of truth. Never ship the demo JS,
// its HUD, fixed camera, island art or its embedded duplicate dinosaur.
export function wildwoodAssets(): Plugin {
  const source = resolve(__dirname, '../../docs/proposals/crescent-bay-entrance/wildwood-3d.html');
  const id = 'virtual:wildwood-mesh';
  const devUrl = '/@wildwood/terrain.bin';
  function pack() {
    const html = readFileSync(source, 'utf8');
    const meta = html.match(/<script type="application\/json" id="meta">([^<]+)</)?.[1];
    const geo = html.match(/<script id="geo" type="application\/octet-stream">([^<]+)</)?.[1];
    if (!meta || !geo) throw new Error('Missing Wildwood mesh or layout');
    // Omit the four baked sample objects before shipping. Each model
    // occupies vertex bytes followed by index bytes. The shared dinosaur
    // LOD indices follow the last model and must keep their original order.
    const layout = JSON.parse(meta);
    const bytes = gunzipSync(Buffer.from(geo, 'base64'));
    const chunks: Buffer[] = [];
    const sample = new Set(['Gate 001', 'Attractions', 'Village', 'Promenade']);
    let offset = 0;
    layout.models = layout.models.filter(
      ([name, , , , vertices, indices]: [string, number, number, number, number, number]) => {
        const start = offset;
        offset += vertices + indices;
        if (sample.has(name)) return false;
        chunks.push(bytes.subarray(start, offset));
        return true;
      },
    );
    chunks.push(bytes.subarray(offset));
    const table = Buffer.from(JSON.stringify(layout));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(table.length);
    return gzipSync(Buffer.concat([size, table, ...chunks]));
  }
  let development = false;
  return {
    name: 'wildwood-terrain',
    configureServer(server) {
      development = true;
      server.middlewares.use(devUrl, (_req, res) => {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(pack());
      });
    },
    resolveId(value) {
      if (value === id) return '\0' + id;
    },
    load(value) {
      if (value !== '\0' + id) return;
      this.addWatchFile(source);
      if (development) return 'export default ' + JSON.stringify(devUrl);
      const ref = this.emitFile({ type: 'asset', name: 'wildwood.bin', source: pack() });
      return 'export default import.meta.ROLLUP_FILE_URL_' + ref;
    },
  };
}
