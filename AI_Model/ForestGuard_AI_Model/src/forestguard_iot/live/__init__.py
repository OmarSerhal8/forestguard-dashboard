"""Phase A live detector (plan step A1): microphone or file -> 8 kHz front end -> detector -> alert logic -> serial.

Modules:
    frontend   streaming polyphase resampling + the causal 50 Hz high-pass used in training
    detectors  SRH stage 1 (primary, detector_id 0) and the Stage A A2 CNN fold ensemble (secondary, logged only)
    engine     window scheduling, streaming SRH on the global frame grid, alert logic, profiles, mute, self-test
    link       serial protocol v1 links (none / MOCK node / real serial port) and the event sender (ACK, retries, seq)
    sources    microphone (sounddevice) and WAV file replay
    app        command-line program (apps/live_detector/README.md)

No audio is ever written to disk or sent; only window scores, decisions and event metadata are logged.
"""
