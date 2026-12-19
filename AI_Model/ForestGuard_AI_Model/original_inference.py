"""Optional CPU inference directly from the preserved PyTorch checkpoint."""
import hashlib
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))
import torch
from torch import nn
from forestguard.pretrained import load_cnn14_8k


class OriginalDetector:
    def __init__(self, threads=4):
        torch.set_num_threads(threads)
        original = ROOT / "models/original"
        base = original / "Cnn14_8k_mAP=0.416.pth"
        checkpoint = torch.load(original / "best.pt", map_location="cpu", weights_only=True)
        with base.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != checkpoint["pretrained_sha256"] or not checkpoint["tune_fc1"]:
            raise ValueError("Original checkpoint and base weights do not match")
        model = load_cnn14_8k(base).to(memory_format=torch.channels_last)
        weights = checkpoint["adapter"]
        head = nn.Linear(model.fc1.out_features, 1)
        head.load_state_dict({"weight": weights["head.weight"], "bias": weights["head.bias"]}, strict=True)
        with torch.no_grad():
            model.fc1.weight.copy_(weights["weight"])
            model.fc1.bias.copy_(weights["bias"])
        model.fc_audioset = head
        self.model = model.eval()

    @torch.inference_mode()
    def score(self, pcm):
        x = torch.from_numpy(pcm.astype("float32")[None] / 32768)
        return float(self.model(x)[0].item())


if __name__ == "__main__":
    import argparse
    import json
    from test_wav import predict_file

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", type=Path)
    parser.add_argument("--threshold", type=float, default=0.75)
    args = parser.parse_args()
    if not 0 <= args.threshold <= 1:
        parser.error("Threshold must be between 0 and 1")
    print(json.dumps(predict_file(OriginalDetector(), args.wav, args.threshold), indent=2))
