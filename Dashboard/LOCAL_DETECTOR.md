# Local Raspberry Pi detector handoff

The original trained model is installed on the Pi at `~/ForestGuard_AI_Model`.
The hardware used in the local test is Raspberry Pi 5, 8 GB RAM, Debian 13 ARM64 and Python 3.13.5. All five reference WAV predictions passed on the Pi.

## Local demonstration

The dashboard includes twelve devices with illustrative GPS coordinates. FG-01 represents the Raspberry Pi and Arduino prototype. The other device readings and locations are mock values. The Arduino remains connected over USB, and its serial port stays closed during this local demonstration.

On a Windows PC with Node.js, PowerShell 7 and SSH, connect to the same Wi-Fi as the Pi. Clone the integration branch and run:

```powershell
npm ci
npm run build
pwsh -File tools/Start-ForestGuard-Local.ps1
```

Enter the Pi SSH password. Open http://127.0.0.1:4220/#alerts. The WAV replay sends a test detection from the actual Pi model. The local detector endpoint persists alerts separately from LoRaWAN uplinks. The Sensors view shows mock GPS and the FG-01 device details.

## Live microphone

Connect a working mic to the Raspberry Pi. The USB audio adapter was detected at index 0, but its captured signal remained weak. PortAudio is installed. For any replacement microphone, first run this on the Pi:

```bash
cd ~/ForestGuard_AI_Model
.venv/bin/python -m sounddevice
```

Select an input device with a capture channel. For an INMP441 digital I2S microphone, obtain six female-to-female jumpers, verify the exact board pinout and use its 3.3 V supply. The physical wiring, Pi OS I2S configuration and input enumeration remain to be completed on the real hardware. Confirm the input responds strongly to audible sound before testing the classifier.

From Windows, replacing 0 with the actual input index:

```powershell
pwsh -File tools/Start-ForestGuard-Local.ps1 -Mic -Device 0
```

The mic’s raw audio stays on the Pi. The monitor prints capture levels and one-second chainsaw scores. The demo rule requires at least three positive predictions in the latest five one-second predictions at threshold 0.75; positive predictions may be intermittent. With the model's three-second first window, the earliest alert is seven seconds after startup. It records the alert timestamp, highest positive score, vote count and source. The monitor creates an incident at the first qualifying window, updates the same incident every 300 seconds, and marks it ENDED after 30 consecutive negative predictions. An input discontinuity or completed replay marks an open incident INTERRUPTED. Duration is elapsed time after the first confirmed detection, including the final quiet interval when applicable. Stop with Ctrl+C. The previous 5-of-10 rule took twelve seconds on the three reference chainsaw WAVs; 3-of-5 took seven seconds, and neither rule alerted on the two reference background WAVs. This comparison is a small replay check, not a field accuracy estimate.

If the input appears unavailable after an interrupted SSH session, check for a stale detector process holding the capture device before restarting. The prior test confirmed that stopping the stale monitor restored input availability.

Current real-mic performance is unverified. The local WAV replay and rolling-window rule were tested. LoRaWAN is a separate pending campus test and the original Arduino firmware is preserved.

The model weights, internal WAVs, credentials, generated local token and captured alerts are kept outside this Git repository. The complete model deployment ZIP and the prepared SD card are available from the project owner for authorized internal use.

