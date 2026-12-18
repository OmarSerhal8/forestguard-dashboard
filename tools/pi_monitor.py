"""Run the deployed classifier and emit one alert per sustained detection."""

import argparse
from collections import deque
import json
import sys
from datetime import datetime, timezone
from uuid import uuid4


THRESHOLD = 0.75
REQUIRED_SECONDS = 5
REQUIRED_POSITIVES = 3
REARM_NEGATIVES = 3


def sustained_events(rows):
    previous = None
    window = deque(maxlen=REQUIRED_SECONDS)
    emitted = False
    negatives = 0
    for row in rows:
        end = row["window_end_s"]
        if previous is not None and end - previous != 1:
            window.clear()
            emitted = False
            negatives = 0
        previous = end
        score = row["score"]
        window.append(score if THRESHOLD <= score <= 1 else None)
        negatives = negatives + 1 if window[-1] is None else 0
        positives = [value for value in window if value is not None]
        qualified = len(window) == REQUIRED_SECONDS and len(positives) >= REQUIRED_POSITIVES
        if negatives >= REARM_NEGATIVES:
            emitted = False
        if qualified and not emitted:
            emitted = True
            yield {"id": uuid4().hex, "deviceId": "FG-01",
                   "time": datetime.now(timezone.utc).isoformat(), "score": max(positives),
                   "windowEnd": end, "windowSize": REQUIRED_SECONDS,
                   "positiveCount": len(positives)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--wav")
    source.add_argument("--mic", action="store_true")
    parser.add_argument("--device", type=int)
    parser.add_argument("--seconds", type=int)
    parser.add_argument("--debug", action="store_true")
    args = parser.parse_args()
    from test_wav import ROOT, OrtDetector
    from forestguard_iot.live.panns_ort import classify
    from forestguard_iot.live.sources import FileSource, MicSource

    audio = FileSource(args.wav) if args.wav else MicSource(sr=None, device=args.device)
    if args.debug:
        import numpy as np
        original_blocks = audio.blocks

        def measured_blocks(max_s=None):
            count = 0
            total = 0.0
            peak = 0.0
            for block in original_blocks(max_s):
                count += block.size
                total += float(np.sum(block.astype(np.float64) ** 2))
                peak = max(peak, float(np.max(np.abs(block))))
                if count >= audio.sr:
                    rms = (total / count) ** 0.5
                    print(f'Mic level rms={rms:.5f} peak={peak:.5f}', file=sys.stderr, flush=True)
                    count, total, peak = 0, 0.0, 0.0
                yield block

        audio.blocks = measured_blocks
    detector = OrtDetector(ROOT / "models/panns_fp32.onnx", 4, low_memory=True)
    def readings():
        for row in classify(detector, audio, THRESHOLD, args.seconds, bool(args.wav)):
            if args.debug:
                print(f'Window {row["window_end_s"]}s: chainsaw={row["score"]:.4f}', file=sys.stderr, flush=True)
            yield row
    for event in sustained_events(readings()):
        event["source"] = "WAV replay" if args.wav else "Microphone"
        print(json.dumps(event, allow_nan=False), flush=True)


if __name__ == "__main__":
    main()
