"""Verify included sample predictions on the target CPU."""
import json
from pathlib import Path
from test_wav import ROOT, OrtDetector, predict_file

expected = json.loads((ROOT / "samples/EXPECTED_PREDICTIONS.json").read_text())
detector = OrtDetector(ROOT / "models/panns_fp32.onnx", 4, low_memory=True)
for track in expected["tracks"]:
    actual = predict_file(detector, ROOT / "samples" / track["file"], expected["threshold"])
    baseline = track["expected"]
    score_error = abs(actual["chainsaw_score"] - baseline["chainsaw_score"])
    ok = (actual["predicted_class"] == baseline["predicted_class"]
          and actual["candidate_alert"] == baseline["candidate_alert"]
          and score_error <= 0.001)
    print(f"{track['file']}: {actual['predicted_class']} score={actual['chainsaw_score']:.6f} {'PASS' if ok else 'FAIL'}", flush=True)
    if not ok:
        raise SystemExit(1)
