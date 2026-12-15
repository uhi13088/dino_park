set -eu
B="${B:-blender}"
cd "$(dirname "$0")"
mkdir -p ../checks ../model ../render ../park/png
"$B" -b --factory-startup -t 6 --python-exit-code 1 -P "$1".py > ../checks/"$1".log 2>&1 || { tail -26 ../checks/"$1".log; exit 1; }
tail -8 ../checks/"$1".log
