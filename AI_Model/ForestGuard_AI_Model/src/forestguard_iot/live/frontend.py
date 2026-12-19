"""Streaming audio front end with the same resampler and causal high-pass as training."""
from __future__ import annotations

import numpy as np
from scipy.signal import butter, sosfilt, sosfilt_zi

from forestguard.resampling import StreamingResampler


class StreamingFrontEnd:
    def __init__(self, capture_sr: int, target_sr: int = 8000, highpass_hz: float | None = 50.0, hp_order: int = 2):
        self.capture_sr, self.target_sr = capture_sr, target_sr
        self.resampler = StreamingResampler(capture_sr, target_sr)
        self.sos = butter(hp_order, highpass_hz, btype="highpass", fs=target_sr, output="sos") if highpass_hz else None
        self._hp_zi = None

    def process(self, block: np.ndarray) -> np.ndarray:
        """Convert a mono capture block to float32 samples at the target rate."""
        return self._highpass(self.resampler.process(block))

    def flush(self) -> np.ndarray:
        """Finish a finite recording and filter the remaining samples."""
        return self._highpass(self.resampler.flush())

    def _highpass(self, x: np.ndarray) -> np.ndarray:
        if self.sos is None or not x.size:
            return x
        if self._hp_zi is None:
            self._hp_zi = sosfilt_zi(self.sos) * float(x[0])
        x, self._hp_zi = sosfilt(self.sos, x.astype(np.float64), zi=self._hp_zi)
        return x.astype(np.float32)
