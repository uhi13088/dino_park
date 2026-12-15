set -eu
"$B" --background --factory-startup -noaudio -t 4 --python-exit-code 1 --python "$PWD/workshop.py" >../checks/workshop.log 2>&1
