"""
predict.py  -  one uploaded chest X-ray  ->  probabilities from all 7 trained checkpoints.

    from predict import predict_all
    model_probs = predict_all("C:/path/to/xray.png")
    # {"biovilt_chexpert": {"Cardiomegaly": 0.31, ...}, "medclip_cxr14": {...}, ...}

Everything here is copied from your 7 training notebooks:
  * same model classes, same image size, same normalisation, per model
  * label names are read from each checkpoint ("labels" key), then renamed to
    one common vocabulary (CXR14 "Effusion" -> "Pleural Effusion", etc.)

Needs (already in your training environment):
  torch torchvision pillow numpy hi-ml-multimodal medclip
"""
import os
import json
import re
import threading

# MedCLIP loads its text/vision config from the local HuggingFace cache (same as your notebooks)
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from torchvision import transforms, models

# ------------------------------------------------------------------ settings
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.environ.get(
    "RADIOLYX_MODELS_DIR",
    os.path.join(BASE_DIR, "Models", "Xray-Models"),
)

with open(os.path.join(BASE_DIR, "model_manifest.json"), encoding="utf-8") as manifest_file:
    MODEL_MANIFEST = json.load(manifest_file)

# name in report -> (checkpoint file, architecture, preprocessing recipe)
REGISTRY = {
    name: (metadata["filename"], metadata["architecture"], metadata["preprocessing"])
    for name, metadata in MODEL_MANIFEST.items()
}
MODEL_STORAGE = os.getenv("RADIOLYX_MODEL_STORAGE", "local").strip().lower()
# "plain"  = CheXpert / ChestX-ray14 style  (8-bit image used as is)
# "minmax" = PadChest style (every image stretched to 0-255 before use, as in training)

# ChestX-ray14 names -> common names (only true synonyms are merged)
CANON = {"Effusion": "Pleural Effusion", "Pleural_Thickening": "Pleural Thickening"}


def canon(label):
    return CANON.get(label, label)


device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
use_amp = device.type == "cuda"

MEDCLIP_MEAN, MEDCLIP_STD = 0.5862785803043838, 0.27950088968644304
IMAGENET_MEAN, IMAGENET_STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]


# ============================================================ image reading
def read_gray(path, recipe="plain"):
    """Any PNG/JPG/TIFF -> 8-bit grayscale PIL image, like the training read_xray()."""
    img = Image.open(path)
    if img.mode == "P":
        img = img.convert("L")
    arr = np.asarray(img).astype(np.float32)
    if arr.ndim == 3:
        arr = arr[..., 0]
    lo, hi = float(arr.min()), float(arr.max())
    if recipe == "minmax" or hi > 255.0 or lo < 0.0:       # PadChest always; others only if 16-bit
        arr = (arr - lo) / max(hi - lo, 1e-6) * 255.0
    return Image.fromarray(arr.astype(np.uint8), mode="L")


# ============================================================== preprocessing
def make_prep(arch, size):
    if arch == "biovilt":     # [0,1] pixels, 3 identical channels, NO mean/std
        tf = transforms.Compose([
            transforms.Resize((size, size)),
            transforms.ToTensor(),
            transforms.Lambda(lambda t: t.expand(3, -1, -1).contiguous()),
        ])
        return lambda g: tf(g)
    if arch == "medclip":
        tf = transforms.Compose([
            transforms.Resize((size, size)),
            transforms.ToTensor(),
            transforms.Normalize([MEDCLIP_MEAN] * 3, [MEDCLIP_STD] * 3),
        ])
        return lambda g: tf(g.convert("RGB"))
    if arch == "densenet121":
        tf = transforms.Compose([
            transforms.Resize((size, size)),
            transforms.ToTensor(),
            transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
        ])
        return lambda g: tf(g.convert("RGB"))
    raise ValueError(arch)


# ================================================================= model code
def _biovilt_image_model():
    from health_multimodal.image.model.model import ImageModel
    from health_multimodal.image.model.types import ImageEncoderType
    from health_multimodal.image.model.pretrained import JOINT_FEATURE_SIZE
    return ImageModel(img_encoder_type=ImageEncoderType.RESNET50_MULTI_IMAGE,
                      joint_feature_size=JOINT_FEATURE_SIZE,
                      pretrained_model_path=None)          # real weights come from the checkpoint


