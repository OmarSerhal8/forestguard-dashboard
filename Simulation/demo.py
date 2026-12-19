"""No USB or RF. Uses the actual sketch parser compiled against a fake HAL."""
from pathlib import Path
import os,sys,subprocess,json,datetime as dt,logging
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'Raspberry_Pi'))
import transport as tr
class Mock:
 def __init__(self):
    env=os.environ.copy()
    env['PATH']=str(Path.home()/'Downloads/quartus/bin64/cygwin/bin')+os.pathsep+env['PATH']
    self.proc=subprocess.Popen([root/'.local/mock.exe'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,env=env)
    self.lines=[]
 def write(self,b):
    self.proc.stdin.write(b);self.proc.stdin.flush()
    while True:
        s=self.proc.stdout.readline()
        if not s:raise ConnectionError()
        if s.strip()==b'.':break
        self.lines.append(s)
 def readline(self):return self.lines.pop(0) if self.lines else b''
 def __enter__(self):return self
 def __exit__(self,*_):
    self.proc.stdin.close();self.proc.wait(timeout=5);self.proc.stdout.close()
def example(status,i=0):
 return dict(id='00112233445566778899aabbccddeeff' if i<3 else '112233445566778899aabbccddeeff00',
   deviceId='FG-01',source='SIMULATED',score=[.945,.972,.972,.88,.88][i],
   status=status,windowEnd=[7,307,337,7,9][i],
   updatedAt=dt.datetime.fromtimestamp(1700000000+[0,300,330,500,502][i],dt.timezone.utc).isoformat())
if __name__=='__main__':
 logging.basicConfig(level=logging.INFO)
 state=root/'Simulation/state';state.mkdir(exist_ok=True)
 q=tr.Outbox(state/('wav.sqlite' if '--tracker' in sys.argv else 'events.sqlite'))
 if '--tracker' in sys.argv:
    # Distinct demo ID partition when using a separate queue.
    q.db.execute("INSERT OR IGNORE INTO q VALUES ('reserved','1000000000000000',X'',0,'RESERVED')")
    q.db.commit()
    for s in sys.stdin:q.add(json.loads(s))
 else:
    for i,status in enumerate(['STARTED','ONGOING','ENDED','STARTED','INTERRUPTED']):q.add(example(status,i))
 tr.flush(q,Mock,'http://127.0.0.1:4219')
 print(q.db.execute('select result,count(*) from q group by result').fetchall())

