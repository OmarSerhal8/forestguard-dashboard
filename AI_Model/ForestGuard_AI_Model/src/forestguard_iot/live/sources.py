"""Audio sources: microphone (sounddevice) and WAV file replay. Both yield mono float32 blocks at their own rate."""
from __future__ import annotations

import queue
import time
from pathlib import Path

import numpy as np
import soundfile as sf


class FileSource:
    """Replay a WAV file in blocks; realtime=True paces the blocks at the audio rate (for demos)."""

    def __init__(self, path: str | Path, block_s: float = 0.1, realtime: bool = False):
        self.path, self.block_s, self.realtime = Path(path), block_s, realtime
        self.sr = sf.info(str(self.path)).samplerate
        self.kind = "FILE"

    def blocks(self, max_s: float | None = None):
        n = int(self.block_s * self.sr)
        done = 0
        t0 = time.monotonic()
        for b in sf.blocks(str(self.path), blocksize=n, dtype="float32", always_2d=True):
            yield b.mean(axis=1)
            done += len(b)
            if max_s is not None and done >= max_s * self.sr:
                return
            if self.realtime:
                time.sleep(max(0.0, done / self.sr - (time.monotonic() - t0)))


class MicSource:
    """Default (or chosen) input device via sounddevice. Audio is only passed to the detector, never stored."""

    def __init__(self, sr: int | None = 16000, device=None, block_s: float = 0.1):
        import sounddevice as sd
        self.sd, self.device, self.block_s = sd, device, block_s
        self.sr = int(sd.query_devices(device, "input")["default_samplerate"]) if sr is None else sr
        self.kind = "MIC"
        sd.check_input_settings(device=device, channels=1, samplerate=self.sr, dtype="float32")
        self.q: queue.Queue = queue.Queue()
        self.overflows = 0

    def _cb(self, indata, frames, t, status):
        if status and status.input_overflow:
            self.overflows += 1
        self.q.put(indata[:, 0].copy())

    def blocks(self, max_s: float | None = None):
        got = 0
        with self.sd.InputStream(samplerate=self.sr, channels=1, dtype="float32", device=self.device,
                                 blocksize=int(self.block_s * self.sr), callback=self._cb):
            while max_s is None or got < max_s * self.sr:
                b = self.q.get()
                got += len(b)
                yield b