class BioViLTTrunk(nn.Module):
    """CheXpert + PadChest BioViL-T: ResNet50 trunk -> avg-pool(2048) -> head."""
    def __init__(self, n):
        super().__init__()
        self.backbone = _biovilt_image_model().encoder.encoder
        self.backbone.fc = nn.Identity()
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(2048, n))

    def forward(self, x):
        f = torch.flatten(F.adaptive_avg_pool2d(self.backbone(x), (1, 1)), 1)
        return self.head(f)


class BioViLTFull(nn.Module):
    """ChestX-ray14 BioViL-T: whole image encoder -> pooled (512) or projected (128) -> head."""
    def __init__(self, n, feature="pooled", feat_dim=512):
        super().__init__()
        self.feature = feature
        self.backbone = _biovilt_image_model()
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(feat_dim, n))

    def forward(self, x):
        out = self.backbone(x)
        f = out.img_embedding if self.feature == "pooled" else out.projected_global_embedding
        return self.head(f)


class MedCLIPClassifier(nn.Module):
    def __init__(self, n):
        super().__init__()
        from medclip import MedCLIPModel, MedCLIPVisionModelViT
        m = MedCLIPModel(vision_cls=MedCLIPVisionModelViT)
        del m.text_model
        self.backbone = m
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(512, n))

    def forward(self, x):
        return self.head(self.backbone.encode_image(x))


class DenseNet121Classifier(nn.Module):
    def __init__(self, n):
        super().__init__()
        self.features = models.densenet121(weights=None).features
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(1024, n))

    def forward(self, x):
        f = F.relu(self.features(x), inplace=False)
        return self.head(F.adaptive_avg_pool2d(f, 1).flatten(1))


# ================================================================== loading
def _load(name):
    fname, arch, recipe = REGISTRY[name]
    if MODEL_STORAGE == "local":
        path = os.path.join(MODELS_DIR, fname)
        if not os.path.isfile(path):
            raise FileNotFoundError(path)
        ckpt = torch.load(path, map_location="cpu", weights_only=False)
    else:
        raise ValueError(
            "RADIOLYX_MODEL_STORAGE must be 'local'; model checkpoints are not stored in the database."
        )
    sd = ckpt["model"]
    labels = list(ckpt["labels"])
    n = len(labels)

    if arch == "biovilt":
        if any(k.startswith("backbone.encoder.") for k in sd):        # ChestX-ray14 variant
            feature = ckpt.get("feature", "pooled")
            feat_dim = int(sd["head.1.weight"].shape[1])
            model = BioViLTFull(n, feature, feat_dim)
        else:                                                          # CheXpert / PadChest variant
            model = BioViLTTrunk(n)
        size = int(ckpt.get("img_size", 448))
    elif arch == "medclip":
        model, size = MedCLIPClassifier(n), 224
    else:
        model, size = DenseNet121Classifier(n), 224

    model.load_state_dict(sd)                  # strict: any mismatch raises -> model is skipped
    model.to(device).eval()
    del ckpt, sd
    return {"model": model, "labels": labels, "recipe": recipe,
            "prep": make_prep(arch, size), "size": size, "arch": arch}


_cache, _skipped = {}, {}
_lock = threading.Lock()


def _get(name):
    if name in _cache:
        return _cache[name]
    if name in _skipped:
        return None
    try:
        _cache[name] = _load(name)
        print(f"[predict] loaded  {name}  ({_cache[name]['arch']}, {_cache[name]['size']}px, "
              f"{len(_cache[name]['labels'])} labels)")
        return _cache[name]
    except Exception as e:                      # one broken model must not stop the others
        _skipped[name] = f"{type(e).__name__}: {e}"
        print(f"[predict] SKIPPED {name}: {_skipped[name]}")
        return None


def warmup():
    """Load every model once at server start so the first request is fast."""
    with _lock:
        for name in REGISTRY:
            _get(name)
    return model_status()


def model_status():
    return {"loaded": sorted(_cache), "skipped": dict(_skipped), "device": str(device)}


