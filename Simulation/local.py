"""Local-only test launcher. No hardware drivers."""
from pathlib import Path
import os,sys,secrets,subprocess,time,urllib.request,json,contextlib
root=Path(__file__).resolve().parents[1]
@contextlib.contextmanager
def service(state,port):
    state.mkdir(parents=True,exist_ok=True)
    os.environ['FG_WEBHOOK_TOKEN']=secrets.token_hex(24)
    env=dict(os.environ,FG_PORT=str(port),FG_LEDGER=str(state/'deliveries.sqlite'),FG_DATA_FILE=str(state/'legacy.json'),FG_ESIB_GATEWAY_ID='',FG_BENCH_FILE='',FG_DEVICE_EUI='0000000000000001')
    server=subprocess.Popen(['node','server/index.mjs'],env=env,cwd=root/'Dashboard')
    base='http://127.0.0.1:'+str(port)
    try:
        for i in range(30):
            time.sleep(.15)
            if server.poll()!=None:raise RuntimeError('service failed')
            try:
                if json.load(urllib.request.urlopen(base+'/api/deliveries',timeout=1))['enabled']:break
            except OSError:continue
        else:raise TimeoutError()
        yield base
    finally:
        if server.poll() is None:server.terminate()
        server.wait()
if __name__=='__main__':
    if '--level2-confirmed' in sys.argv:
        import argparse
        ap=argparse.ArgumentParser()
        ap.add_argument('--level2-confirmed',action='store_true',required=True)
        ap.add_argument('--port',required=True)
        ap.add_argument('--tracker',action='store_true')
        args=ap.parse_args()
        from demo import example,tr
        import logging
        logging.basicConfig(level=logging.INFO)
        state=root/'Simulation/usb-state'
        with service(state,4221) as usburl:
            q=tr.Outbox(state/'sender.sqlite')
            flush=lambda:tr.flush(q,lambda:tr.usb(args.port),usburl)
            flush()
            if args.tracker:
                for line in sys.stdin:
                    q.add(json.loads(line))
                    flush()
            else:
                for i,st in enumerate(['STARTED','ONGOING','ENDED','STARTED','INTERRUPTED']):
                    q.add(example(st,i))
                flush()
            print(usburl+'/#alerts',flush=True)
            while True:time.sleep(5)
    with service(root/'Simulation/state',4219) as url:
        subprocess.run([sys.executable,'-B','Simulation/demo.py'],cwd=root,check=True)
        if '--wav' in sys.argv:
            model=root/'AI_Model/ForestGuard_AI_Model'
            env=dict(os.environ,PYTHONPATH=os.pathsep.join(map(str,[root/'.local/audio',model])))
            events=subprocess.check_output([sys.executable,'-B',root/'Dashboard/tools/pi_monitor.py','--wav',model/'samples/C2_chainsaw_Rcfed2b18.wav'],env=env)
            if not events:raise RuntimeError('no incident')
            subprocess.run([sys.executable,'-B','Simulation/demo.py','--tracker'],input=events,cwd=root,check=True)
        print(url+'/#alerts',flush=True)
        try:
            while True:time.sleep(10)
        except KeyboardInterrupt:pass
