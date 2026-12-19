set -euo pipefail
umask 077
state="$HOME/.local/share/forestguard-shared-v2"
model="$HOME/ForestGuard_AI_Model"
mkdir -p "$state"
exec 9>"$state/monitor.lock"
flock -n 9 || { echo 'A shared integration monitor is already running' >&2; exit 2; }
printf '%s' '__MONITOR__' | base64 -d > "$state/pi_monitor.py"
printf '%s' '__TRANSPORT__' | base64 -d > "$state/transport.py"
serial_path=/dev/serial/by-id/usb-1a86_USB_Serial-if00-port0
test -e "$serial_path"
if command -v fuser >/dev/null && fuser "$serial_path" >/dev/null 2>&1; then
  echo 'Arduino serial port already in use; close previous monitor' >&2
  exit 2
fi
serial_python="$HOME/fg-v2-manual/.serial-env/bin/python"
if ! test -x "$serial_python"; then serial_python=python3; fi
"$serial_python" -c 'import serial'
export FG_WEBHOOK_TOKEN='__TOKEN__'
export PYTHONPATH="$model"
cd "$model"
# One best-effort location report per launch; inference proceeds if networking fails.
"$serial_python" - <<'PY'
import json, os, urllib.request
location = dict(name='Mansourieh',lat=33.861,lon=35.557,source='MOCK')
try:
    with urllib.request.urlopen('https://ipwho.is/',timeout=5) as result:
        data=json.load(result)
    if data.get('success') and data.get('country_code')=='LB':
        location=dict(name=data['city'] or 'Lebanon',lat=float(data['latitude']),lon=float(data['longitude']),source='IP_APPROXIMATE')
except Exception:
    pass
try:
    request=urllib.request.Request('http://127.0.0.1:14219/api/device-location',data=json.dumps(location).encode(),headers={'Content-Type':'application/json','X-ForestGuard-Token':os.environ['FG_WEBHOOK_TOKEN']})
    with urllib.request.urlopen(request,timeout=5) as result:
        print('Location reported: '+location['name'],flush=True)
except Exception as error:
    print('Location report unavailable: '+str(error),flush=True)
PY
"$model/.venv/bin/python" -u "$state/pi_monitor.py" __ARGS__ |
  "$serial_python" -u "$state/transport.py" --db "$state/sender.sqlite" --port "$serial_path" --endpoint http://127.0.0.1:14219 --supervised-usb-sim
