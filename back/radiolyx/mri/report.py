from .config import MRI_CLASS_LABELS, MRI_REPORT_SCORE_THRESHOLD
from .contracts import MRIEvaluation, MRIReasoning


CLASS_DISPLAY_NAMES = {
    "NCR_NET": "NCR/NET",
    "Edema": "Edema",
    "Enhancing": "Enhancing",
}


def _score_interpretation(evaluation: MRIEvaluation) -> tuple[str, str]:
    threshold_percent = f"{MRI_REPORT_SCORE_THRESHOLD * 100:.0f}%"
    above_threshold = [
        (label, evaluation.mean_class_scores[label])
        for label in MRI_CLASS_LABELS
        if evaluation.mean_class_scores[label] > MRI_REPORT_SCORE_THRESHOLD
    ]
    if not above_threshold:
        return (
            f"No classifier mean exceeded {threshold_percent} on this selected slice. "
            "This display filter does not rule out disease.",
            f"No class score exceeded {threshold_percent} on this selected slice. "
            "This does not mean the MRI is normal. A radiologist must review the images "
            "before making a diagnosis.",
        )

    scores = ", ".join(
        f"{CLASS_DISPLAY_NAMES[label]} ({score * 100:.1f}%)"
        for label, score in above_threshold
    )
    return (
        f"Selected-slice classifier means above {threshold_percent}: {scores}. "
        "These uncalibrated signals are not confirmed imaging findings or diagnoses.",
        f"The models scored above {threshold_percent} for {scores} on this selected slice. "
        "These computer-generated signals are not confirmed diseases or measurements. "
        "A radiologist must review the full MRI before making a diagnosis.",
    )


def build_mri_report(
    examination_information: dict[str, object],
    evaluation: MRIEvaluation,
    reasoning: MRIReasoning,
):
    if not evaluation.models:
        raise ValueError("An MRI report requires genuine model evaluation results.")

    class_results = {
        label: {
            "mean_score": evaluation.mean_class_scores[label],
            "model_scores": [
                {
                    "model_name": model.model_name,
                    "score": model.class_scores[label],
                }
                for model in evaluation.models
            ],
        }
        for label in MRI_CLASS_LABELS
    }
    findings_interpretation, patient_summary = _score_interpretation(evaluation)
    threshold_percent = f"{MRI_REPORT_SCORE_THRESHOLD * 100:.0f}%"
    next_steps = (
        "These classifier scores cannot establish a diagnosis or rule out disease. "
        "A radiologist should review the original MRI before clinical use."
    )
    threshold_limitation = (
        f"Only classes with a three-model mean strictly above {threshold_percent} are displayed; "
        "this is a display filter, not a validated clinical cutoff."
    )
    ai_reasoning = reasoning.model_dump()
    ai_reasoning["clinical_reasoning"] = {
        "impression": findings_interpretation,
        "differentials_and_next_steps": next_steps,
    }
    ai_reasoning["patient_summary"] = patient_summary
    ai_reasoning["limitations"] = threshold_limitation
    return {
        "modality": "mri",
        "examination_overview": {
            "file_name": examination_information.get("file_name", "Unavailable"),
            "sequence_information": examination_information.get(
                "sequence_information", "Unavailable"
            ),
            "slice_index": examination_information.get("slice_index", 0),
            "volume_shape": examination_information.get("volume_shape", []),
            "voxel_spacing": examination_information.get("voxel_spacing", []),
            "voxel_spacing_unit": examination_information.get(
                "voxel_spacing_unit", "unknown"
            ),
        },
        "model_evaluation": evaluation.model_dump(),
        "class_results": class_results,
        "score_display_threshold": MRI_REPORT_SCORE_THRESHOLD,
        "ai_reasoning": ai_reasoning,
        "findings_interpretation": findings_interpretation,
        "limitations": [
            "Model outputs are classification scores, not segmentation masks; no tumor localization or volume is produced.",
            "MedGemma receives sequence metadata and model scores, not MRI pixels, so visual findings cannot be independently assessed.",
            "Scores apply only to the selected axial slice; no whole-volume aggregation is defined.",
            threshold_limitation,
        ],
        "recommendations": [
            "A radiologist should review the original MRI before clinical use."
        ],
        "priority": reasoning.priority,
        "patient_summary": patient_summary,
        "diagnostic_disclaimer": (
            "AI-generated classification outputs are decision support only and are not a "
            "confirmed diagnosis. Review the original MRI and correlate clinically."
        ),
    }
