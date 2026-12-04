import math
import os
from importlib.util import find_spec
from pathlib import Path

MRI_MODELS_DIR = Path(__file__).resolve().parent.parent / "Models" / "MRI-Models"
MRI_CLASS_LABELS = ("NCR_NET", "Edema", "Enhancing")
MRI_REPORT_SCORE_THRESHOLD = 0.45
MRI_CHECKPOINTS = {
    "biovilt_brats": {
        "architecture": "BioViL-T",
        "filename": "biovilt_brats_best.pt",
    },
    "densenet121_brats": {
        "architecture": "DenseNet121",
        "filename": "densenet121_brats_best.pt",
    },
    "medclip_brats": {
        "architecture": "MedCLIP",
        "filename": "medclip_brats_best.pt",
    },
}
MRI_CONFIRMED_TRAINING_SPECIFICATIONS = (
    "All three trained classifiers use BraTS 2021 FLAIR, T1ce, T2 axial slices in that channel order.",
    "It reads float32 volumes, takes axial slices with [:, :, z], and applies np.rot90 without reorientation or resampling.",
    "Each sequence is independently clipped to its positive-voxel 1st-99th percentiles, scaled to uint8, then stacked as three channels.",
    "Evaluation resizes slices to 224x224 and converts to tensors; BioViL-T uses [0,1] inputs, DenseNet121 uses ImageNet mean/std, and MedCLIP uses its recovered training mean/std.",
    "Each checkpoint has the same NCR_NET, Edema, Enhancing output order and emits three logits trained with BCEWithLogitsLoss; sigmoid is applied independently for each model.",
    "Training labels are per-slice presence from segmentation values 1, 2, and 4; up to six tumor and two normal slices are selected per patient.",
    "Inference should evaluate each radiologist-selected axial slice independently; no whole-volume score aggregation is defined.",
    "The app computes an equal-weight, per-class arithmetic mean of the three sigmoid scores for the selected slice and retains each model score.",
    "This app-level mean is not a validated or calibrated ensemble; no chest-X-ray classification thresholds are applied to MRI.",
)
MRI_INPUT_SPECIFICATION_REQUIREMENTS = (
    "Configure the verified MedCLIP training MEAN and STD in RADIOLYX_MRI_MEDCLIP_MEAN and RADIOLYX_MRI_MEDCLIP_STD.",
)
MRI_MODEL_EVALUATION_NOTE = (
    "BioViL-T, DenseNet121, and MedCLIP are evaluated independently on the selected slice. "
    "Their sigmoid scores are averaged equally per class; individual scores remain available."
)


def _normalization_configured() -> bool:
    try:
        mean = float(os.getenv("RADIOLYX_MRI_MEDCLIP_MEAN", ""))
        std = float(os.getenv("RADIOLYX_MRI_MEDCLIP_STD", ""))
    except ValueError:
        return False
    return math.isfinite(mean) and math.isfinite(std) and std > 0


def get_model_status():
    models = [
        {
            "name": name,
            "architecture": metadata["architecture"],
            "checkpoint": metadata["filename"],
            "checkpoint_available": (MRI_MODELS_DIR / metadata["filename"]).is_file(),
            "labels": list(MRI_CLASS_LABELS),
        }
        for name, metadata in MRI_CHECKPOINTS.items()
    ]
    missing_checkpoints = [
        model["checkpoint"]
        for model in models
        if not model["checkpoint_available"]
    ]
    normalization_configured = _normalization_configured()
    missing_dependencies = [
        module
        for module in (
            "nibabel",
            "torch",
            "torchvision",
            "medclip",
            "health_multimodal",
        )
        if find_spec(module) is None
    ]
    inference_configured = (
        not missing_checkpoints
        and normalization_configured
        and not missing_dependencies
    )
    requirements = (
        []
        if normalization_configured
        else list(MRI_INPUT_SPECIFICATION_REQUIREMENTS)
    )
    if missing_dependencies:
        requirements.append(
            "Install the MRI runtime dependencies: " + ", ".join(missing_dependencies)
        )
    if missing_checkpoints:
        requirements.append(
            "Add the missing MRI checkpoints: " + ", ".join(missing_checkpoints)
        )

    return {
        "modality": "mri",
        "inference_configured": inference_configured,
        "models": models,
        "class_labels": list(MRI_CLASS_LABELS),
        "selected_inference_model": "three_model_mean",
        "training_specifications": list(MRI_CONFIRMED_TRAINING_SPECIFICATIONS),
        "input_specification_requirements": requirements,
        "normalization_values_configured": normalization_configured,
        "missing_python_dependencies": missing_dependencies,
        "validation_status": "not_clinically_validated",
        "additional_model_note": MRI_MODEL_EVALUATION_NOTE,
        "reason": (
            "The verified MedCLIP training MEAN and STD must be configured before inference."
            if not normalization_configured
            else (
                "MRI runtime dependencies are missing: "
                + ", ".join(missing_dependencies)
                if missing_dependencies
                else (
                    "MRI checkpoints are missing: " + ", ".join(missing_checkpoints)
                    if missing_checkpoints
                    else (
                        "All three MRI classifiers are configured for selected-slice "
                        "evaluation with an equal-weight per-class mean. The mean is "
                        "not clinically validated."
                    )
                )
            )
        ),
    }
