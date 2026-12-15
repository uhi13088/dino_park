import os,base64,json
from pathlib import Path
src=Path(__file__).parent.resolve()
root=src.parent
project=Path(os.environ['P'])
env=project/'apps/client/public/assets/environment'
data=json.loads((root/'park/atlas.json').read_text())
assets={k:root/'park'/v['file'] for k,v in data['clips'].items()}
assets.update(grass=env/'park-meadow.webp',oak=env/'woodland-oak.webp',rock=env/'woodland-rocks.webp')
images={k:base64.b64encode(p.read_bytes()).decode() for k,p in assets.items()}
html=(src/'park-template.html').read_text().replace('__ATLAS__',json.dumps(data)).replace('__ASSETS__',json.dumps(images))
(root/'Para-Park.html').write_text(html)
