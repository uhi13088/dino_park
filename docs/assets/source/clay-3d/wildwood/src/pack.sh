set -eu
for source in world.bin bay.json mesh.cjs para-lod.cjs ../../para/model/Para-Detail.glb; do
 if [ ! -f mobile.bin ] || [ ! -f mobile.json ] || [ "$source" -nt mobile.bin ]; then
  node mesh.cjs
  break
 fi
done
node bundle.cjs
python3 pack.py
