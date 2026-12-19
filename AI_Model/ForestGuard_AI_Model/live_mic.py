"""Run the supplied live microphone classifier from any working directory."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))
from forestguard_iot.live.panns_ort import main

if __name__ == "__main__":
    sys.argv[1:1] = ["--model", str(ROOT / "models/panns_fp32.onnx"), "--low-memory", "--mic"]
    main()
