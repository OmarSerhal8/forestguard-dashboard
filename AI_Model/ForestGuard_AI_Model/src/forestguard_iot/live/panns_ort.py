"""Run a PANNs ONNX export on a Pi with a WAV file or microphone."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import time

import numpy as np
import onnxruntime as ort

from forestguard.alerts import AlertConfig, AlertEngine
from .frontend import StreamingFrontEnd
from .sources import FileSource, MicSource


RATE, SAMPLES = 8000, 24000


class OrtDetector:
    def __init__(self, path, threads, *, low_memory=False):
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        if low_memory:
            options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
            options.add_session_config_entry("session.disable_prepacking", "1")
        self.session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])

    def score(self, pcm):
        samples = pcm.astype(np.float32)[None] / 32768
        return float(self.session.run(["score"], {"audio": samples})[0].item())


def classify(detector, source, threshold, max_seconds, finite):
    frontend = StreamingFrontEnd(source.sr, RATE, 50)
    engine = AlertEngine(AlertConfig(threshold=threshold, cooldown_s=0))
    pending = np.empty(0, dtype=np.int16)
    start = 0

    def step(converted):
        nonlocal pending, start
        pending = np.concatenate((pending, np.rint(converted * 32767).clip(-32768, 32767).astype(np.int16)))
        while len(pending) >= SAMPLES:
            before = time.perf_counter()
            score = detector.score(pending[:SAMPLES])
            ms = 1000 * (time.perf_counter() - before)
            alert = engine.step(start, start + SAMPLES / RATE, score)
            if alert:
                engine.alerts.clear()
            yield {"window_end_s": start + SAMPLES / RATE, "score": score,
                   "alert": alert is not None, "inference_ms": ms}
            pending = pending[RATE:]
            start += 1

    for raw in source.blocks(max_seconds):
        if isinstance(source, MicSource) and (source.overflows or source.q.qsize() > round(2 / source.block_s)):
            raise RuntimeError("The live audio stream fell behind. Benchmark the model with a WAV first.")
        yield from step(frontend.process(raw))
    if finite:
        yield from step(frontend.flush())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--wav", type=Path)
    group.add_argument("--mic", action="store_true")
    parser.add_argument("--device", type=int, help="sounddevice input device index")
    parser.add_argument("--threshold", type=float, default=0.75)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--seconds", type=float)
    parser.add_argument("--low-memory", action="store_true", help="Reduce FP32 startup RAM on the Pi 3B")
    args = parser.parse_args()
    if not 0 <= args.threshold <= 1 or args.threads < 1:
        parser.error("--threshold must be between 0 and 1 and --threads must be positive")
    if args.seconds is not None and args.seconds < SAMPLES / RATE:
        parser.error("--seconds must be at least 3")
    source = FileSource(args.wav) if args.wav else MicSource(sr=None, device=args.device)
    detector = OrtDetector(args.model, args.threads, low_memory=args.low_memory)
    try:
        for record in classify(detector, source, args.threshold, args.seconds, args.wav is not None):
            print(json.dumps(record, allow_nan=False), flush=True)
    except KeyboardInterrupt:
        return


if __name__ == "__main__":
    main()
