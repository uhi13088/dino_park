from pathlib import Path
def run(n):
 f=Path(__file__).with_name(n+'.py')
 exec(compile(f.read_text(),str(f),'exec'),globals())
run('sculpt')
run('body')
run('studio')
run('rig')
run('motion')
run('deliver')
