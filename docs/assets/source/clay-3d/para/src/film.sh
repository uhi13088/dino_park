set -eu
cd "$(dirname "$0")"
mkdir -p ../checks ../render
dir="$P";export NODE_PATH="$dir/apps/client/node_modules"
python3 - <<'PY'
from pathlib import Path
p=Path('viewer.js');v=p.read_text().replace('draw(performance.now());',"""
window.film=(name,f,az,el,z,cx,cy)=>{
 if(!act || act.getClip().name!==name)change(name);
 playing=false;transition=0;tm=f/24;
 const a=radians(az),b=radians(el);
 camera.zoom=z;offset=0;controls.target.set(cx,cy,0);
 camera.position.set(25*Math.cos(b)*Math.sin(a)+cx,25*Math.sin(b)+cy,25*Math.cos(b)*Math.cos(a));camera.updateProjectionMatrix();controls.update();dirty=true;
 draw(performance.now());
 return canvas.toDataURL('image/jpeg',.95).split(',')[1];
};
draw(performance.now());""").replace('requestAnimationFrame(draw);','').replace('const w=stage.clientWidth,h=stage.clientHeight','const w=1000,h=820').replace('Math.max(12.9,12.23*ratio)','14.05').replace('renderer.toneMapping=T.NeutralToneMapping','renderer.setClearColor(0xf4f1df,1);renderer.toneMapping=T.NeutralToneMapping')
Path('../checks/take.js').write_text(v)
PY
"$dir"/node_modules/.pnpm/esbuild@0.27.2/node_modules/esbuild/bin/esbuild ../checks/take.js --bundle --minify --outfile=../checks/take.min.js
python3 - <<'PY'
from pathlib import Path
s=Path('../Para-Studio.html').read_text();s=s[:s.rindex('<script>')+8]+Path('../checks/take.min.js').read_text()+'</script></body></html>'
Path('../checks/take.html').write_text(s)
PY
node film.cjs
ffmpeg -hide_banner -loglevel error -y -framerate 24 -i ../checks/cut/%04d.jpg -frames:v 472 -c:v libx264 -preset medium -pix_fmt yuv420p -crf 17 -movflags +faststart ../render/Para-01.mp4
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,duration,nb_frames -of csv ../render/Para-01.mp4
