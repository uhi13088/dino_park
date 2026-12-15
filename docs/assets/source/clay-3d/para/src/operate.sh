set -eu
B="${B:-blender}"
cd "$(dirname "$0")"
mkdir -p ../checks ../model ../render ../park/png
"$B" -b ../model/Para-Master.blend -t "${3:-5}" --python-exit-code 1 -P "$1".py -- "$2" > ../checks/"$2".log 2>&1 || { tail -20 ../checks/"$2".log;exit 1; }
tail -6 ../checks/"$2".log
