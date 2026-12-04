import json
import os
import unittest
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import patch

import nibabel as nib
import numpy as np
from pydantic import ValidationError

from mri.contracts import MRIEvaluation, MRIModelScores, MRIReasoning
from mri.predict import predict_mri
from mri.preprocessing import (
    MRIStudy,
    prepare_axial_tensor,
    prepare_biovilt_tensor,
    prepare_densenet_tensor,
)
from mri.report import build_mri_report
from mri.reasoning import generate_mri_reasoning
from mri_app import app


def nifti_bytes(offset=0, affine=None, spatial_unit="unknown"):
    data = np.arange(8 * 8 * 4, dtype=np.float32).reshape((8, 8, 4)) + offset
    data[0, :, :] = 0
    image = nib.Nifti1Image(data, np.eye(4) if affine is None else affine)
    image.header.set_xyzt_units(spatial_unit)
    return image.to_bytes()


def upload_data(affine_overrides=None, unit_overrides=None):
    affine_overrides = affine_overrides or {}
    unit_overrides = unit_overrides or {}
    return {
        "flair": (
            BytesIO(
                nifti_bytes(
                    0,
                    affine_overrides.get("flair"),
                    unit_overrides.get("flair", "unknown"),
                )
            ),
            "flair.nii",
        ),
        "t1ce": (
            BytesIO(
                nifti_bytes(
                    1,
                    affine_overrides.get("t1ce"),
                    unit_overrides.get("t1ce", "unknown"),
                )
            ),
            "t1ce.nii",
        ),
        "t2": (
            BytesIO(
                nifti_bytes(
                    2,
                    affine_overrides.get("t2"),
                    unit_overrides.get("t2", "unknown"),
                )
            ),
            "t2.nii",
        ),
    }


class MriApiTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_health_reports_checkpoints_and_unconfigured_normalization(self):
        with patch.dict(
            os.environ,
            {"RADIOLYX_MRI_MEDCLIP_MEAN": "", "RADIOLYX_MRI_MEDCLIP_STD": ""},
        ):
            response = self.client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json["inference_configured"])
        self.assertFalse(response.json["normalization_values_configured"])
        self.assertEqual(
            response.json["class_labels"],
            ["NCR_NET", "Edema", "Enhancing"],
        )
        self.assertEqual(
            response.json["selected_inference_model"],
            "three_model_mean",
        )
        self.assertEqual(len(response.json["models"]), 3)
        self.assertTrue(
            all(model["checkpoint_available"] for model in response.json["models"])
        )

    def test_model_preprocessing_uses_each_training_transform(self):
        import torch

        shape = (4, 6, 2)
        study = MRIStudy(
            sequence_volumes=np.stack(
                [
                    np.zeros(shape, dtype=np.uint8),
                    np.full(shape, 127, dtype=np.uint8),
                    np.full(shape, 255, dtype=np.uint8),
                ]
            ),
            voxel_spacing=(1.0, 1.0, 1.0),
            voxel_spacing_unit="mm",
            orientation=("R", "A", "S"),
            affine=np.eye(4),
            file_names={},
        )

        with patch.dict(
            os.environ,
            {
                "RADIOLYX_MRI_MEDCLIP_MEAN": "0.07960939407348633",
                "RADIOLYX_MRI_MEDCLIP_STD": "0.18235765397548676",
            },
        ):
            biovilt = prepare_biovilt_tensor(study, 0)
            densenet = prepare_densenet_tensor(study, 0)
            medclip = prepare_axial_tensor(study, 0)

        self.assertEqual(tuple(biovilt.shape), (1, 3, 224, 224))
        self.assertTrue(torch.allclose(biovilt[0, :, 100, 100], torch.tensor([0.0, 127 / 255, 1.0])))
        self.assertAlmostEqual(
            float(densenet[0, 0, 100, 100]),
            (0.0 - 0.485) / 0.229,
            places=5,
        )
        self.assertAlmostEqual(
            float(densenet[0, 1, 100, 100]),
            (127 / 255 - 0.456) / 0.224,
            places=5,
        )
        self.assertAlmostEqual(
            float(medclip[0, 2, 100, 100]),
            (1.0 - 0.07960939407348633) / 0.18235765397548676,
            places=5,
        )

    def test_prediction_returns_separate_scores_from_all_three_models(self):
        import torch

        class FixedLogits:
            def __init__(self, values):
                self.logits = torch.tensor([values], dtype=torch.float32)

            def __call__(self, pixel_values):
                return self.logits.to(pixel_values.device).expand(
                    pixel_values.shape[0], -1
                )

        study = MRIStudy(
            sequence_volumes=np.zeros((3, 2, 2, 1), dtype=np.uint8),
            voxel_spacing=(1.0, 1.0, 1.0),
            voxel_spacing_unit="mm",
            orientation=("R", "A", "S"),
            affine=np.eye(4),
            file_names={},
        )
        device = torch.device("cpu")
        dummy_tensor = torch.zeros((1, 3, 224, 224))
        with (
            patch.dict(
                os.environ,
                {
                    "RADIOLYX_MRI_MEDCLIP_MEAN": "0.07960939407348633",
                    "RADIOLYX_MRI_MEDCLIP_STD": "0.18235765397548676",
                },
            ),
            patch(
                "mri.predict._load_biovilt_model",
                return_value=(FixedLogits([0.0, 1.0, 2.0]), device),
            ),
            patch(
                "mri.predict._load_densenet_model",
                return_value=(FixedLogits([1.0, 2.0, 3.0]), device),
            ),
            patch(
                "mri.predict._load_medclip_model",
                return_value=(FixedLogits([2.0, 3.0, 4.0]), device),
            ),
            patch("mri.predict.prepare_biovilt_tensor", return_value=dummy_tensor),
            patch("mri.predict.prepare_densenet_tensor", return_value=dummy_tensor),
            patch("mri.predict.prepare_axial_tensor", return_value=dummy_tensor),
        ):
            evaluation = predict_mri(study, 0)

        self.assertEqual(
            [model.model_name for model in evaluation.models],
            ["biovilt_brats", "densenet121_brats", "medclip_brats"],
        )
        self.assertEqual(
            [model.checkpoint for model in evaluation.models],
            [
                "biovilt_brats_best.pt",
                "densenet121_brats_best.pt",
                "medclip_brats_best.pt",
            ],
        )
        self.assertAlmostEqual(
            evaluation.models[0].class_scores["NCR_NET"],
            0.5,
            places=6,
        )
        self.assertGreater(
            evaluation.models[2].class_scores["Enhancing"],
            evaluation.models[0].class_scores["Enhancing"],
        )
        for label in ("NCR_NET", "Edema", "Enhancing"):
            expected_mean = sum(
                model.class_scores[label] for model in evaluation.models
            ) / 3
            self.assertAlmostEqual(
                evaluation.mean_class_scores[label],
                expected_mean,
                places=7,
            )

    def test_inspection_requires_all_three_sequences(self):
        response = self.client.post(
            "/api/inspect",
            data={"flair": (BytesIO(nifti_bytes()), "flair.nii")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("T1CE", response.json["error"])

    def test_inspection_rejects_misaligned_voxel_grids(self):
        mismatched_affine = np.eye(4)
        mismatched_affine[0, 3] = 3
        response = self.client.post(
            "/api/inspect",
            data=upload_data({"t2": mismatched_affine}),
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("matching voxel grids", response.json["error"])

    def test_inspection_rejects_mismatched_spatial_units(self):
        response = self.client.post(
            "/api/inspect",
            data=upload_data(unit_overrides={"t2": "mm"}),
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("spatial units", response.json["error"])

    def test_inspection_returns_axial_slice_preview_and_metadata(self):
        response = self.client.post(
            "/api/inspect",
            data=upload_data(),
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["slice_count"], 4)
        self.assertEqual(response.json["volume_shape"], [8, 8, 4])
        self.assertEqual(response.json["voxel_spacing_unit"], "unknown")
        self.assertEqual(set(response.json["preview_pngs"]), {"flair", "t1ce", "t2"})
        self.assertTrue(response.json["study_id"])

    def test_slice_endpoint_rejects_out_of_range_index(self):
        inspection = self.client.post(
            "/api/inspect",
            data=upload_data(),
            content_type="multipart/form-data",
        )
        response = self.client.post(
            "/api/slice",
            json={"study_id": inspection.json["study_id"], "slice_index": 4},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("between 0 and 3", response.json["error"])

    def test_predict_stays_disabled_without_exact_normalization(self):
        inspection = self.client.post(
            "/api/inspect",
            data=upload_data(),
            content_type="multipart/form-data",
        )
        with patch.dict(
            os.environ,
            {"RADIOLYX_MRI_MEDCLIP_MEAN": "", "RADIOLYX_MRI_MEDCLIP_STD": ""},
        ):
            response = self.client.post(
                "/api/predict",
                json={"study_id": inspection.json["study_id"], "slice_index": 0},
            )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["status"], "inference_not_configured")

    def test_report_requires_a_cached_real_prediction(self):
        inspection = self.client.post(
            "/api/inspect",
            data=upload_data(),
            content_type="multipart/form-data",
        )
        with patch("mri_app.generate_mri_reasoning") as reasoning:
            response = self.client.post(
                "/api/report",
                json={"study_id": inspection.json["study_id"], "slice_index": 0},
            )

        self.assertEqual(response.status_code, 409)
        self.assertIn("Analyze this axial slice", response.json["error"])
        reasoning.assert_not_called()

    def test_medgemma_receives_limited_sequences_and_unassessed_findings(self):
        evaluation = MRIEvaluation(
            models=[
                MRIModelScores(
                    model_name=model_name,
                    checkpoint=f"{model_name}.pt",
                    class_scores={"NCR_NET": 0.1, "Edema": 0.6, "Enhancing": 0.4},
                )
                for model_name in (
                    "biovilt_brats",
                    "densenet121_brats",
                    "medclip_brats",
                )
            ],
            mean_class_scores={"NCR_NET": 0.1, "Edema": 0.6, "Enhancing": 0.4},
        )
        output = {
            "clinical_reasoning": {
                "impression": "Classification scores do not establish imaging findings or a diagnosis.",
                "differentials_and_next_steps": (
                    "The supplied data cannot assess the listed differentials. "
                    "A radiologist should review the original MRI sequences before clinical use."
                ),
            },
            "patient_summary": (
                "A computer program produced scores from one MRI slice. "
                "These scores do not confirm a condition. A radiologist needs to review "
                "the original images before conclusions are made."
            ),
            "limitations": "No masks, tumor location, volumes, or clinical details were supplied.",
            "priority": "Priority Review",
        }
        captured = {}

        class FakeOllamaClient:
            def __init__(self, **_kwargs):
                pass

            def chat(self, **kwargs):
                captured.update(kwargs)
                return SimpleNamespace(
                    message=SimpleNamespace(content=json.dumps(output))
                )

        with patch.dict(
            "sys.modules",
            {"ollama": SimpleNamespace(Client=FakeOllamaClient)},
        ):
            reasoning = generate_mri_reasoning(
                evaluation,
                {
                    "sequence_information": "FLAIR, T1ce, T2",
                    "available_sequences": ["FLAIR", "T1ce", "T2"],
                },
            )

        self.assertTrue(
            all(finding.status == "Not assessed" for finding in reasoning.findings)
        )
        self.assertEqual(
            [finding.label for finding in reasoning.findings],
            ["Edema (ED)", "NCR (Core)", "Enhancing (ET)"],
        )
        unsupported_finding = reasoning.model_dump()
        unsupported_finding["findings"][0]["status"] = "Present"
        with self.assertRaises(ValidationError):
            MRIReasoning.model_validate(unsupported_finding)
        user_input = json.loads(captured["messages"][1]["content"])
        self.assertEqual(user_input["available_sequences"], ["FLAIR", "T1ce", "T2"])
        self.assertEqual(user_input["report_score_threshold"], 0.45)
        self.assertEqual(
            [
                entry["class_label"]
                for entry in user_input["classes_above_display_threshold"]
            ],
            ["Edema"],
        )
        self.assertIn("Do not make claims about DWI, ADC, SWI", captured["messages"][0]["content"])
        self.assertFalse(captured["think"])
        self.assertNotIn("findings", captured["format"]["properties"])
        report = build_mri_report(
            {"sequence_information": "FLAIR, T1ce, T2"},
            evaluation,
            reasoning,
        )
        self.assertEqual(report["score_display_threshold"], 0.45)
        self.assertIn("Edema (60.0%)", report["findings_interpretation"])
        self.assertNotIn("NCR/NET", report["findings_interpretation"])
        self.assertNotIn("Enhancing", report["findings_interpretation"])
        self.assertIn("Edema", report["patient_summary"])
        at_threshold = MRIEvaluation(
            models=[
                MRIModelScores(
                    model_name=model.model_name,
                    checkpoint=model.checkpoint,
                    class_scores={
                        "NCR_NET": 0.1,
                        "Edema": 0.45,
                        "Enhancing": 0.4,
                    },
                )
                for model in evaluation.models
            ],
            mean_class_scores={
                "NCR_NET": 0.1,
                "Edema": 0.45,
                "Enhancing": 0.4,
            },
        )
        report_at_threshold = build_mri_report(
            {"sequence_information": "FLAIR, T1ce, T2"},
            at_threshold,
            reasoning,
        )
        self.assertIn(
            "No classifier mean exceeded 45%",
            report_at_threshold["findings_interpretation"],
        )
        self.assertNotIn("Edema", report_at_threshold["findings_interpretation"])

    def test_report_surfaces_invalid_medgemma_output_as_bad_gateway(self):
        study = MRIStudy(
            sequence_volumes=np.zeros((3, 2, 2, 1), dtype=np.uint8),
            voxel_spacing=(1.0, 1.0, 1.0),
            voxel_spacing_unit="mm",
            orientation=("R", "A", "S"),
            affine=np.eye(4),
            file_names={"flair": "f.nii", "t1ce": "c.nii", "t2": "t.nii"},
        )
        evaluation = MRIEvaluation(
            models=[
                MRIModelScores(
                    model_name="biovilt_brats",
                    checkpoint="biovilt_brats_best.pt",
                    class_scores={"NCR_NET": 0.1, "Edema": 0.2, "Enhancing": 0.3},
                ),
                MRIModelScores(
                    model_name="densenet121_brats",
                    checkpoint="densenet121_brats_best.pt",
                    class_scores={"NCR_NET": 0.1, "Edema": 0.2, "Enhancing": 0.3},
                ),
                MRIModelScores(
                    model_name="medclip_brats",
                    checkpoint="medclip_brats_best.pt",
                    class_scores={"NCR_NET": 0.1, "Edema": 0.2, "Enhancing": 0.3},
                )
            ],
            mean_class_scores={"NCR_NET": 0.1, "Edema": 0.2, "Enhancing": 0.3},
        )
        with self.assertRaises(ValidationError) as validation_error:
            MRIReasoning.model_validate({})
        with (
            patch("mri_app.get_study", return_value=study),
            patch("mri_app.get_evaluation", return_value=evaluation),
            patch(
                "mri_app.generate_mri_reasoning",
                side_effect=validation_error.exception,
            ),
        ):
            response = self.client.post(
                "/api/report",
                json={"study_id": "valid-study", "slice_index": 0},
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("incomplete structured reasoning", response.json["error"])

    def test_invalid_upload_suffix_is_rejected(self):
        response = self.client.post(
            "/api/inspect",
            data={
                "flair": (BytesIO(nifti_bytes()), "flair.png"),
                "t1ce": (BytesIO(nifti_bytes()), "t1ce.nii"),
                "t2": (BytesIO(nifti_bytes()), "t2.nii"),
            },
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("FLAIR must be a .nii or .nii.gz", response.json["error"])


if __name__ == "__main__":
    unittest.main()
