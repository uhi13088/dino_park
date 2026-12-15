from pathlib import Path
import os
s=Path('../Crescent-Bay.html').read_text()
start='<script type="module">'
assert s.count(start)==1
s=s.replace(start,'<script>if(!location.hash)location.hash="5"</script>'+start)
Path('../wildwood-3d.html').write_text(s)