# ================================================================ inference
@torch.no_grad()
def predict_all(image_path, models_to_use=None):
    """{model_name: {common_label: probability}} for every model that loaded."""
    out = {}
    with _lock:
        for name in (models_to_use or REGISTRY):
            m = _get(name)
            if m is None:
                continue
            gray = read_gray(image_path, m["recipe"])
            x = m["prep"](gray).unsqueeze(0).to(device)
            with torch.autocast(device_type=device.type, enabled=use_amp):
                logits = m["model"](x)
            probs = torch.sigmoid(logits.float())[0].cpu().tolist()
            out[name] = {canon(lab): round(p, 4) for lab, p in zip(m["labels"], probs)}
    if not out:
        raise RuntimeError(f"No model could be loaded: {_skipped}")
    return out


# ============================================================ localisation
# Grad-CAM: "which part of the image pushed this model towards this label".
# Works for the CNN models (BioViL-T x3, DenseNet121). MedCLIP is a transformer -> skipped.
# NOTE: none of the models were trained with location labels, so this is an approximate guide.
def _cam_layer(model):
    if isinstance(model, BioViLTTrunk):
        return model.backbone.layer4
    if isinstance(model, BioViLTFull):
        return model.backbone.encoder.encoder.layer4
    if isinstance(model, DenseNet121Classifier):
        return model.features
    return None


def _gradcam(model, layer, x, idxs):
    """One forward pass, one backward per label index -> list of 112x112 numpy heatmaps."""
    store, cams = {}, []

    def fwd(_m, _i, out):
        store["a"] = out
        out.register_hook(lambda g: store.__setitem__("g", g))

    handle = layer.register_forward_hook(fwd)
    try:
        with torch.enable_grad():
            model.zero_grad(set_to_none=True)
            logits = model(x.float())
            for k, i in enumerate(idxs):
                logits[0, i].backward(retain_graph=(k < len(idxs) - 1))
                a, g = store["a"].detach(), store["g"].detach()
                w = g.mean(dim=(2, 3), keepdim=True)
                cam = F.relu((w * a).sum(1, keepdim=True))
                cam = F.interpolate(cam, size=(112, 112), mode="bilinear", align_corners=False)
                cams.append(cam[0, 0].cpu().numpy())
    finally:
        handle.remove()
        model.zero_grad(set_to_none=True)
    return cams


def localize(image_path, labels, out_dir, prefix):
    """
    labels: common label names (e.g. ["Pleural Effusion", "Cardiomegaly"]).
    Returns {label: {"text":..., "regions":[...], "laterality":..., "overlay": "<file>.png", "models":[...]}}
    Overlay PNGs are written to out_dir.
    """
    from regions import consensus, analyze, overlay
    maps = {lab: [] for lab in labels}
    used = {lab: [] for lab in labels}
    with _lock:
        for name in REGISTRY:
            m = _get(name)
            layer = _cam_layer(m["model"]) if m else None
            if layer is None:
                continue
            idx = {canon(l): i for i, l in enumerate(m["labels"])}
            want = [(lab, idx[lab]) for lab in labels if lab in idx]
            if not want:
                continue
            try:
                x = m["prep"](read_gray(image_path, m["recipe"])).unsqueeze(0).to(device)
                cams = _gradcam(m["model"], layer, x, [i for _, i in want])
                for (lab, _), cam in zip(want, cams):
                    maps[lab].append(cam)
                    used[lab].append(name)
            except Exception as e:                       # localisation must never break the report
                print(f"[localize] {name} skipped: {type(e).__name__}: {e}")

    base = read_gray(image_path, "plain")
    results = {}
    for lab in labels:
        if not maps[lab]:
            continue
        heat = consensus(maps[lab])
        info = analyze(heat)
        fname = f"{prefix}_{re.sub(r'[^a-z0-9]+', '_', lab.lower())}.png"
        overlay(base, heat).save(os.path.join(out_dir, fname))
        info.update(overlay=fname, models=used[lab])
        results[lab] = info
    return results


if __name__ == "__main__":
    import sys, json
    print(json.dumps(predict_all(sys.argv[1]), indent=1))
    print(model_status())
