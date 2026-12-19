"""Shared offline and streaming audio sample-rate conversion."""

from __future__ import annotations

from functools import lru_cache
from math import gcd

import numpy as np
from scipy.signal import firwin, resample_poly


RESAMPLER_ID = "polyphase_kaiser5_v1"


def _ratio(sr_in, sr_out):
    if sr_in <= 0 or sr_out <= 0 or int(sr_in) != sr_in or int(sr_out) != sr_out:
        raise ValueError("Sample rates must be positive integers")
    divisor = gcd(int(sr_in), int(sr_out))
    return int(sr_out) // divisor, int(sr_in) // divisor


@lru_cache(maxsize=32)
def _kernel(max_factor):
    # Freeze the SciPy default used by the training exports rather than retuning the bandwidth.
    return firwin(20 * max_factor + 1, 1 / max_factor, window=("kaiser", 5.0))


def _convert(x, up, down, axis=0):
    if up == down or x.shape[axis] == 0:
        return x.astype(np.float32, copy=False)
    taps = _kernel(max(up, down))
    if x.dtype.kind in "fc":
        taps = taps.astype(x.dtype, copy=False)
    return resample_poly(x, up, down, axis=axis, window=taps).astype(np.float32, copy=False)


def resample(x: np.ndarray, sr_in: int, sr_out: int, *, axis: int = 0) -> np.ndarray:
    """Convert directly between sample rates with the shared band-limited FIR."""
    return _convert(np.asarray(x), *_ratio(sr_in, sr_out), axis=axis)


class StreamingResampler:
    """Match the offline kernel with bounded overlap and preserved polyphase alignment.

    A centered FIR needs a short lookahead, so process emits only complete outputs.
    Flush emits the tail using the same zero-padding as offline conversion.
    """

    def __init__(self, sr_in: int, sr_out: int):
        self.up, self.down = _ratio(sr_in, sr_out)
        half_taps = (len(_kernel(max(self.up, self.down))) - 1) // 2 if self.up != self.down else 0
        self.lookahead = (half_taps + self.up - 1) // self.up
        self._buffer = np.empty(0, np.float32)
        self._buffer_start = 0
        self._received = 0
        self._emitted = 0
        self._closed = False

    def _output_count(self, input_count):
        return (max(0, input_count) * self.up + self.down - 1) // self.down

    def _emit(self, stop):
        if stop <= self._emitted:
            return np.empty(0, np.float32)
        origin = self._buffer_start * self.up // self.down
        converted = _convert(self._buffer, self.up, self.down)
        emitted = converted[self._emitted - origin:stop - origin]
        self._emitted = stop
        earliest = max(0, self._emitted * self.down // self.up - self.lookahead)
        # Retain a multiple of the denominator so the next block has the original output phase.
        keep_from = earliest // self.down * self.down
        self._buffer = self._buffer[keep_from - self._buffer_start:].copy()
        self._buffer_start = keep_from
        return emitted

    def process(self, block: np.ndarray) -> np.ndarray:
        if self._closed:
            raise ValueError("Cannot process more samples after the resampler is flushed")
        x = np.asarray(block, dtype=np.float32).reshape(-1)
        if self.up == self.down or not len(x):
            return x
        self._buffer = np.concatenate((self._buffer, x))
        self._received += len(x)
        return self._emit(self._output_count(self._received - self.lookahead))

    def flush(self) -> np.ndarray:
        if self._closed:
            return np.empty(0, np.float32)
        self._closed = True
        output = self._emit(self._output_count(self._received))
        self._buffer = np.empty(0, np.float32)
        return output
