import math
from typing import Annotated, Literal, TypeAlias

from pydantic import BaseModel, Field, field_validator, model_validator

from .config import MRI_CLASS_LABELS


class MRIModelScores(BaseModel):
    model_name: Literal["biovilt_brats", "densenet121_brats", "medclip_brats"]
    checkpoint: str
    class_scores: dict[str, float]

    @field_validator("class_scores")
    @classmethod
    def validate_class_scores(cls, scores):
        if set(scores) != set(MRI_CLASS_LABELS):
            raise ValueError("Scores must contain exactly the configured MRI classes.")
        if any(
            not math.isfinite(score) or score < 0 or score > 1
            for score in scores.values()
        ):
            raise ValueError("MRI class scores must be finite probabilities.")
        return scores


class MRIEvaluation(BaseModel):
    models: list[MRIModelScores]
    mean_class_scores: dict[str, float]

    @field_validator("models")
    @classmethod
    def validate_models(cls, models):
        names = [model.model_name for model in models]
        expected = {"biovilt_brats", "densenet121_brats", "medclip_brats"}
        if set(names) != expected or len(names) != len(expected):
            raise ValueError(
                "MRI evaluation must include all three unique model outputs."
            )
        return models

    @field_validator("mean_class_scores")
    @classmethod
    def validate_mean_class_scores(cls, scores):
        if set(scores) != set(MRI_CLASS_LABELS):
            raise ValueError(
                "Mean scores must contain exactly the configured MRI classes."
            )
        if any(
            not math.isfinite(score) or score < 0 or score > 1
            for score in scores.values()
        ):
            raise ValueError("Mean MRI class scores must be finite probabilities.")
        return scores

    @model_validator(mode="after")
    def validate_mean_matches_model_scores(self):
        for label in MRI_CLASS_LABELS:
            expected_mean = sum(
                model.class_scores[label] for model in self.models
            ) / len(self.models)
            if not math.isclose(
                self.mean_class_scores[label],
                expected_mean,
                rel_tol=0,
                abs_tol=1e-7,
            ):
                raise ValueError(
                    f"Mean score for {label} must equal the arithmetic mean of model scores."
                )
        return self


MRIShortText: TypeAlias = Annotated[str, Field(max_length=240)]
MRIPatientSummary: TypeAlias = Annotated[str, Field(max_length=500)]
MRILimitation: TypeAlias = Annotated[str, Field(max_length=300)]
MRIFindingObservation: TypeAlias = Literal[
    "Not assessed: no segmentation mask, volume, or location was supplied."
]


class MRIFinding(BaseModel):
    label: Literal["Edema (ED)", "NCR (Core)", "Enhancing (ET)"]
    observation: MRIFindingObservation
    status: Literal["Present", "Absent", "Not assessed"]


class MRIClinicalReasoning(BaseModel):
    impression: MRIShortText
    differentials_and_next_steps: Annotated[str, Field(max_length=500)]


class MRIReasoningText(BaseModel):
    clinical_reasoning: MRIClinicalReasoning
    patient_summary: MRIPatientSummary
    limitations: MRILimitation
    priority: Literal["Routine", "Priority Review"]


class MRIReasoning(MRIReasoningText):
    findings: Annotated[list[MRIFinding], Field(min_length=3, max_length=3)]

    @model_validator(mode="after")
    def normalize_finding_order(self):
        expected = ["Edema (ED)", "NCR (Core)", "Enhancing (ET)"]
        findings_by_label = {finding.label: finding for finding in self.findings}
        if len(findings_by_label) != len(expected):
            raise ValueError("MRI findings must include each required label exactly once.")
        self.findings = [findings_by_label[label] for label in expected]
        if any(finding.status != "Not assessed" for finding in self.findings):
            raise ValueError(
                "Segmentation findings cannot be confirmed from classification scores."
            )
        return self
