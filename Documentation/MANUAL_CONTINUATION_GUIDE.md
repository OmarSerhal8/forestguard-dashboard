# ForestGuard AI | دليل الاستكمال اليدوي | 2026-12-19
آخر نقطة توقّف قبل رفع V2. هيدا دليل للمستقبل، ما تنفّذ الأقسام دفعة وحدة. خُد موافقة منفصلة لكل كتابة firmware، توصيل، تغيير Pi، تسجيل صوت أو تجربة RF. ما تبعت أسرار أو binaries أو logs خاصة لـ ChatGPT. النسخة المشتركة للمراجعة فقط.

## 1 — الوضع والمسارات
Windows PowerShell 7. المسار الأصلي $HOME\Desktop\ForestGuard_AI على اللابتوب. افتح كل جلسة Windows بهالأسطر.
~~~powershell
$root = "$HOME\Desktop\ForestGuard_AI"
Set-Location -LiteralPath $root
$cli = "$env:LOCALAPPDATA\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe"
$cfg = "$root\Arduino\Tools\cli.yaml"
$hex = "$root\.local\preupload_96\ForestGuard_Node_V2.ino.hex"
$expected = '6F6AC5431809BDA36206B41D7CAAC6ACFD2986F2CDA8AE7E2B200CEEFA4C6093'
~~~
كل مسار نسبي تحت هالجذر إلا إذا مذكور غير هيك. $HOME هو مجلّد المستخدم. Desktop فيه ForestGuard_Recovery_20261219.zip وForestGuard_V2_Recovery_20261219.zip خاصّين. استرجاع بمكان جديد فقط، الأصل ثم V2 فوق جذر المشروع المسترجع. نفس القرص، ما عندك ضمان ضدّ تلف القرص. TEAM_HANDOFF القديم مش الحزمة المنقّحة.
- Option A خلصت. 9 نسخ بالسلّة، 86,121,392 bytes، 41,016 بصمة مطابقة، B بقيت. آخر تدقيق شمل 2770 و227 ملف بالأرشيفين.
- Dashboard/ هو Git integration-v2-simulated عند aeb014579e5bebfc2e7e5366317db5e4a7fe1ebf مع تعديلات محلية مهمّة. ما تعمل reset أو clean. Dashboard/server/{index,deliveries}.mjs وDashboard/src/dashboard.{html,ts} وDashboard/dist. الواجهة مش بمجلّد Backend. Dashboard/tools/pi_monitor.py هو المنتج. Raspberry_Pi/transport.py هو الناقل. LoRaWAN/forestguard.js هو decoder. Simulation/{local,demo}.py و.local/mock.exe للمحاكاة.
- Arduino/ForestGuard_LinkTest/ForestGuard_LinkTest.ino وdevice_secrets.h الخاص بنفس المجلّد. Arduino/ForestGuard_Node_V2/ForestGuard_Node_V2.ino وnode.h وnonce_store.h. Arduino/Build للأصل. Backup/Uno_20261219/installed.bin قراءة خاصة كاملة، IDE-reference.hex وCLI-reference.hex للمقارنة. Documentation/Uno_Flash_20261219.md. آخر قراءة طابقت أول 24574 byte من IDE مع بقايا بعد البرنامج. اللوحة بعدا V1 حسب آخر دليل.
- AI_Model/ForestGuard_AI_Model.zip وAI_Model/ForestGuard_AI_Model/ وinstalled.txt وremote.sha256. 47/47 ملفات مصدر وموديل مطابقة للـ Pi وقت النسخ. Windows self-test 5/5، Node 24/24، Chrome 12/12، ستّ مقارنات FG3، آخر API فيه 8 أحداث بينها 96%. Documentation/V2/ للأدلّة الخاصة. Tests/V2/{vectors.json,codec.mjs,host.cpp,check.py,build.ps1,native.ps1}. التقرير القديم فيه 7 أحداث قبل إضافة الثامن. هالدليل أحدث من PROJECT_STATE التاريخي.
- اللي نجح هو software وWAV حقيقي عـ Windows مع نقل وهمي. USB V2، stack تحت الضغط، Pi tracker، INMP441، D4، nonce الحالي، بوّابة الجامعة والـ downlink الحقيقي بعدن بلا إثبات. ما في publisher حقيقي. ضياع العملية ممكن يترك حادثة مفتوحة. ما تعتبر خريطة العرض أو CSV إثبات.

