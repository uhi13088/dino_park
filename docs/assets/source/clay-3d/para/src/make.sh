set -eu
B="${B:-blender}"
cd "$(dirname "$0")"
sh b.sh build
"$B" -b ../model/Para-Master.blend -t 4 --python-exit-code 1 -P verify.py > ../checks/verify.log 2>&1 || { tail -26 ../checks/verify.log;exit 1; }
tail -11 ../checks/verify.log
