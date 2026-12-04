import os
import threading
from io import BytesIO

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from flask import Flask, jsonify, request
from PIL import Image
from torchvision import transforms, models

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "Models", "ctscanModel")
MAX_UPLOAD_SIZE = 50 * 1024 * 1024
ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff"}
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

CHECKPOINTS = {
    "biovil_bonefract": "biovil_bonefract_best.pt",
    "densenet121_bonefract": "densenet121_bonefract_best.pt",
    "medclip_bonefract": "medclip_bonefract_best.pt",
}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_SIZE

_cache = {}
_lock = threading.Lock()


def _load_checkpoint(name):
    path = os.path.join(MODELS_DIR, CHECKPOINTS[name])
    if not os.path.isfile(path):
        raise FileNotFoundError(f"CT checkpoint is missing: {path}")
    checkpoint = torch.load(path, map_location="cpu", weights_only=False)
    if checkpoint.get("labels") != ["Negative", "Positive"]:
        raise ValueError("CT checkpoint labels do not match Negative/Positive.")
    state_dict = checkpoint.get("model")
    if not isinstance(state_dict, dict):
        raise ValueError("CT checkpoint does not contain a model state dictionary.")
    return state_dict


class MedCLIPClassifier(nn.Module):
    def __init__(self):
        super().__init__()
        from medclip import MedCLIPModel, MedCLIPVisionModelViT

        self.backbone = MedCLIPModel(vision_cls=MedCLIPVisionModelViT)
        del self.backbone.text_model
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(512, 2))

    def forward(self, pixel_values):
        return self.head(self.backbone.encode_image(pixel_values))


class DenseNet121Classifier(nn.Module):
    def __init__(self):
        super().__init__()
        self.features = models.densenet121(weights=None).features
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(1024, 2))

    def forward(self, pixel_values):
        features = F.relu(self.features(pixel_values), inplace=False)
        pooled = F.adaptive_avg_pool2d(features, 1).flatten(1)
        return self.head(pooled)


class BioViLTClassifier(nn.Module):
    def __init__(self):
        super().__init__()
        from health_multimodal.image.model.model import ImageModel
        from health_multimodal.image.model.types import ImageEncoderType

        self.backbone = ImageModel(
            img_encoder_type=ImageEncoderType.RESNET50,
            joint_feature_size=128,
            pretrained_model_path=None,
        )
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(2048, 2))

    def forward(self, pixel_values):
        return self.head(self.backbone(pixel_values).img_embedding)


def _prepare(name):
    if name == "medclip_bonefract":
        mean = [0.5862785803043838] * 3
        std = [0.27950088968644304] * 3
        transform = transforms.Compose([
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(mean, std),
        ])
    elif name == "densenet121_bonefract":
        transform = transforms.Compose([
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(
                [0.485, 0.456, 0.406],
                [0.229, 0.224, 0.225],
            ),
        ])
    else:
        transform = transforms.Compose([
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Lambda(lambda tensor: tensor.expand(3, -1, -1).contiguous()),
        ])
    return transform


def _load_model(name):
    if name in _cache:
        return _cache[name]
    with _lock:
        if name in _cache:
            return _cache[name]
        if name == "medclip_bonefract":
            model = MedCLIPClassifier()
        elif name == "densenet121_bonefract":
            model = DenseNet121Classifier()
        else:
            model = BioViLTClassifier()
        model.load_state_dict(_load_checkpoint(name), strict=True)
        model.to(DEVICE).eval()
        _cache[name] = (model, _prepare(name))
        return _cache[name]


def _read_image(file_storage):
    extension = os.path.splitext(file_storage.filename or "")[1].lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise ValueError("Choose a PNG, JPG, BMP, or TIFF CT image.")
    image = Image.open(BytesIO(file_storage.read()))
    if image.mode != "RGB":
        image = image.convert("RGB")
    return image


@app.get("/health")
def health():
    return jsonify({
        "status": "ready",
        "modality": "ct",
        "device": str(DEVICE),
        "models": [
            {
                "name": name,
                "checkpoint": filename,
                "checkpoint_available": os.path.isfile(
                    os.path.join(MODELS_DIR, filename)
                ),
            }
            for name, filename in CHECKPOINTS.items()
        ],
    })


@app.post("/api/report")
def create_report():
    uploaded = request.files.get("image")
    if uploaded is None or not uploaded.filename:
        return jsonify(error="Send the CT image as form field 'image'."), 400
    try:
        image = _read_image(uploaded)
    except (OSError, ValueError) as error:
        return jsonify(error=str(error)), 400

    scores = {}
    try:
        with torch.inference_mode():
            for name in CHECKPOINTS:
                model, transform = _load_model(name)
                tensor = transform(image).unsqueeze(0).to(DEVICE)
                logits = model(tensor)
                positive = float(torch.sigmoid(logits)[0, 1].detach().cpu())
                scores[name] = positive
    except Exception as error:
        return jsonify(error=f"CT model inference failed: {type(error).__name__}: {error}"), 500

    mean_positive = float(np.mean(list(scores.values())))
    if mean_positive >= 0.60:
        status = "Present"
    elif mean_positive >= 0.35:
        status = "Uncertain"
    else:
        status = "Absent"

    return jsonify({
        "modality": "ct",
        "examination_overview":
            "CT image. Available image information: three-model fracture classification.",
        "models_used": list(CHECKPOINTS),
        "model_scores": scores,
        "fracture_probability": mean_positive,
        "status": status,
        "impression": [
            f"{status} model assessment of bone fracture."
            if status != "Absent"
            else "No bone-fracture model signal crossed the reporting threshold.",
            "Radiologist review of the original CT image is required.",
        ],
        "recommendations": [
            "Correlate the imaging findings with clinical examination and patient history.",
            "Radiologist review is required before clinical use.",
        ],
        "detailed_reasoning":
            "The three-model probability is a classifier output for fracture assessment "
            "and does not localize or confirm a cortical disruption. The original CT "
            "image and clinical context must be reviewed by a qualified radiologist.",
        "diagnostic_disclaimer":
            "AI-generated decision support only. This output is not a confirmed diagnosis "
            "and must be reviewed by a qualified radiologist.",
    })


@app.errorhandler(413)
def upload_too_large(_error):
    return jsonify(error="The CT image must be smaller than 50 MB."), 413


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5002, debug=False)
