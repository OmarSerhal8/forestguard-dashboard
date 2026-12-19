"""Standalone WAV inference. Run from any directory; no retraining."""
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))

from forestguard_iot.live.panns_ort import OrtDetector, classify
from forestguard_iot.live.sources import FileSource


def predict_file(detector, wav, threshold=0.75):
    rows = list(classify(detector, FileSource(wav), threshold, None, True))
    if not rows:
        raise ValueError("WAV must contain at least three seconds of audio")
    score = max(row["score"] for row in rows)
    positive = score >= threshold
    return {
        "predicted_class": "chainsaw" if positive else "background",
        "confidence": score if positive else 1 - score,
        "chainsaw_score": score,
        "threshold": threshold,
        "windows": len(rows),
        "candidate_alert": any(row["alert"] for row in rows),
        "first_alert_s": next((row["window_end_s"] for row in rows if row["alert"]), None),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", type=Path)
    parser.add_argument("--threshold", type=float, default=0.75)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    if not 0 <= args.threshold <= 1 or args.threads < 1:
        parser.error("Invalid threshold or thread count")
    detector = OrtDetector(ROOT / "models/panns_fp32.onnx", args.threads, low_memory=True)
    print(json.dumps(predict_file(detector, args.wav, args.threshold), indent=2))


if __name__ == "__main__":
    main()
