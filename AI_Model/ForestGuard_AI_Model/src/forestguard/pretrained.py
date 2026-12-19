"""Pretrained AudioSet models, ported to PyTorch with their OFFICIAL weights (plan step M7; DX programme).

YAMNet  (Google, tensorflow/models research/audioset/yamnet, Apache-2.0). Official Keras weights yamnet.h5 converted
        once to yamnet_weights.npz by tools/dx_convert_yamnet_h5.py (names and values unchanged). Architecture and
        features re-implemented from the official yamnet.py / features.py / params.py: 16 kHz, periodic Hann 400 / hop
        160 / FFT 512 magnitude STFT, TF (HTK) mel matrix 64 bands 125-7500 Hz, log(mel + 0.001), 96x64 patches with
        0.48 s hop, MobileNetV1 with TF 'same' padding, BatchNorm(center, no scale, eps 1e-4), sigmoid over 521 classes.
        Verified with the official yamnet_test.py cases (tests/test_pretrained.py).
PANNs   Cnn14_8k (Kong et al. 2020, qiuqiangkong/audioset_tagging_cnn, code MIT; weights Zenodo 3987831, CC BY 4.0).
        Trained natively at 8 kHz (window 256, hop 80, 64 mel 50-4000 Hz). The checkpoint's own STFT kernels and mel
        matrix are loaded (strict), so the front end is the original torchlibrosa computation.

ForestGuard audio is 8 kHz: PANNs Cnn14_8k consumes it directly; YAMNet receives it upsampled 2x (resample_poly), i.e.
band-limited to 4 kHz, which is exactly what the live path (capture -> 8 kHz) would give it.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from .resampling import resample

ROOT = Path(__file__).resolve().parents[2]
PRETRAINED_DIR = ROOT / "data/external/pretrained"
YAMNET_NPZ = PRETRAINED_DIR / "yamnet_weights/yamnet_weights.npz"
YAMNET_CLASSES = PRETRAINED_DIR / "yamnet_src/yamnet_class_map.csv"
PANNS_PTH = PRETRAINED_DIR / "panns_weights/Cnn14_8k_mAP=0.416.pth"
PANNS_16K_PTH = PRETRAINED_DIR / "panns_weights/Cnn14_16k_mAP=0.438.pth"
PANNS_CLASSES = PRETRAINED_DIR / "panns_src/class_labels_indices.csv"
YAMNET_CHAINSAW = 341          # yamnet_class_map.csv: 341,/m/01j4z9,Chainsaw
PANNS_CHAINSAW = 347           # class_labels_indices.csv: 347,/m/01j4z9,"Chainsaw"


def class_names(csv_path: Path) -> list[str]:
    import csv
    with open(csv_path, encoding="utf-8") as f:
        r = csv.reader(f); next(r)
        return [row[2] for row in r]


# ============================================================== YAMNet
_YAMNET_LAYERS = [("conv", 2, 32), ("sep", 1, 64), ("sep", 2, 128), ("sep", 1, 128), ("sep", 2, 256), ("sep", 1, 256),
                  ("sep", 2, 512), ("sep", 1, 512), ("sep", 1, 512), ("sep", 1, 512), ("sep", 1, 512), ("sep", 1, 512),
                  ("sep", 2, 1024), ("sep", 1, 1024)]


def _hz_to_mel(f):
    return 1127.0 * np.log(1.0 + np.asarray(f, np.float64) / 700.0)


def tf_linear_to_mel(num_mel_bins=64, num_spectrogram_bins=257, sample_rate=16000.0, lower=125.0, upper=7500.0):
    """tf.signal.linear_to_mel_weight_matrix (HTK mel, triangles in mel space, DC bin zeroed)."""
    nyq = sample_rate / 2.0
    lin = np.linspace(0.0, nyq, num_spectrogram_bins)[1:]
    mel = _hz_to_mel(lin)[:, None]
    edges = np.linspace(_hz_to_mel(lower), _hz_to_mel(upper), num_mel_bins + 2)
    lo, ce, hi = edges[:-2], edges[1:-1], edges[2:]
    w = np.maximum(0.0, np.minimum((mel - lo) / (ce - lo), (hi - mel) / (hi - ce)))
    return np.vstack([np.zeros((1, num_mel_bins)), w]).astype(np.float32)


def _same_pad(x, k: int, s: int):
    """TF 'same' padding (extra pixel at the bottom/right), for NCHW x."""
    pads = []
    for dim in (3, 2):                                   # W then H (F.pad order)
        n = x.shape[dim]
        total = max((-(-n // s) - 1) * s + k - n, 0)
        pads += [total // 2, total - total // 2]
    return F.pad(x, pads)


class _BN(nn.Module):
    """Keras BatchNormalization(center=True, scale=False) in inference mode."""

    def __init__(self, c, eps=1e-4):
        super().__init__()
        self.register_buffer("beta", torch.zeros(c)); self.register_buffer("mean", torch.zeros(c))
        self.register_buffer("var", torch.ones(c)); self.eps = eps

    def forward(self, x):
        return (x - self.mean[None, :, None, None]) / torch.sqrt(self.var[None, :, None, None] + self.eps) + self.beta[None, :, None, None]


class YAMNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.blocks = nn.ModuleList()
        cin = 1
        for kind, stride, cout in _YAMNET_LAYERS:
            if kind == "conv":
                m = nn.ModuleDict({"conv": nn.Conv2d(cin, cout, 3, stride, bias=False), "bn": _BN(cout)})
            else:
                m = nn.ModuleDict({"dw": nn.Conv2d(cin, cin, 3, stride, groups=cin, bias=False), "dw_bn": _BN(cin),
                                   "pw": nn.Conv2d(cin, cout, 1, 1, bias=False), "pw_bn": _BN(cout)})
            m.stride = stride
            self.blocks.append(m); cin = cout
        self.fc = nn.Linear(1024, 521)
        self.register_buffer("melW", torch.from_numpy(tf_linear_to_mel()))
        n = np.arange(400)
        self.register_buffer("hann", torch.from_numpy((0.5 - 0.5 * np.cos(2 * np.pi * n / 400)).astype(np.float32)))

    def logmel(self, wav16k: torch.Tensor) -> torch.Tensor:
        """[B, samples] -> [B, frames, 64] (tf.signal.stft framing: no centring, no end padding)."""
        fr = wav16k.unfold(-1, 400, 160) * self.hann
        mag = torch.fft.rfft(fr, n=512).abs()
        return torch.log(mag @ self.melW + 0.001)

    def patches(self, lm: torch.Tensor) -> torch.Tensor:
        """[B, frames, 64] -> [B, P, 96, 64] complete patches only (hop 48 frames = 0.48 s)."""
        return lm.unfold(1, 96, 48).permute(0, 1, 3, 2)

    def forward_patches(self, p: torch.Tensor):
        """p: [N, 96, 64] -> (probabilities [N, 521], embeddings [N, 1024])."""
        x = p[:, None]
        for m in self.blocks:
            if "conv" in m:
                x = F.relu(m["bn"](m["conv"](_same_pad(x, 3, m.stride))))
            else:
                x = F.relu(m["dw_bn"](m["dw"](_same_pad(x, 3, m.stride))))
                x = F.relu(m["pw_bn"](m["pw"](x)))
        emb = x.mean(dim=(2, 3))
        return torch.sigmoid(self.fc(emb)), emb


def load_yamnet(npz_path: Path = YAMNET_NPZ, device="cpu") -> YAMNet:
    raw = np.load(npz_path)
    # converter keys look like 'conv/bn/layer1/conv/bn/beta:0' (h5 group nesting); the Keras weight name starts at 'layerN/'
    w = {(k[k.index("layer"):] if "layer" in k else k): raw[k] for k in raw.files}
    if len(w) != len(raw.files):
        raise ValueError("YAMNet weight names collide after normalisation")
    m = YAMNet()
    sd, consumed = {}, set()

    def take(name):
        consumed.add(name)
        return w[name]

    def bn(prefix, dst):
        sd[f"{dst}.beta"] = take(f"{prefix}/beta:0")
        sd[f"{dst}.mean"] = take(f"{prefix}/moving_mean:0")
        sd[f"{dst}.var"] = take(f"{prefix}/moving_variance:0")

    for i, (kind, _, _) in enumerate(_YAMNET_LAYERS):
        L = f"layer{i + 1}"
        if kind == "conv":
            sd[f"blocks.{i}.conv.weight"] = take(f"{L}/conv/kernel:0").transpose(3, 2, 0, 1)
            bn(f"{L}/conv/bn", f"blocks.{i}.bn")
        else:
            sd[f"blocks.{i}.dw.weight"] = take(f"{L}/depthwise_conv/depthwise_kernel:0").transpose(2, 3, 0, 1)
            bn(f"{L}/depthwise_conv/bn", f"blocks.{i}.dw_bn")
            sd[f"blocks.{i}.pw.weight"] = take(f"{L}/pointwise_conv/kernel:0").transpose(3, 2, 0, 1)
            bn(f"{L}/pointwise_conv/bn", f"blocks.{i}.pw_bn")
    sd["fc.weight"] = take("logits/kernel:0").T
    sd["fc.bias"] = take("logits/bias:0")
    if consumed != set(w):
        raise ValueError(f"YAMNet weights not consumed exactly once: unused {sorted(set(w) - consumed)}")
    sd["melW"] = m.melW.numpy(); sd["hann"] = m.hann.numpy()
    m.load_state_dict({k: torch.from_numpy(np.ascontiguousarray(v)).float() for k, v in sd.items()}, strict=True)
    return m.eval().to(device)


def upsample_8k_to_16k(x8: np.ndarray) -> np.ndarray:
    return resample(np.asarray(x8, np.float64), 8000, 16000)


@torch.no_grad()
def yamnet_windows(model: YAMNet, crops8k: np.ndarray, device="cpu", batch: int = 128):
    """crops8k [N, 24000] (3 s windows at 8 kHz, float in [-1, 1]) -> (chainsaw prob = max over the 5 complete patches,
    mean embedding [N, 1024], all probabilities averaged over patches [N, 521])."""
    out_p, out_e, out_all = [], [], []
    for s in range(0, len(crops8k), batch):
        w16 = torch.from_numpy(np.stack([upsample_8k_to_16k(c) for c in crops8k[s:s + batch]])).to(device)
        pt = model.patches(model.logmel(w16))                       # [B, 5, 96, 64]
        B, P = pt.shape[:2]
        prob, emb = model.forward_patches(pt.reshape(B * P, 96, 64))
        prob, emb = prob.reshape(B, P, -1), emb.reshape(B, P, -1)
        out_p.append(prob[:, :, YAMNET_CHAINSAW].amax(1).cpu().numpy())
        out_e.append(emb.mean(1).cpu().numpy()); out_all.append(prob.mean(1).cpu().numpy())
    return np.concatenate(out_p), np.concatenate(out_e), np.concatenate(out_all)


# ============================================================== PANNs Cnn14_8k
class _ConvBlock(nn.Module):
    def __init__(self, cin, cout):
        super().__init__()
        self.conv1 = nn.Conv2d(cin, cout, 3, 1, 1, bias=False); self.conv2 = nn.Conv2d(cout, cout, 3, 1, 1, bias=False)
        self.bn1 = nn.BatchNorm2d(cout); self.bn2 = nn.BatchNorm2d(cout)

    def forward(self, x, pool):
        x = F.relu_(self.bn1(self.conv1(x))); x = F.relu_(self.bn2(self.conv2(x)))
        return F.avg_pool2d(x, kernel_size=pool)


class _ConvStft(nn.Module):
    """torchlibrosa STFT as two conv1d banks (weights from the checkpoint)."""

    def __init__(self, n_fft=256, hop=80):
        super().__init__()
        self.conv_real = nn.Conv1d(1, n_fft // 2 + 1, n_fft, hop, bias=False)
        self.conv_imag = nn.Conv1d(1, n_fft // 2 + 1, n_fft, hop, bias=False)


class Cnn14(nn.Module):
    def __init__(self, n_fft, hop, classes):
        super().__init__()
        self.reflect_pad = n_fft // 2
        self.spectrogram_extractor = nn.Module(); self.spectrogram_extractor.stft = _ConvStft(n_fft, hop)
        self.logmel_extractor = nn.Module(); self.logmel_extractor.melW = nn.Parameter(
            torch.zeros(self.reflect_pad + 1, 64), requires_grad=False)
        self.bn0 = nn.BatchNorm2d(64)
        chans = [1, 64, 128, 256, 512, 1024, 2048]
        for i in range(6):
            setattr(self, f"conv_block{i + 1}", _ConvBlock(chans[i], chans[i + 1]))
        self.fc1 = nn.Linear(2048, 2048); self.fc_audioset = nn.Linear(2048, classes)

    def logmel(self, wav: torch.Tensor) -> torch.Tensor:
        x = F.pad(wav[:, None, :], (self.reflect_pad, self.reflect_pad), mode="reflect")
        st = self.spectrogram_extractor.stft
        re, im = st.conv_real(x), st.conv_imag(x)
        power = (re ** 2 + im ** 2).transpose(1, 2)[:, None]
        mel = power @ self.logmel_extractor.melW
        return 10.0 * torch.log10(torch.clamp(mel, min=1e-10))          # ref 1.0, amin 1e-10, top_db None

    def forward_logmel(self, x: torch.Tensor):
        x = self.bn0(x.transpose(1, 3)).transpose(1, 3)
        for i in range(5):
            x = getattr(self, f"conv_block{i + 1}")(x, (2, 2))
        x = self.conv_block6(x, (1, 1))
        x = x.mean(dim=3)
        x = x.amax(dim=2) + x.mean(dim=2)
        emb = F.relu_(self.fc1(x))
        return torch.sigmoid(self.fc_audioset(emb)), emb

    def forward(self, wav: torch.Tensor):
        return self.forward_logmel(self.logmel(wav))


class Cnn14_8k(Cnn14):
    def __init__(self, classes=527):
        super().__init__(256, 80, classes)


class Cnn14_16k(Cnn14):
    def __init__(self, classes=527):
        super().__init__(512, 160, classes)


def _load_cnn14(pth, device, model_type):
    # The official checkpoint pickles a few numpy scalars/arrays besides the tensors. Keep weights_only=True (no arbitrary
    # code) and allow-list only the numpy reconstruction globals, under the names the 2019 pickle uses.
    import numpy._core.multiarray as _ma

    def _reconstruct(*args):
        return _ma._reconstruct(*args)

    def scalar(*args):
        return _ma.scalar(*args)

    # PyTorch 2.5 accepts callable allow-list entries only. Advertise the old pickle module under NumPy 2.
    _reconstruct.__module__ = scalar.__module__ = "numpy.core.multiarray"
    _reconstruct.__qualname__ = "_reconstruct"
    scalar.__qualname__ = "scalar"
    allowed = [_reconstruct, scalar, np.ndarray, np.dtype, type(np.dtype("float64")),
               type(np.dtype("int64")), type(np.dtype("float32"))]
    with torch.serialization.safe_globals(allowed):
        ck = torch.load(pth, map_location="cpu", weights_only=True)
    sd = ck["model"] if "model" in ck else ck
    sd = {k: v for k, v in sd.items() if not k.startswith("spec_augmenter")}    # training-only module, no weights
    m = model_type()
    m.load_state_dict(sd, strict=True)
    return m.eval().to(device)


def load_cnn14_8k(pth: Path = PANNS_PTH, device="cpu") -> Cnn14_8k:
    return _load_cnn14(pth, device, Cnn14_8k)


def load_cnn14_16k(pth: Path = PANNS_16K_PTH, device="cpu") -> Cnn14_16k:
    return _load_cnn14(pth, device, Cnn14_16k)


@torch.no_grad()
def panns_windows(model: Cnn14_8k, crops8k: np.ndarray, device="cpu", batch: int = 64):
    """crops8k [N, 24000] -> (chainsaw prob, embedding [N, 2048], all probabilities [N, 527])."""
    out_p, out_e, out_all = [], [], []
    for s in range(0, len(crops8k), batch):
        prob, emb = model(torch.from_numpy(np.ascontiguousarray(crops8k[s:s + batch])).to(device))
        out_p.append(prob[:, PANNS_CHAINSAW].cpu().numpy()); out_e.append(emb.cpu().numpy()); out_all.append(prob.cpu().numpy())
    return np.concatenate(out_p), np.concatenate(out_e), np.concatenate(out_all)