## 2 — رفع مستقبلي بإشرافك فقط
افصل التغذية قبل فكّ الدرع، خلّي Uno وحده، D4 مفتوح، سكّر أي Monitor أو bridge. راجع سجلّ nonce المستقل ونسخة V1 قبل الكتابة. افحص هوية اللوحة بفصل USB وإعادة توصيله ومقارنة اللائحة. COM5 وCH340 تاريخيين، ممكن CLI يقول Unknown. ما تخمّن المنفذ.
~~~powershell
& $cli version
& $cli board list --config-file $cfg
Get-CimInstance Win32_SerialPort | Select-Object DeviceID,Name
$port = Read-Host 'Confirmed Uno port e.g. COM5'
if ($port -notmatch '^COM[0-9]+$' -or $port -notin [IO.Ports.SerialPort]::GetPortNames()) {throw 'Port not found'}
if ((Get-FileHash -LiteralPath $hex -Algorithm SHA256).Hash -ne $expected) {throw 'STOP hash mismatch'}
Get-Item $hex, "$root\Backup\Uno_20261219\IDE-reference.hex"
~~~
Arduino IDE 2.3.4، CLI 1.1.1، arduino:avr:uno core 1.8.6، LMIC 4.1.1 خاص .local/lib/ForestGuard_LMIC مع TXCONF_ATTEMPTS=2. التجميع نجح، 25950/32256 Flash، 1176/2048 SRAM، باقي 872 مش ضمان للـ stack. تقدير مباشر 152 + ISR 19 غير شامل. تنبيه pinmap محلول بتعريف صريح. ما تعيد البناء من IDE. أداة الرفع تحت Arduino/Tools/data/packages/arduino/tools/avrdude/6.3.0-arduino17/bin/avrdude.exe. وصفة USB bootloader فيها -D وflash فقط. ما تستعمل ISP أو chip erase أو burn bootloader أو EEPROM/fuse write أو with_bootloader.
بعد إذن الرفع وحده، بنفس الجلسة، نفّذ مرة واحدة. هيدا بيستبدل البرنامج الحالي.
~~~powershell
if (!(Test-Path $cli) -or !(Test-Path $cfg) -or (Get-FileHash $hex).Hash -ne $expected -or $port -notin [IO.Ports.SerialPort]::GetPortNames()) {throw 'STOP'}
& $cli upload --config-file $cfg --fqbn arduino:avr:uno --port $port --input-file $hex --verify --verbose
if ($LASTEXITCODE -ne 0) {throw 'Upload failed, stop'}
~~~
متوقّع exit 0 وكتابة وتحقّق flash من avrdude مثل bytes of flash verified. راجع النص محلياً. عند الخطأ وقّف، تأكّد من USB data ومنفذ وهوية اللوحة (ATmega328P signature 0x1e950f). ما تتجاوز mismatch. ما تفترض أي firmware شغّال بعد فشل. 
Rollback بإذن جديد فقط وبلا درع. تأكّد من المرجع الخاص المطابق لقراءة V1 ومن عدم وجود عناوين bootloader. ما ترفع installed.bin ولا تستعيد EEPROM. بعد مراجعة المرجع والموافقة نفّذ هالأمر بدل V2.
~~~powershell
$v1="$root\Backup\Uno_20261219\IDE-reference.hex"
& $cli upload --config-file $cfg --fqbn arduino:avr:uno --port $port --input-file $v1 --verify --verbose
if ($LASTEXITCODE -ne 0) {throw 'Stop and inspect'}
~~~
V1 متوقّع READY_NO_RF. ما تبعت START أبداً. الرجوع للبرنامج ما بيرجّع تاريخ nonce.

