#!/bin/sh
# Rebuild the packed scene with the project's installed JS dependencies and Blender 5.2.
set -eu
cd "$(dirname "$0")"
T="$(cd .. && pwd)"
PREV="$T/input"
: "${P:?P must point to the Dino Park repository}"
: "${B:?B must point to the Blender 5.2 executable}"
export T P B PREV
mkdir -p ../model ../checks
sh build.sh
sh workshop.sh
sh qa.sh
python3 local-view.py
"$B" --background -t 3 ../model/Wildwood.blend --python-exit-code 1 --python "$PWD/verify-model.py" >../checks/native.log 2>&1
node pan-browser.cjs >../checks/browserdrag.log
node zoom-touch.cjs >../checks/gestures.log
