"""Temporal decision logic: streaming k-of-n voting, hysteresis and cooldown.

This is the exact logic intended for the ESP32-S3 firmware (port to C 1:1):
causal, O(n) state, no look-ahead. Each window score arrives at time
`t_end` (the window END, i.e. the moment the decision can actually be made).
"""
from __future__ import annotations

from collections import deque
from dataclasses import asdict, dataclass

import numpy as np


@dataclass
class AlertConfig:
    threshold: float = 0.5
    k: int = 2                 # need k positive windows ...
    n: int = 3                 # ... among the last n
    release_threshold: float | None = None  # hysteresis: event stays active while score >= release
    release_windows: int = 2   # consecutive sub-release windows that end an active event
    cooldown_s: float = 60.0   # minimum time between two ALERT messages (LoRaWAN duty cycle)

    def to_dict(self):
        return asdict(self)


@dataclass
class Alert:
    time_s: float        # when the alert fires (end of triggering window)
    start_s: float       # start of the first window in the voting buffer
    end_s: float         # when the detector released
    peak_score: float


class AlertEngine:
    def __init__(self, cfg: AlertConfig):
        if not (1 <= cfg.k <= cfg.n):
            raise ValueError("need 1 <= k <= n")
        self.cfg = cfg
        self.reset()

    def reset(self):
        self.buf = deque(maxlen=self.cfg.n)
        self.active: Alert | None = None
        self.below = 0
        self.last_alert_t = -np.inf
        self.alerts: list[Alert] = []
        self.suppressed = 0

    def step(self, t_start: float, t_end: float, score: float) -> Alert | None:
        c = self.cfg
        rel = c.threshold if c.release_threshold is None else c.release_threshold
        self.buf.append((t_start, score >= c.threshold))
        fired = None
        if self.active is not None:
            self.active.peak_score = max(self.active.peak_score, score)
            self.active.end_s = t_end
            self.below = self.below + 1 if score < rel else 0
            if self.below >= c.release_windows:
                self.active = None
                self.buf.clear()
            return None
        if sum(v for _, v in self.buf) >= c.k:
            start = next(ts for ts, v in self.buf if v)
            a = Alert(time_s=t_end, start_s=start, end_s=t_end, peak_score=score)
            self.active, self.below = a, 0
            if t_end - self.last_alert_t >= c.cooldown_s:
                self.alerts.append(a)
                self.last_alert_t = t_end
                fired = a
            else:
                self.suppressed += 1  # detection continues, no new uplink
        return fired

    def run(self, starts: np.ndarray, window_s: float, scores: np.ndarray) -> list[Alert]:
        self.reset()
        for s, p in zip(starts, scores):
            self.step(float(s), float(s) + window_s, float(p))
        return self.alerts

    def detections(self, starts, window_s, scores) -> list[Alert]:
        """All detection episodes, ignoring cooldown (for event matching)."""
        c = self.cfg
        eng = AlertEngine(AlertConfig(c.threshold, c.k, c.n, c.release_threshold, c.release_windows, 0.0))
        return eng.run(starts, window_s, scores)
