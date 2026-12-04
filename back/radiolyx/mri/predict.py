import os
import pickle
from functools import lru_cache
from typing import Callable

from .config import MRI_CHECKPOINTS, MRI_CLASS_LABELS, MRI_MODELS_DIR, get_model_status
from .contracts import MRIEvaluation, MRIModelScores
from .preprocessing import (
    MRIInputSpecificationUnavailable,
    MRIStudy,
    get_medclip_normalization,
    prepare_axial_tensor,
    prepare_biovilt_tensor,
    prepare_densenet_tensor,
)


class MRIInferenceNotConfigured(RuntimeError):
    pass


def model_status():
    return get_model_status()


def _checkpoint_state(model_name: str):
    import numpy as np
    import torch

    checkpoint_path = MRI_MODELS_DIR / MRI_CHECKPOINTS[model_name]["filename"]
    if not checkpoint_path.is_file():
        raise MRIInferenceNotConfigured(
            f"{MRI_CHECKPOINTS[model_name]['architecture']} checkpoint is missing: "
            f"{checkpoint_path.name}"
        )

    numpy_core = getattr(np, "_core", None)
    if numpy_core is None:
        numpy_core = np.core
    safe_globals = [
        numpy_core.multiarray.scalar,
        np.dtype,
        np.dtype(np.float64).__class__,
    ]
    try:
        with torch.serialization.safe_globals(safe_globals):
            checkpoint = torch.load(
                checkpoint_path,
                map_location="cpu",
                weights_only=True,
            )
    except (OSError, RuntimeError, ValueError, pickle.UnpicklingError) as error:
        raise MRIInferenceNotConfigured(
            f"{MRI_CHECKPOINTS[model_name]['architecture']} checkpoint "
            "could not be loaded safely."
        ) from error

    if not isinstance(checkpoint, dict) or checkpoint.get("labels") != list(
        MRI_CLASS_LABELS
    ):
        raise MRIInferenceNotConfigured(
            f"{MRI_CHECKPOINTS[model_name]['architecture']} checkpoint class order "
            "does not match the MRI labels."
        )
    state_dict = checkpoint.get("model")
    if not isinstance(state_dict, dict):
        raise MRIInferenceNotConfigured(
            f"{MRI_CHECKPOINTS[model_name]['architecture']} checkpoint does not "
            "contain a model state dictionary."
        )
    return state_dict


def _place_model(model, torch):
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    model.eval()
    return model, device


@lru_cache(maxsize=1)
def _load_medclip_model():
    import torch
    from torch import nn

    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    from medclip import MedCLIPModel, MedCLIPVisionModelViT

    class MedCLIPClassifier(nn.Module):
        def __init__(self):
            super().__init__()
            self.backbone = MedCLIPModel(vision_cls=MedCLIPVisionModelViT)
            del self.backbone.text_model
            self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(512, 3))

        def forward(self, pixel_values):
            features = self.backbone.encode_image(pixel_values)
            return self.head(features)

    model = MedCLIPClassifier()
    try:
        model.load_state_dict(
            _checkpoint_state("medclip_brats"),
            strict=True,
        )
    except (KeyError, RuntimeError, TypeError) as error:
        raise MRIInferenceNotConfigured(
            "The MedCLIP checkpoint does not match the notebook architecture."
        ) from error
    return _place_model(model, torch)


@lru_cache(maxsize=1)
def _load_biovilt_model():
    import torch
    from torch import nn
    from health_multimodal.image.model.model import ImageModel
    from health_multimodal.image.model.types import ImageEncoderType

    class BioViLTClassifier(nn.Module):
        def __init__(self):
            super().__init__()
            self.backbone = ImageModel(
                img_encoder_type=ImageEncoderType.RESNET50_MULTI_IMAGE,
                joint_feature_size=128,
            )
            self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(512, 3))

        def forward(self, pixel_values):
            output = self.backbone(pixel_values)
            return self.head(output.img_embedding)

    model = BioViLTClassifier()
    try:
        model.load_state_dict(_checkpoint_state("biovilt_brats"), strict=True)
    except (KeyError, RuntimeError, TypeError) as error:
        raise MRIInferenceNotConfigured(
            "The BioViL-T checkpoint does not match the notebook architecture."
        ) from error
    return _place_model(model, torch)


@lru_cache(maxsize=1)
def _load_densenet_model():
    import torch
    from torch import nn
    from torchvision.models import densenet121

    class DenseNetBackbone(nn.Module):
        def __init__(self):
            super().__init__()
            self.features = densenet121(weights=None).features
            self.pool = nn.AdaptiveAvgPool2d(1)

        def forward(self, pixel_values):
            features = torch.relu(self.features(pixel_values))
            return torch.flatten(self.pool(features), 1)

    class DenseNet121Classifier(nn.Module):
        def __init__(self):
            super().__init__()
            self.backbone = DenseNetBackbone()
            self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(1024, 3))

        def forward(self, pixel_values):
            return self.head(self.backbone(pixel_values))

    model = DenseNet121Classifier()
    try:
        model.load_state_dict(_checkpoint_state("densenet121_brats"), strict=True)
    except (KeyError, RuntimeError, TypeError) as error:
        raise MRIInferenceNotConfigured(
            "The DenseNet121 checkpoint does not match the notebook architecture."
        ) from error
    return _place_model(model, torch)


def _evaluate_model(
    model_name: str,
    model_loader: Callable,
    tensor_preparer: Callable,
    study: MRIStudy,
    slice_index: int,
    torch,
) -> MRIModelScores:
    model, device = model_loader()
    pixel_values = tensor_preparer(study, slice_index).to(device)
    with torch.inference_mode():
        logits = model(pixel_values)
        if tuple(logits.shape) != (1, len(MRI_CLASS_LABELS)):
            raise MRIInferenceNotConfigured(
                f"{MRI_CHECKPOINTS[model_name]['architecture']} returned an "
                "unexpected output shape."
            )
        scores = torch.sigmoid(logits)[0].detach().cpu().tolist()

    return MRIModelScores(
        model_name=model_name,
        checkpoint=MRI_CHECKPOINTS[model_name]["filename"],
        class_scores={
            label: float(score)
            for label, score in zip(MRI_CLASS_LABELS, scores, strict=True)
        },
    )


def predict_mri(study: MRIStudy, slice_index: int) -> MRIEvaluation:
    try:
        get_medclip_normalization()
        import torch

        model_specs = (
            ("biovilt_brats", _load_biovilt_model, prepare_biovilt_tensor),
            ("densenet121_brats", _load_densenet_model, prepare_densenet_tensor),
            ("medclip_brats", _load_medclip_model, prepare_axial_tensor),
        )
        model_scores = [
            _evaluate_model(
                model_name,
                model_loader,
                tensor_preparer,
                study,
                slice_index,
                torch,
            )
            for model_name, model_loader, tensor_preparer in model_specs
        ]
    except MRIInferenceNotConfigured:
        raise
    except MRIInputSpecificationUnavailable as error:
        raise MRIInferenceNotConfigured(str(error)) from error
    except (ImportError, OSError, RuntimeError, ValueError) as error:
        raise MRIInferenceNotConfigured(
            f"MRI model inference could not be initialized: {error}"
        ) from error

    mean_class_scores = {
        label: sum(model.class_scores[label] for model in model_scores)
        / len(model_scores)
        for label in MRI_CLASS_LABELS
    }
    return MRIEvaluation(
        models=model_scores,
        mean_class_scores=mean_class_scores,
    )
