"""ForestGuard V2 transport. The CLI only drives SIM; no auto-arm, fallback or START."""
import argparse,base64,datetime as dt,decimal,http.client,json,logging,os,re,secrets,sqlite3,struct,sys,time
from pathlib import Path
from urllib.parse import urlsplit
SOURCES=['SIMULATED','WAV replay','Microphone']
STATES=['STARTED','ONGOING','ENDED','INTERRUPTED']
def percent(score):
    if type(score) not in (float,int) or not 0<=score<=1:raise ValueError('score')
    return int((decimal.Decimal(str(score))*100).quantize(decimal.Decimal(1),rounding=decimal.ROUND_HALF_UP))
def encode(row,eid):
    if not re.fullmatch('[a-fA-F0-9]{32}',row['id']) or not int(row['id'],16):raise ValueError('incident')
    if not re.fullmatch('[a-fA-F0-9]{16}',eid) or not int(eid,16):raise ValueError('delivery')
    stamp=dt.datetime.fromisoformat(row['updatedAt'].replace('Z','+00:00'))
    if not stamp.tzinfo or not 1<=stamp.timestamp()<2**32: raise ValueError('time')
    return struct.pack('>2sBBBB8sB16sI',b'FG',3,1,SOURCES.index(row['source'])+1,percent(row['score']),
                       bytes.fromhex(eid),STATES.index(row['status'])+1,bytes.fromhex(row['id']),int(stamp.timestamp()))
class Outbox:
    def __init__(self,path,mode="SIM"):
        self.db=sqlite3.connect(path)
        if mode not in ('SIM','REAL'):raise ValueError('mode')
        self.mode=mode
        self.db.execute('PRAGMA synchronous=FULL')
        self.db.execute('CREATE TABLE IF NOT EXISTS scope(mode TEXT PRIMARY KEY)')
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if not self.db.execute('SELECT mode FROM scope').fetchone():
                if mode=='REAL' and self.db.execute("SELECT 1 FROM sqlite_master WHERE name='q'").fetchone():raise ValueError('unscoped queue')
                self.db.execute('INSERT INTO scope VALUES (?)',(mode,))
            if self.db.execute('SELECT mode FROM scope').fetchone()[0]!=mode:raise ValueError('wrong queue mode')
        self.db.execute('CREATE TABLE IF NOT EXISTS q(k TEXT UNIQUE,id TEXT PRIMARY KEY,p BLOB,tries INTEGER DEFAULT 0,result TEXT)')
        # Each sender database has its own persistent 40-bit namespace. The high
        # bit separates newly allocated IDs from the original small counters.
        # Existing queued or delivered bytes and IDs remain exactly as stored.
        self.db.execute('CREATE TABLE IF NOT EXISTS allocator(namespace INTEGER NOT NULL, next_counter INTEGER NOT NULL)')
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            if not self.db.execute('SELECT 1 FROM allocator').fetchone():
                namespace=(1 << 39) | secrets.randbits(39)
                self.db.execute('INSERT INTO allocator VALUES (?, 1)',(namespace,))

    def allocate(self):
        namespace,counter=self.db.execute('SELECT namespace,next_counter FROM allocator').fetchone()
        if not 1 <= counter < (1 << 24):
            raise OverflowError('delivery ID namespace exhausted')
        eid=f'{(namespace << 24) | counter:016x}'
        self.db.execute('UPDATE allocator SET next_counter=next_counter+1')
        return eid

    def add(self,r):
        if r.get('deviceId')!='FG-01':raise ValueError('device')
        # Window index separates ongoing updates. A replay must carry the original identity.
        pos=r['windowEnd']
        if type(pos)!=int or pos<1:raise ValueError('window')
        key=f"{r['id'].lower()}:{r['status']}:{pos}"
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            prev=self.db.execute('SELECT id,p FROM q WHERE k=?',(key,)).fetchone()
            if prev:
                if encode(r,prev[0])!=prev[1]:raise ValueError('conflicting update')
                return prev[0]
            eid=self.allocate()
            self.db.execute('INSERT INTO q(k,id,p) VALUES (?,?,?)',(key,eid,encode(r,eid)))
            return eid
    def pending(self):
        return self.db.execute('SELECT id,p FROM q WHERE result IS NULL AND tries<3 ORDER BY id').fetchall()
    def reserve(self,eid):
        with self.db:
            return self.db.execute('UPDATE q SET tries=tries+1 WHERE id=? AND tries<3 AND result IS NULL',(eid,)).rowcount
    def stored(self,eid,mode):
        if mode!=self.mode:raise ValueError('mode')
        with self.db:self.db.execute('UPDATE q SET result=? WHERE id=? AND tries>0 AND result IS NULL',(mode+'_STORED',eid.lower()))