## 3 — أول USB بعد إذن منفصل
Arduino IDE Serial Monitor على المنفذ المؤكّد، 115200 8N1 بلا flow control، Newline. فتح المنفذ ممكن يعمل reset. استنى ثانيتين. توقّع SAFE,ForestGuard_Node_V2,2.0. إذا فاتتك الرسالة جرّب HELLO فقط. إذا V1 أو جواب غير متوقّع وقّف. ما في أمر SAFE أو SIMULATION. STOP بيرجعك SAFE. الحروف كبيرة، ASCII وسطر LF أو CRLF، أقصى 80 حرف، السطر خلال أقل من ثانية. بلا مسافات.
~~~text
HELLO
STATUS
PING
SIM
E,464703010160000000000000000601808b2bdfc538483abe7105af7aa5e80c6b269476
A,464703010000000000000006
STOP
~~~
اكتب سطر سطر. مع الدرع مفصول، الردود المتوقّعة بالترتيب
~~~text
SAFE,ForestGuard_Node_V2,2.0
SAFE,RADIO_FAIL
SAFE,QUEUE,0
SAFE,NO_JOIN
SAFE,PONG
SIM,READY
SIM,ACCEPTED,0000000000000006
SIM,FRAME,464703010160000000000000000601808B2BDFC538483ABE7105AF7AA5E80C6B269476
SIM,TX_COMPLETE,0000000000000006
SIM,NET_ACK,0000000000000006
SIM,APP_STORED,0000000000000006
SAFE,STOPPED
~~~
A هون حقن يدوي وهمي فقط، ما بيخزّن شي. لاختبار المهلة ارجع SIM ثم E بلا A. STATUS بيظهر SIM,WAIT_ACK,0000000000000006. بعد 300 ثانية توقّع SIM,TIMEOUT,0000000000000006 ثم SIM,UNKNOWN,0000000000000006. بعدها STOP. SIM ما بيشغّل LMIC ولا بيكتب EEPROM، الإقلاع بيفحص SPI. STATUS ممكن يبيّن RADIO_OK أو QUEUE,1 أو JOINING أو JOINED حسب الوضع. DUP للتكرار، BUSY إذا مش جاهز، ERROR للرسالة الغلط. أوامر ARM وREAL محصورة بقسم الجامعة.
بديل PowerShell بعد تحديد $port وإغلاق Monitor. سطر فاضي للخروج.
~~~powershell
$s=[IO.Ports.SerialPort]::new($port,115200,'None',8,'One')
$s.DtrEnable=$true
try {
 $s.Open()
 Start-Sleep 2
 $s.ReadExisting()
 while ($true) {
  $c=Read-Host 'SIM only'
  if (!$c) {break}
  if ($c -cmatch '^(HELLO|STATUS|PING|SIM|STOP|E,[0-9a-fA-F]{70}|A,[0-9a-fA-F]{24})$') {$s.WriteLine($c)}
  Start-Sleep -Milliseconds 350
  $s.ReadExisting()
 }
} finally {$s.Dispose()}
~~~
## 4 — Dashboard محلي بلا USB
PowerShell 7 من الجذر. Node 24.22.3 وPython 3.12، build جاهز. جرّب القراءة أولاً.
~~~powershell
Invoke-RestMethod http://127.0.0.1:4219/api/deliveries | Select-Object enabled
~~~
إذا شغّال افتح http://127.0.0.1:4219/#alerts . إذا متوقّف شغّل بكونسول خاص
~~~powershell
python -B Simulation/local.py
~~~
Ctrl+C بنفس الكونسول للإيقاف ثم نفس الأمر لإعادة التشغيل. ما تسكّر عمليات مجهولة. إذا المنفذ مشغول افحص Get-NetTCPConnection -LocalPort 4219. بدل الأمر السابق فيك تستعمل python -B Simulation/local.py --wav لتشغيل عيّنة حقيقية جديدة مع النقل الوهمي. التشغيل العادي بيجرّب 5 fixtures ثابتة، المكتمل ما بينعاد. WAV بيفتح UUID جديد. ما تمسح state.
من كونسول تاني
~~~powershell
(Invoke-RestMethod http://127.0.0.1:4219/api/deliveries).events | Format-Table eventId,incidentId,status,confidence,source,transport,received
python -B -c "import sqlite3 as s; print(s.connect('file:Simulation/state/deliveries.sqlite?mode=ro',uri=True).execute('select record from deliveries order by rowid desc limit 5').fetchall())"
~~~
SQLite deliveries.sqlite، q ضمن events.sqlite وwav.sqlite. API آخر 500. source هو أصل الصوت، transport هو طريق التوصيل. حتى Microphone مع SIMULATION ما بيثبت RF. WAV replay وقت المعالجة. legacy.json مفصول.
لحادثة جديدة وتحديثاتها بلا عتاد، من الجذر. هيدا استدعاء يدوي للدوال الحالية، مش ملف جديد. نفس الـ token العشوائي مطلوب للسيرفر والعميل. استعمل خدمة مؤقتة 4239 على نفس SQLite، خلّي 4219 شغّال للعرض، وما تشغّل مرسل تاني بنفس الوقت. بيضيف 3 صفوف، تكرار أول صف ما لازم يزيد العدد. لإرسال حدث واحد فقط استبدل اللائحة بـ [('STARTED',7)]. التوقيت هون اصطناعي والنوافذ متسارعة.
~~~powershell
@'
import sys,uuid,logging,datetime as dt,sqlite3
sys.path.insert(0,'Simulation')
from local import root,service
from demo import Mock,tr,example
logging.basicConfig(level=logging.INFO)
s=root/'Simulation/state'
q=tr.Outbox(s/'events.sqlite')
assert not q.db.execute('select 1 from q where result is null').fetchone()
uid=uuid.uuid4().hex
now=dt.datetime.now(dt.timezone.utc)
with service(s,4239) as base:
 for status,end in [('STARTED',7),('ONGOING',307),('ENDED',337)]:
  row=dict(example(status),id=uid,score=.96,windowEnd=end,updatedAt=now.isoformat())
  eid=q.add(row)
  assert q.add(row)==eid
  print(row,eid,tr.encode(row,eid).hex())
  tr.flush(q,Mock,base)
  print(q.db.execute('select id,tries,result from q where id=?',(eid,)).fetchone())
'@ | python -B -
~~~
توقّع SIM_STORED لكل تحديث، نفس incidentId وeventId مختلف. تكرار q.add بيفحص dedup المرسل. لاختبار تكرار backend بلا مساس بالداتا نفّذ node Tests/V2/codec.mjs بذاكرة مؤقتة. ما تبعت request من جلسة بلا token. 

## 5 — Arduino حقيقي، نقل SIM فقط، بعد اجتياز القسم 3
خلّي الدرع مفصول وD4 مفتوح طوال الفحص. سكّر كل مالكي المنفذ وحدّد $port مجدداً. افحص أي pending قديم أولاً لأنّ التشغيل بيعمل flush تلقائي. من جذر Windows
~~~powershell
$env:PYTHONPATH="$root\.local\deps"
python -B -c "import serial; print(serial.__version__)"
python -B Simulation/local.py --level2-confirmed --port $port
~~~
pyserial 3.5. أوّل تشغيل نظيف بيتوقّع 5 تحديثات لحدثين. http://127.0.0.1:4221/#alerts منفصل عن 4219. الجهاز بيعيد التشغيل، adapter بينتظر ثانيتين وبيفرغ input وبيعمل HELLO ثم SIM. بيقارن FRAME، بيبعت POST /api/sim/up، بيتحقّق HTTP 200 وFPort 43 والـ ID، بيرجع A، وبينتظر SIM,APP_STORED. NET_ACK هون مولّد محلياً. توقّع تسلسل القسم 3. من كونسول ثاني
~~~powershell
(Invoke-RestMethod http://127.0.0.1:4221/api/deliveries).events
python -B -c "import sqlite3 as s; print(s.connect('file:Simulation/usb-state/sender.sqlite?mode=ro',uri=True).execute('select id,tries,result from q').fetchall())"
~~~
الـ ledger هو Simulation/usb-state/deliveries.sqlite. قارن كل ID وSIM_STORED والوقت. إعادة التشغيل ممكن ما ترسل شي إذا fixtures مكتملة. Ctrl+C قبل تبديل الوضع. --tracker بيقرأ JSON سطر سطر وبيفتح المنفذ عند إرسال دفعة، ممكن يعمل reset بكل تحديث. افحص ledger حتى لو الجهاز أعاد التشغيل.

## 6 — Raspberry Pi 5 | مراحل مستقبلية
Pi OS Trixie 64-bit aarch64، Python 3.13.5، SSH كان شغّال. PowerShell
~~~powershell
ssh forestguard@forestguard.local
~~~
Pi Bash، مسارات من نسخة SSH، تأكّد قبل التشغيل. ما تعيد التثبيت.
~~~bash
cd /home/forestguard/ForestGuard_AI_Model || exit
source .venv/bin/activate
python -V
ls -l models/panns_fp32.onnx ~/ForestGuard_AI_Model.zip
python -B self_test.py
python -B test_wav.py samples/C1_chainsaw_R0cda378f.wav
python -B test_wav.py samples/E1_forest_control_Rd11e531c.wav
~~~
توقّع 5/5 إذا البيئة مطابقة. .venv كانت موجودة، onnxruntime 1.32.0 وsounddevice 0.5.1. ما تنقل Windows wheels. بعد موافقة نقل ملفات جديدة فقط، PowerShell بالجذر. إذا المجلّد موجود توقّف وراجعه.
~~~powershell
ssh forestguard@forestguard.local 'mkdir -m 700 ~/fg-v2-manual'
if ($LASTEXITCODE -ne 0) {throw 'Stop'}
scp Raspberry_Pi/transport.py Dashboard/tools/pi_monitor.py forestguard@forestguard.local:fg-v2-manual/
~~~
Pi Bash بعد النقل
~~~bash
cd ~/ForestGuard_AI_Model
source .venv/bin/activate
export PYTHONPATH="$PWD"
python -B ~/fg-v2-manual/pi_monitor.py --wav samples/C2_chainsaw_Rcfed2b18.wav
~~~
لازم stdout فيه JSON فقط عند حصول حادثة. لتجربة Pi → Uno عاللابتوب → backend محلي، بعد موافقة USB، الدرع مفصول. أوقف 4221 السابق. من PowerShell بعد تحديد $port، شغّل هالأنبوب من الجذر. بيستعمل نفس launcher وtoken وبيرجع يعرض 4221 بعد انتهاء الدفق. SSH stderr مفصول. هالتركيب مقترح من واجهات الكود وما تجرّب عالعتاد.
~~~powershell
$env:PYTHONPATH="$root\.local\deps"
ssh forestguard@forestguard.local 'cd ~/ForestGuard_AI_Model && PYTHONPATH=$PWD .venv/bin/python -B ~/fg-v2-manual/pi_monitor.py --wav samples/C2_chainsaw_Rcfed2b18.wav' | python -B Simulation/local.py --level2-confirmed --port $port --tracker
~~~
إذا بدّك Uno على Pi نفسه، انقل USB بعد إيقاف البرامج وفصل التغذية. بعد الموافقة، pyserial وحده إضافي للناقل، استعمل بيئة منفصلة جديدة. Bash
~~~bash
cd ~/fg-v2-manual
python3 -m venv .serial-env
.serial-env/bin/python -m pip install pyserial==3.5
ls -l /dev/serial/by-id/
lsusb
id
.serial-env/bin/python -m serial.tools.list_ports -v
~~~
إذا ما في صلاحية راجع dialout مع المسؤول، ما تستعمل sudo للتطبيق. USB path بعد مقارنة الفصل والتوصيل. الـ CLI بيقبل loopback فقط وبيحتاج FG_WEBHOOK_TOKEN بنفس بيئة السيرفر. local.py ما بيصدّر token لجلسة تانية. حل مستقبلي لجلسة مستقلة بإذن، بلا كشف token. Windows من الجذر، افحص إنّ 4240 فاضي. هالاستدعاء بيشغّل service وSSH reverse tunnel، وبيمرّر token بالـ stdin بعد التأكّد من SSH host key. ما تطبع السر ولا تستخدم transcript. شغّل فقط بعد مراجعة هوية USB الوحيدة على Pi، مسار --port اختياري إذا by-id فيه عنصر واحد. مستقل عن 4219 و4221.
~~~powershell
@'
import sys,os,subprocess
sys.path.insert(0,'Simulation')
from local import root,service
remote="""set -eo pipefail
read -r FG_WEBHOOK_TOKEN
export FG_WEBHOOK_TOKEN
cd ~/ForestGuard_AI_Model
PYTHONPATH=$PWD .venv/bin/python -B ~/fg-v2-manual/pi_monitor.py --wav samples/C2_chainsaw_Rcfed2b18.wav | ~/fg-v2-manual/.serial-env/bin/python -B ~/fg-v2-manual/transport.py --db ~/fg-v2-manual/pi-sim.sqlite --supervised-usb-sim --endpoint http://127.0.0.1:4240
"""
with service(root/'Simulation/pi-state',4240):
 subprocess.run(['ssh','-T','-o','ExitOnForwardFailure=yes','-R','127.0.0.1:4240:127.0.0.1:4240','forestguard@forestguard.local',"bash -c '"+remote+"'"],input=os.environ['FG_WEBHOOK_TOKEN']+'\n',text=True,check=True)
 input('Inspect http://127.0.0.1:4240/#alerts then Enter')
'@ | python -B -
~~~
هيدا مثال تنسيق يدوي غير مجرّب، مش launcher جاهز. بدّه SSH موثوق بيدعم forwarding، وملفات pi-state وpi-sim.sqlite لازم يضلّوا زوج. ما في إعادة اتصال تلقائية للوضع الحقيقي. إذا تعذّر الربط اعتمد مسار Uno عاللابتوب. 
## 7 — INMP441 | اقتراح غير مجرّب على Pi 5
مش USB. افصل التغذية وتحقّق من تسمية breakout واتجاه header. VDD إلى pin 1 (3.3V فقط)، GND إلى 6، SCK/BCLK إلى 12 GPIO18، WS/LRCLK إلى 35 GPIO19، SD إلى 38 GPIO20 DIN، L/R إلى GND لليسار أو 3.3V لليمين. ما تترك L/R عايم. راجع [مرجع التوصيل](https://newbiely.com/tutorials/raspberry-pi/raspberry-pi-inmp441-microphone) و[قائمة overlays](https://github.com/raspberrypi/firmware/blob/master/boot/overlays/README). ما في إعداد مثبت لهالـ kernel.
Pi Bash أولاً
~~~bash
uname -r
grep -nEi 'i2s|audio|soundcard' /boot/firmware/config.txt
dtoverlay -h googlevoicehat-soundcard
arecord -l
arecord -L
~~~
بدّك I²S وASoC capture driver وALSA وPortAudio. إذا overlay غايب أو مش متوافق مع Pi 5 أو في تعارض، وقف. بعد إذن تغيير النظام وتأكيد التوافق فقط، اعمل backup وراجع config يدوياً. إعداد تجربة محتمل تحت [all] مرة واحدة، مش وصفة مضمونة.
~~~bash
sudo cp -n /boot/firmware/config.txt /boot/firmware/config.txt.fg-before
sudoedit /boot/firmware/config.txt
~~~
~~~ini
dtparam=i2s=on
dtoverlay=googlevoicehat-soundcard
~~~
بعد موافقة reboot، sudo reboot ثم SSH. إذا فشل شيل فقط الإضافات اللي عملتها وراجع الفرق مع النسخة. عند نقص الأدوات فقط وبموافقة sudo apt install alsa-utils libportaudio2 . سجّل صوت اختبار بلا محادثات بإذن. اختَر CARD,DEVICE من arecord -l. 48k stereo S32_LE فرضية، افحص القيم المدعومة قبل اعتمادها.
~~~bash
arecord -l
read -rp 'ALSA CARD,DEVICE e.g. 2,0: ' DEV
arecord -D "hw:$DEV" --dump-hw-params -d 1 -f S32_LE -c 2 -r 48000 /dev/null
cd ~/ForestGuard_AI_Model
source .venv/bin/activate
W=$(mktemp -d)
export W
arecord -D "hw:$DEV" -d 6 -f S32_LE -c 2 -r 48000 "$W/test.wav"
python - <<'PY'
import os,soundfile as sf,numpy as np
from scipy.signal import resample_poly
p=os.environ['W']
x,sr=sf.read(p+'/test.wav',always_2d=True)
for i in range(x.shape[1]):
 print(i,'RMS',np.sqrt(np.mean(x[:,i]**2)),'peak',abs(x[:,i]).max())
 sf.write(p+'/ch%d.wav'%i,resample_poly(x[:,i],8000,sr),8000)
PY
python -B test_wav.py "$W/ch0.wav"
python -m sounddevice
read -rp 'Confirmed mono sounddevice index: ' IDX
python -B live_mic.py --device "$IDX" --seconds 30
PYTHONPATH=$PWD python -B ~/fg-v2-manual/pi_monitor.py --mic --device "$IDX" --seconds 30 --debug
~~~
ch0 يسار وch1 يمين. اختَر القناة اللي فيها صوت واضح بلا clipping. رقم sounddevice مختلف عن ALSA. MicSource بيطلب channels=1 بمعدّل الجهاز الافتراضي، ما عنده --channel. إذا stereo فقط أو قناة غلط، لزم mono ALSA route مجرّب أو تعديل لاحق. اكتفِ بالـ WAV المحوّل لحدّ ما تتأكد. للتوصيل بعد التحقق استبدل --wav والملف بأعلام --mic --device مع الرقم الفعلي و--seconds 30 بأمر tracker بالقسم 6. debug على stderr، ما تدمجها مع JSON. المرسل synchronous، مش مضمون للتسجيل المتواصل.

## 8 — العقد الكامل
مدخل ONNX float32 [1,24000]، mono 8000 Hz، 3s، hop ثانية، high-pass 50 Hz ضمن المعالجة. خرج score بعد sigmoid لقيمة واحدة، مش نسبة يقين بقطع مخالف. pi_monitor.py بياخد window_end_s وscore. بدّه 5 قراءات متتالية و3 على الأقل بين 0.75 و1. بيحفظ peak، ONGOING بعد 300 ثانية، ENDED بعد 30 سلبية متتالية، INTERRUPTED لانقطاع التسلسل أو انتهاء الدفق مع حادثة مفتوحة. غير تصويت نموذج التجربة 2/3. يضيف time وwindowSize وpositiveCount وdurationSeconds. مثال كامل للمدخل الأدنى المستخدم بالاختبار
~~~json
{"id":"808b2bdfc538483abe7105af7aa5e80c","deviceId":"FG-01","source":"SIMULATED","score":0.96,"status":"STARTED","windowEnd":7,"updatedAt":"2026-12-19T14:28:06+00:00"}
~~~
Outbox بيثبّت ID من 8 bytes لكل (id,status,windowEnd)، إعادة نفس المفتاح مع تغيّر bytes خطأ. ما تعيد تصفير queue. الوقت UTC واعي للمنطقة. E, ثم 70 hex ثم LF. الرد MODE,CODE[,ID] أو MODE,FRAME,hex. LMIC_setTxData2(42,packet,35,1) confirmed. كل الأرقام المتعدّدة big-endian. الجدول لكل offset من مثال 96%.
~~~text
00 46 F
01 47 G
02 03 schema 3
03 01 CHAINSAW
04 01 SIMULATED=1 WAV replay=2 Microphone=3
05 60 confidence uint8 0..100 round half up
06 00 event ID byte 0 MSB
07 00 byte 1
08 00 byte 2
09 00 byte 3
10 00 byte 4
11 00 byte 5
12 00 byte 6
13 06 byte 7 LSB
14 01 STARTED=1 ONGOING=2 ENDED=3 INTERRUPTED=4
15 80 incident UUID byte 0
16 8b byte 1
17 2b byte 2
18 df byte 3
19 c5 byte 4
20 38 byte 5
21 48 byte 6
22 3a byte 7
23 be byte 8
24 71 byte 9
25 05 byte 10
26 af byte 11
27 7a byte 12
28 a5 byte 13
29 e8 byte 14
30 0c byte 15
31 6b timestamp uint32 Unix seconds MSB
32 26 byte 1
33 94 byte 2
34 76 LSB
~~~
ID وUUID والوقت غير صفر. ما بينبعت صوت أو windowEnd أو deviceId ضمن الـ 35 bytes. FPort 43 جواب 12 bytes، 46 47 03 01 ثم event ID نفسه. A, فقط لـ SIM. المثال Base64 RkcDAQFgAAAAAAAAAAYBgIsr38U4SDq+cQWveqXoDGsmlHY= . هيدي ستّ مقارنات مستقلة، أول اثنين score=.945 ووقت 1700000000، آخر أربعة نفس UUID ووقت مثال 96 للتدقيق فقط، مش تسلسل زمني فعلي. كل سطر uplink ثم receipt.
~~~text
46470301015f000000000000007d0100112233445566778899aabbccddeeff6553f100 46470301000000000000007d
46470301015fffffffffffffffff0100112233445566778899aabbccddeeff6553f100 46470301ffffffffffffffff
464703010160000000000000000601808b2bdfc538483abe7105af7aa5e80c6b269476 464703010000000000000006
464703010160000000000000000702808b2bdfc538483abe7105af7aa5e80c6b269476 464703010000000000000007
464703010160000000000000000803808b2bdfc538483abe7105af7aa5e80c6b269476 464703010000000000000008
464703010160000000000000000904808b2bdfc538483abe7105af7aa5e80c6b269476 464703010000000000000009
~~~
SIM handshake 3s، مهلة adapter للتسليم 10s، HTTP 5s، حتى 3 محاولات مع انتظار 1 ثم 2 ثانية. التكرار بنفس ID وبنفس bytes. SQLite unique (transport,device,id)، تضارب 409، نفس payload بيرجع receipt بعد COMMIT. REAL بلا إعادة تلقائية من Python. LMIC محاولتين إجمالاً للـ confirmed بدون استقبال، join حتى 3 أو 600s، busy 1800s. APP انتظار 300s ومكان لجواب متأخّر واحد مع تحديث تاني. TIMEOUT ثم UNKNOWN، ما بتثبت خسارة. STOP ممكن يعطي IN_FLIGHT_UNKNOWN وبيقفل REAL حتى reset. session جديدة بعد reset، ما ترجع counters قديمة.

## 9 — ESIB | ممنوع حالياً
1. اتّفق مع المسؤول على IoTCourse-26-27 / IoT-G4، EUI وJoinEUI وترتيب البايتات والمفتاح عبر قناة خاصة، OTAA Class A EU868 MAC 1.0.2 من الملف القديم. ثبّت profile وRX1/RX2 وDR والقنوات والقدرة والهوائي والـ duty cycle والوقت المتاح لكل محاولة. تأكّد من gateway ID الرسمي وحالته. ما تغيّر profile مشترك. طابق V1/V2/FG3 من Tests/V2/vectors.json مع decodeUplink في LoRaWAN/forestguard.js ببروفايل خاص معتمد قبل نشره. وافقوا على FPort 42 و43.
2. خدمة منفصلة موثّقة POST /api/chirpstack?event=up وX-ForestGuard-Token وFG_DEVICE_EUI وFG_LEDGER وFG_ESIB_GATEWAY_ID وFG_PORT. ما تعرّض localhost للإنترنت. اختبر وصول webhook عبر تكامل مصرح. WEBHOOK_UNVERIFIED ما بيثبت الجامعة. بعد COMMIT بدّك worker معتمد يرسل receipt binary على 43 عبر queue للجهاز الصحيح. HTTP response لوحده ما بيرجع radio ACK. هالجزء غير موجود. ممكن تلحق RX1/RX2 فقط إذا التخزين والجدولة سبقا المهلة، توقّع لاحقاً ضمن uplink مصرّح جديد. راجع مهلة 300s قبل اختبار التأخير.
3. بعد إذن وتركيب بلا تغذية، ثبّت هوائي 868، NSS D10، reset D9، DIO0/1/2 على D2/6/7، SPI Uno، وراجع jumpers فعلياً. D4 INPUT_PULLUP، لازم تتأكّد إنّه حرّ ومش مربوط بمخرج قبل أي توصيل للأرضي. إبقه مفتوح إلا ضمن جلسة موافق عليها. STATUS لازم RADIO_OK. سجل EEPROM من 896 إلى 1023، 16 × 8 CRC ومؤشّر commit قبل كل join. آخر طباعة قديمة 1 مش إثبات حالي. ما في أمر قراءة nonce في V2. بلا مصدر موثوق مستقل توقّف.
4. فقط بإذن صريح يشمل محاولات join وإعادة الإرسال، افتح جلسة واحدة تحت إشراف. D4 LOW مطلوب طول الجلسة. من SAFE صيغة ARM,<trusted decimal next nonce> بلا أصفار بادئة. بعد SAFE,ARMED مباشرة REAL خلال أقل من 10s بلا أمر وسيط. هيدا بيبدأ RF فعلي. انتظر REAL,JOINED قبل E واحد جديد مصرّح. لا تستخدم vector قديم. supervised_send دالة فقط بتحتاج port مفتوح وOutbox خاص REAL وreceive_status من المستدعي. ما في CLI كامل. ما تستخدم SIM launcher. لا تعيد reset لتجاوز القيود. بعد انتهاء الجلسة STOP وافصل التغذية قبل تغيير التوصيلات.
5. احفظ بشكل خاص وقت UTC، join/session، fCnt، eventId، bytes، fPort، txInfo وrxInfo[].gatewayId وRSSI/SNR من up الأصلي وطابقها مع gateway frames وسجلّ المسؤول. TX_COMPLETE نهاية دورة الإرسال، NET_ACK تأكيد الشبكة، up وصول التطبيق، SELECT يثبت التخزين، APP_STORED بنفس ID بعد downlink يثبت مسار الرجعة. ممكن يصير واحد بلا التاني. راقب NO_ACK وBAD_DOWNLINK والتكرار. ما تعلن نجاح نهائي من شاشة وحدها.

## 10 — إذا علِق شي
- COM مش موجود أو busy، راجع USB data وDevice Manager، سكّر Monitor والـ Python الآخر. reset عند الفتح طبيعي، استنى HELLO. إذا ERROR راجع LF و70 hex و115200. إذا فشل sync راجع Uno والـ bootloader بلا إجبار.
- RADIO_FAIL متوقّع بلا درع. مع الدرع افصل الكهرباء وراجع SPI/reset. NONCE_FAULT أو LOCKED_UNKNOWN توقّف وراجع السجلّ مع المسؤول، لا تصفّر ولا تخمّن.
- Dashboard ما فتح، جرّب GET /api/deliveries على المنفذ الصحيح وتحقّق من Dashboard/dist وnode -v. إذا 401/403 راجع نفس جلسة token، 422 راجع bytes و42، 409 راجع هوية الرسالة، ما تمسح الداتا. لا تستعمل legacy 4208 بدل 4219.
- import error راجع python -V وPYTHONPATH لكل كونسول. Windows .local/audio للموديل و.local/deps للناقل. على Pi استعمل .venv وpython -m pip check. راجع requirements.txt وwheels قبل أي تثبيت. افحص وجود ONNX وWAV ووقت الجهاز. ما تخلط ARM وWindows. إذا SSH فشل افحص الشبكة واسم المضيف وIP من الراوتر وتحقّق من host key.
- mic غايب، افحص arecord -l وkernel overlay وpython -m sounddevice. إذا صمت افحص قناة L/R ومعدّل التسجيل وRMS. عدم صدور JSON ممكن يعني العتبة ما تحقّقت. افحص --debug.
- ACK غايب، قارن ledger وq والـ eventId وtransport قبل أي إعادة. لا تعتبر UNKNOWN إذن لإرسال جديد. خلّي المفاتيح والـ DB والـ logs الخاصة برا المحادثة.
