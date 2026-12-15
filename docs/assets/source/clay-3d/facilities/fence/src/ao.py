import numpy as np, subprocess
from pathlib import Path
for name in ('pier','corner','span','return','sprig','daisies'):
 m=np.load(name+'.npz')
 v,n,c,f=[m[x] for x in 'vncf']
 ao=np.frombuffer(subprocess.check_output(['./light',str(len(v)),str(len(f))],input=v.tobytes()+n.tobytes()+f.tobytes()),np.float32)
 assert len(v)==len(ao)
 np.save(name+'.npy',ao)
 print(name,len(f),np.percentile(ao,[1,50,99]),flush=True)
