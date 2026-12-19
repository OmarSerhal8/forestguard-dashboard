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
"$model/.venv/bin/python" -u "$state/pi_monitor.py" __ARGS__ |
  "$serial_python" -u "$state/transport.py" --db "$state/sender.sqlite" --port "$serial_path" --endpoint http://127.0.0.1:14219 --supervised-usb-sim
