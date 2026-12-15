set -e
cd "$(dirname "$0")"
dir="${P:?Set P to the Dino Park project directory}"
NODE_PATH="$dir/apps/client/node_modules" "$dir"/node_modules/.pnpm/esbuild@0.27.2/node_modules/esbuild/bin/esbuild viewer.js --bundle --minify --outfile=viewer.min.js
python3 - "$dir" <<'PY'
from pathlib import Path
import sys,base64
out=Path('../Para-Studio.html')
lic=(Path(sys.argv[1])/'apps/client/node_modules/three/LICENSE').read_text()
s=Path('viewer-template.html').read_text().replace('__BINARY__',base64.b64encode(Path('../model/Para-Detail.glb').read_bytes()).decode()).replace('__STAGE__',base64.b64encode(Path('../checks/base.glb').read_bytes()).decode()).replace('__SCRIPT__','/* '+lic+' */'+Path('viewer.min.js').read_text())
out.write_text(s)
print(out.stat().st_size)
PY
