set -eu
"$B" --background --factory-startup -noaudio -t 4 --python-exit-code 1 --python "$PWD/bake.py" >../checks/bake.log 2>&1
