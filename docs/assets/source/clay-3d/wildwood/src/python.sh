#!/bin/sh
set -e
PY="${BLENDER_PYTHON:-$(dirname "$B")/../Resources/5.2/python/bin/python3.13}"
exec "$PY" "$@"