def post(base,packet):
    u=urlsplit(base)
    if u.scheme!='http' or u.hostname!='127.0.0.1' or not u.port or u.path not in ('','/') or u.username or u.query:raise ValueError('loopback only')
    c=http.client.HTTPConnection('127.0.0.1',u.port,timeout=5)
    try:
        c.request('POST','/api/sim/up',json.dumps(dict(fPort=42,data=base64.b64encode(packet).decode(),deviceInfo={'devEui':'0000000000000001'},rxInfo=[])),
                  {'Content-Type':'application/json','X-ForestGuard-Token':os.environ['FG_WEBHOOK_TOKEN']})
        response=c.getresponse()
        if response.status!=200:raise RuntimeError('Webhook '+str(response.status))
        result=json.loads(response.read())
        if result['transport']!='SIMULATION' or result['fPort']!=43 or result['ack']!='46470301'+packet[6:14].hex():raise ValueError('receipt')
        return result['ack']
    finally:c.close()
def handshake(port):
    requested=False
    port.write(b'HELLO\n')
    until=time.monotonic()+3
    while time.monotonic()<until:
        line=port.readline().strip()
        if not requested and line==b'SAFE,ForestGuard_Node_V2,2.0':
            requested=True
            port.write(b'SIM\n')
        elif line==b'SIM,ForestGuard_Node_V2,2.0':return
        elif line==b'SIM,READY':return
        elif line.startswith(b'REAL,'):raise RuntimeError('manual intervention required')
    raise TimeoutError('V2 SIM handshake')
def deliver(q,port,eid,p,base):
    if not q.reserve(eid):raise RuntimeError('retry limit')
    port.write(b'E,'+p.hex().encode()+b'\n')
    end=time.monotonic()+10
    sent=False
    while time.monotonic()<end:
        s=port.readline().decode('ascii').strip()
        if not s:continue
        logging.info('%s',s)
        if s in ('SIM,ERROR','SIM,BUSY') or not s.startswith('SIM,'):raise RuntimeError(s)
        if s.startswith('SIM,FRAME,'):
            if bytes.fromhex(s.split(',')[2])!=p:raise ValueError('frame mismatch')
            ack=post(base,p)
            port.write(b'A,'+ack.encode()+b'\n');sent=True
        if sent and s.lower()=='sim,app_stored,'+eid:
            receive_status(q,s,'SIM');return
    raise TimeoutError('delivery unknown')
def receive_status(q,line,mode):
    # Only parse the active transport namespace. Reject unsolicited and wrong-mode status.
    fields=line.strip().split(',')
    if len(fields)!=3 or mode!=q.mode or fields[0]!=mode:return False
    _,code,eid=fields
    if not re.fullmatch('[a-fA-F0-9]{16}',eid):return False
    eid=eid.lower()
    if not q.db.execute('SELECT 1 FROM q WHERE id=? AND tries>0 AND result IS NULL',(eid,)).fetchone():return False
    if code=='APP_STORED':q.stored(eid,mode)
    elif code not in ('TX_START','TX_COMPLETE','ACCEPTED','NET_ACK','NO_ACK','TIMEOUT','UNKNOWN','WAIT_ACK','DUP'):return False
    logging.info('%s %s %s',mode,code,eid)
    return True

def supervised_send(q,port):
    # Existing open, manually authorized V2 session only. Never reconnect or arm here.
    if q.mode!='REAL':raise ValueError('real queue required')
    port.write(b'STATUS\n')
    joined=False
    for _ in range(8):
        s=port.readline().strip()
        if s==b'REAL,JOINED':joined=True;break
        if s in (b'REAL,QUEUE,1',b'REAL,JOINING') or not s.startswith(b'REAL,'):break
    if not joined:raise RuntimeError('no authorized joined idle session')
    row=q.db.execute('SELECT id,p FROM q WHERE tries=0 AND result IS NULL ORDER BY id LIMIT 1').fetchone()
    if not row:return
    eid,p=row
    if not q.reserve(eid):raise RuntimeError('not pending')
    port.write(b'E,'+p.hex().encode()+b'\n')
    return eid

def usb(path):
    import serial
    if not path:
        options=list(Path('/dev/serial/by-id').glob('*'))
        if len(options)!=1: raise RuntimeError('supply approved V2 path')
        path=str(options[0])
    port=serial.Serial(path,115200,timeout=.3,write_timeout=2)
    time.sleep(2)
    port.reset_input_buffer()
    return port
def flush(q,opener,base):
    if q.mode!='SIM':raise ValueError('sim queue required')
    for attempt in range(3):
        rows=q.pending()
        if not rows:break
        try:
            with opener() as port:
                handshake(port)
                for eid,p in rows:deliver(q,port,eid,p,base)
            break
        except (OSError,TimeoutError,RuntimeError,ValueError) as e:
            logging.warning('UNKNOWN %s',e)
            if attempt<2:time.sleep(2**attempt)
    if q.db.execute('SELECT 1 FROM q WHERE result IS NULL').fetchone():raise RuntimeError('unknown delivery, inspect queue')
def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--db',required=True);ap.add_argument('--port')
    ap.add_argument('--endpoint',default='http://127.0.0.1:4219')
    ap.add_argument('--supervised-usb-sim',action='store_true',required=True)
    args=ap.parse_args()
    q=Outbox(args.db)
    push=lambda:flush(q,lambda:usb(args.port),args.endpoint)
    push()
    for line in sys.stdin:
        q.add(json.loads(line));push()
if __name__=='__main__':
    logging.basicConfig(level=logging.INFO)
    main()

