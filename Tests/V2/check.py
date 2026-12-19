from pathlib import Path
import sys,os,tempfile,sqlite3,urllib.request,json,subprocess,logging
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'Simulation'))
from demo import tr,Mock,example
from local import service
logging.basicConfig(level=logging.INFO,format='SOFTWARE FIXTURE %(message)s')
def events(base):
 return json.load(urllib.request.urlopen(base+'/api/deliveries'))['events']
def rejects(fn):
 try:fn()
 except (ValueError,RuntimeError,ConnectionError):return
 raise AssertionError('expected rejection')
sys.path.insert(0,str(root/'Dashboard/tools'))
from pi_monitor import sustained_events
def track(scores):
 return list(sustained_events(dict(score=v,window_end_s=i+3) for i,v in enumerate(scores)))
rows=track([.75,0,.76,0,.8]+[.8]*10+[.1]*20)
assert [r['status'] for r in rows]==['STARTED','ONGOING','ONGOING','ENDED']
assert rows[0]['windowEnd']==7 and len(set(r['id'] for r in rows))==1
assert not track([.74]*10) and track([.9]*5)[-1]['status']=='INTERRUPTED'
print('PASS tracker voting, peak, 10s update, quiet close, interruption')
assert tr.percent(.945)==95 and tr.percent(0)==0 and tr.percent(1)==100
for v in [-1,1.01,float('nan'),True]:rejects(lambda:tr.percent(v))
r=example('STARTED')
for i in ['0'*16,'ff','G'*16]:rejects(lambda:tr.encode(r,i))
v=[{'hex':'4647010000000000000000000000','version':1},{'hex':'46470201015fffffffffffffffff','version':2}]
for i in ['000000000000007d','ffffffffffffffff']:
 packet=tr.encode(r,i)
 v.append(dict(hex=packet.hex(),version=3,ack='46470301'+i))
 with Mock() as m:
    tr.handshake(m)
    m.write(b'E,'+packet.hex().encode()+b'\n')
    assert any(x.strip().lower()==b'sim,frame,'+packet.hex().encode() for x in m.lines)
Path('Tests/V2/vectors.json').write_text(json.dumps(v,indent=2))
subprocess.run(['node','Tests/V2/codec.mjs'],check=True)
with tempfile.TemporaryDirectory() as td:
 state=Path(td)
 q=tr.Outbox(state/'sender.db')
 for i,s in enumerate(['STARTED','ONGOING','ENDED','STARTED','INTERRUPTED']):
    a=example(s,i);assert q.add(a)==q.add(a)
 assert len(q.pending())==5
 rejects(lambda:q.add(dict(r,score=.12)))
 q.db.close()
 real=tr.Outbox(state/'manual.db','REAL')
 first=real.add(r);real.reserve(first)
 assert not tr.receive_status(real,'SIM,APP_STORED,'+first,'REAL')
 assert tr.receive_status(real,'REAL,NET_ACK,'+first,'REAL')
 assert len(real.pending())==1
 assert tr.receive_status(real,'REAL,APP_STORED,'+first,'REAL')
 assert not real.pending()
 real.db.close()
 print('PASS synthetic status parsing, transport separation, network alone does not close row')
 q=tr.Outbox(state/'sender.db')
 eid,p=q.pending()[0]
 with service(state,4237) as base:
    # drop receipt after commit by disconnecting client
    tr.post(base,p)
    assert len(events(base))==1
    rejects(lambda:tr.post(base,tr.encode(dict(r,score=.52),eid)))
    rejects(lambda:tr.post(base,p[:-1]))
 with service(state,4237) as base:
    assert len(events(base))==1
    tr.flush(q,Mock,base)
    rows=events(base)
    assert len(rows)==5 and len(set(x['incidentId'] for x in rows))==2
    assert all(x['transport']=='SIMULATION' for x in rows)
    assert set(x['status'] for x in rows)==set(tr.STATES)
    print('PASS C++ mock to HTTP SQLite replay, restart, 5 updates, 2 incidents, conflict and invalid frame')
    lock=sqlite3.connect(state/'deliveries.sqlite');lock.execute('BEGIN IMMEDIATE')
    rejects(lambda:tr.post(base,tr.encode(r,'a'*16)))
    lock.rollback();lock.close()
    assert len(events(base))==5
    print('PASS write lock: no success on failed storage')
    q.add(dict(r,id='a'*32))
    class Broken(Mock):
        def write(self,data):
            if data.startswith(b'E,'):raise ConnectionError('simulated cable loss')
            super().write(data)
    attempts=[Broken,Mock]
    tr.flush(q,lambda:attempts.pop(0)(),base)
    assert len(events(base))==6
    key=q.add(dict(r,id='b'*32))
    assert [q.reserve(key) for _ in range(4)]==[1,1,1,0]
    print('PASS disconnect/reconnect, immutable retries and three-try cap')
 q.db.close()

