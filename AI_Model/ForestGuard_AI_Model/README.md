# ForestGuard AI | Raspberry Pi 5 deployment handoff

## Model and target

- Raspberry Pi 5, 8 GB RAM, Raspberry Pi OS 64-bit, Debian 13 Trixie, AArch64, Python 3.13.5.
- Frozen PANNs Cnn14_8k V2, fine-tuned FC1 and binary classifier. The original files are models/original/best.pt (learned checkpoint) and models/original/Cnn14_8k_mAP=0.416.pth (official pretrained backbone). Both are required to reconstruct the original model. PLAN.json records the training split and settings.
- models/panns_fp32.onnx is the equivalent float32 CPU inference graph. It is the default deployment artifact. No retraining or GPU is needed. The previous 80-window grouped-development parity check gave identical decisions at 0.60 and 0.75 and maximum absolute score difference 8.35e-7. See evidence/.
- Training environment used Python 3.11.9 (Windows GPU environment); the subsequent FP32 export and parity checks used Python 3.12.10 (Windows CPU). Target uses Python 3.13.5. The submitted ARM64 wheel files target CPython 3.13.
- Hardware execution on actual Pi and an independent field test remain pending. Current development evidence is in evidence/.

## Installation

Copy the ZIP to the Pi using a USB flash drive or local transfer, then extract it into a directory on its Linux filesystem. Boot Raspberry Pi OS normally from the microSD. Keep the extracted files together. Use an ordinary user terminal.

Check the architecture:

    uname -m
    python3 --version

Expected aarch64 and Python 3.13.x. Install system libraries if absent (requires access to the Debian package source or pre-downloaded Debian packages):

    sudo apt install python3-venv libportaudio2 libsndfile1

Then, from the extracted ForestGuard_AI_Model folder:

    sh install.sh
    . .venv/bin/activate

The Linux wheels under wheels/ are pinned in requirements.txt, so the Python installation works offline after extraction and system dependencies are present. Packages include ONNX Runtime 1.32.0, NumPy 2.5.1, SciPy 1.16.3, SoundFile 0.14.0 and SoundDevice 0.5.1. Transitive dependencies are pinned there too. The wheel resolver verified the Linux ARM64 / standard CPython 3.13 distribution tags. Running the dependencies on the physical Pi is still required.

## Test with a WAV

    python test_wav.py samples/C1_chainsaw_R0cda378f.wav
    python test_wav.py samples/E1_forest_control_Rd11e531c.wav

Run `python self_test.py` to compare all five WAV predictions against the supplied reference. The self-test checks class, candidate alert flag, and score within 0.001.

JSON contains predicted_class, confidence, chainsaw_score, threshold, windows, candidate_alert and first_alert_s. For an input >=3 seconds, use the maximum score across complete overlapping windows to assign the file class. Clips shorter than 3 seconds are rejected. A per-window score >=0.75 means chainsaw. Confidence is the score if positive, otherwise 1 minus the score. Scores are sigmoid outputs, with probability calibration unverified. The default threshold 0.75 is the frozen V2 training-plan threshold. 0.60 was previously tested as a demo operating point and had a false alert on digital silence. To reproduce it, pass --threshold 0.60 explicitly. No threshold retuning is needed for deployment.

For live inputs, the pilot emits a candidate alert when 2 of the last 3 windows reach threshold, releases after two consecutive below-threshold scores, and has no cooldown. WAV file classification and temporal alerts are distinct.

## Live USB microphone

Plug the USB microphone or headset sound adapter into the Pi. List devices:

    python -m sounddevice
    python live_mic.py --device 2 --seconds 30

Replace 2 with the real input-device index. Omit --seconds for continuous monitoring. Each JSON line reports window_end_s, score, alert, inference_ms. Ctrl+C stops the test. Use the device's native recording rate. The front end converts to 8 kHz. Check that inference completes within the one-second hop and that input has no overflows/backlog.

## Original PyTorch format

The default deployment uses the FP32 ONNX graph. To inspect or run the original checkpoint with PyTorch, separately install the optional pinned torch 2.14.0+cpu package and its dependencies. The official PyTorch CPU wheel index provides a normal CPython 3.13 ARM64 wheel (https://download.pytorch.org/whl/cpu/torch/).

    python -m pip install -r requirements-original.txt
    python original_inference.py samples/C1_chainsaw_R0cda378f.wav

This optional install requires access to PyPI or a separately downloaded torch wheel and dependencies. The original inference script verifies the base-weight SHA-256 against the checkpoint and reconstructs the FC1 and binary classifier on CPU. The package includes the original model implementation.

## Exact audio and labels

- 8,000 samples/s, one channel, 3.0-second windows, 24,000 samples, one-second hop (8,000 samples).
- WAV stereo is averaged to mono. Audio input is decoded to normalized float32, directly resampled with the shared polyphase Kaiser FIR (beta 5, length 20*max(up,down)+1). Same-rate input bypasses resampling. A causal second-order Butterworth high-pass at 50 Hz initializes from the first sample. The streaming frontend is the same implementation used in the previous live pilot. PCM16 is rounded after scaling by 32767, clipped to signed 16 bits, converted before inference to float32 by division by 32768.
- Model input name audio, shape [1,24000], float32. Output name score, shape [1,1], float32 sigmoid probability-like score for chainsaw.
- Embedded PANNs spectrogram uses the pretrained fixed STFT kernels (Hann, FFT/window 256 samples, hop 80 samples, reflection padding of 128 samples per side, power spectrum). 301 time frames, 129 linear-frequency bins, 64 mel bands 50-4000 Hz; log-mel uses 10*log10(max(mel_power,1e-10)), ref 1, no top-dB clipping. The resulting shape is [1,1,301,64]. Learned batch normalization and CNN weights remain embedded in the graph. No external spectrogram or extra per-window normalization is required.
- Class index 0 = background (no chainsaw), class index 1 = chainsaw. This is a binary classifier with a single positive score, not a vector of two independent predictions.

## Sample recordings

samples/ contains five original 30-second mono 48 kHz PCM16 development playback WAVs from the team's existing kit. C1-C3 have human-confirmed chainsaw; E1-E2 are human-confirmed environmental controls. EXPECTED_PREDICTIONS.json contains the actual measured V2 output for each, including any incorrect prediction. The WAVs are internal project test fixtures derived from RFCx recordings, and some source items were used by the fit pool. Respect the original internal-use restriction, as documented in KIT_MANIFEST.json and README.txt.

## Provenance

PANNs official source weights: https://zenodo.org/records/3987831 (CC BY 4.0), model implementation https://github.com/qiuqiangkong/audioset_tagging_cnn (MIT). The original license and provenance record are included. SHA256SUMS.txt identifies package contents. To check on Linux:

    sha256sum -c SHA256SUMS.txt

Pi/Arduino communication, LoRaWAN, and dashboard integration are handled separately by your team.


