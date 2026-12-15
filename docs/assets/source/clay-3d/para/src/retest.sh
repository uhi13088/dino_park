set -eu
cd "$(dirname "$0")"
export NODE_PATH="$P/apps/client/node_modules"
sh pack-viewer.sh
node proof.cjs > ../checks/proof.log 2>&1
tail -c 640 ../checks/proof.log
"$P"/node_modules/.pnpm/esbuild@0.27.2/node_modules/esbuild/bin/esbuild validation.js --bundle --minify --outfile=../checks/test.js
node validate.cjs > ../checks/validate.log 2>&1
tail -c 900 ../checks/validate.log
