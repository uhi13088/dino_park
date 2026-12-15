import base64,gzip,os
from pathlib import Path
def zipfile(p):return base64.b64encode(gzip.compress(p.read_bytes(),compresslevel=4,mtime=0)).decode()
js=Path('bundle.js').read_text().replace('</script','<\\/script')
lic=next((Path(os.environ['P'])/'apps/client/node_modules/three').glob('LICENSE*')).read_text()
client=Path(os.environ['P'])/'apps/client'
park=client/'src/features/park'
css='\n'.join((park/k).read_text() for k in ['pages/ParkHud.css','components/ParkIslandOverview.css'])
island='data:image/webp;base64,'+base64.b64encode((client/'public/assets/environment/park-island-terrain.webp').read_bytes()).decode()
for name in ['react','react-dom','react-router-dom','react-router','scheduler']:
 path=next((client/'node_modules'/name).glob('LICENSE*'),None)
 if path:lic+='\n'+path.read_text()
lic+='\n'+(Path(os.environ['P'])/'node_modules/.pnpm/meshoptimizer@0.22.0/node_modules/meshoptimizer/LICENSE.md').read_text()
page=Path('template.html').read_text().replace('__CSS__',css).replace('__ISLAND__',island).replace('__META__',Path('mobile.json').read_text()).replace('__GEO__',zipfile(Path('mobile.bin'))).replace('__PARA__',zipfile(Path('../../para/model/Para-Detail.glb'))).replace('__JS__','/* '+lic+' */\n'+js)
for name in ['brine','prism','contact']:
 page=page.replace('__'+name.upper()+'__',zipfile(Path(name+'.bin')))
for name in ['relief','tooth','rockedge']:
 page=page.replace('__'+name.upper()+'__','data:image/png;base64,'+base64.b64encode(Path(name+'.png').read_bytes()).decode())
Path('../Crescent-Bay.html').write_text(page)
print(len(page))
