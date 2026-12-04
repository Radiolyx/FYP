import json
import os

from .config import MRI_CLASS_LABELS, MRI_REPORT_SCORE_THRESHOLD
from .contracts import MRIEvaluation, MRIFinding, MRIReasoning, MRIReasoningText

MODEL_NAME = "medgemma1.5:4b"

SYSTEM = """You are a neuroradiology reporting assistant. Write a DRAFT brain MRI report for review by a
radiologist. You receive sequence and slice metadata plus per-slice classification scores from three models;
you do not receive MRI pixels, segmentation masks, lesion volumes, tumor location, or patient clinical details.

RULES
1. Use volumes and locations exactly as given in the input. Never estimate, calculate, or invent them. If
   missing, say "Not assessed".
2. Discuss only sequences listed in available_sequences. Do not make claims about DWI, ADC, SWI, perfusion,
   or other unlisted sequences.
3. Do not invent symptoms, history, names, measurements, or imaging findings. Missing information is
   "Not assessed".
4. The current input contains classification scores only. These are not segmentation masks or direct visual
   findings. Never treat a score threshold as proof of presence or absence, or as a volume.
5. In clinical_reasoning and patient_summary, discuss only classes included in
   classes_above_display_threshold. Explain these as model signals only, not disease or confirmed imaging
   findings. The threshold is a display filter, not a validated clinical cutoff.
6. Do not infer tumor type, grade, or diagnosis from classifier scores. Do not claim that a lesion is
   malignant, an abscess, metastasis, lymphoma, or demyelination. Explain that these differentials cannot
   be assessed from the supplied data.
7. Preserve any supplied score values exactly when discussing them; call them uncalibrated model scores
   for the selected slice.
8. State that the original images require radiologist review. "Priority Review" means human review is
   required before clinical use; it is not emergency triage.

REASONING
a. Describe only the supplied above-threshold classifier classes; volumes and locations are "Not assessed".
b. State that these model scores do not establish an imaging finding or diagnosis.
c. State that clinical differentials cannot be assessed from the supplied data and sequences.
d. Recommend review of the original MRI by a radiologist; do not prescribe treatment.

OUTPUT
Return only valid JSON matching the provided schema. The application adds deterministic "Not assessed"
segmentation findings after your response; do not generate a findings list.
Keep the impression to 2-3 concise sentences, differentials_and_next_steps to 3-4 concise sentences,
and patient_summary to 3-4 calm, plain-language sentences without jargon. Set priority to
"Priority Review" because clinical prioritization cannot be established from these inputs."""


def generate_mri_reasoning(
    evaluation: MRIEvaluation,
    examination_information: dict[str, object] | None = None,
) -> MRIReasoning:
    if not evaluation.models:
        raise ValueError("MedGemma reasoning requires genuine MRI model outputs.")

    import ollama

    client = ollama.Client(
        host=os.getenv("OLLAMA_HOST"),
        timeout=float(os.getenv("RADIOLYX_LLM_TIMEOUT", "30")),
    )
    response = client.chat(
        model=MODEL_NAME,
        messages=[
            {"role": "system", "content": SYSTEM},
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "examination_information": examination_information or {},
                        "available_sequences": (examination_information or {}).get(
                            "available_sequences", []
                        ),
                        "report_score_threshold": MRI_REPORT_SCORE_THRESHOLD,
                        "classes_above_display_threshold": [
                            {
                                "class_label": label,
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
                            if evaluation.mean_class_scores[label]
                            > MRI_REPORT_SCORE_THRESHOLD
                        ],
                    }
                ),
            },
        ],
        format=MRIReasoningText.model_json_schema(),
        think=False,
        keep_alive="5m",
        options={"temperature": 0.0, "num_ctx": 4096, "num_predict": 900},
    )
    narrative = MRIReasoningText.model_validate_json(response.message.content)
    return MRIReasoning(
        findings=[
            MRIFinding(
                label=label,
                observation=(
                    "Not assessed: no segmentation mask, volume, or location was supplied."
                ),
                status="Not assessed",
            )
            for label in ("Edema (ED)", "NCR (Core)", "Enhancing (ET)")
        ],
        **narrative.model_dump(),
    )
