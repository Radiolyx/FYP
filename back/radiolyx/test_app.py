import os
import tempfile
import unittest
from io import BytesIO
from unittest.mock import patch

from werkzeug.datastructures import FileStorage

from app import app, run_pipeline


class RunPipelineTests(unittest.TestCase):
    def test_health_endpoint_reports_model_status(self):
        response = app.test_client().get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "ready")
        self.assertIn("models", response.json)

    def test_api_report_processes_image_without_retaining_it(self):
        with tempfile.TemporaryDirectory() as upload_dir:
            with (
                patch("app.UPLOAD_DIR", upload_dir),
                patch("app.predict_all", return_value={"model": {}}),
                patch("app.generate_report", return_value={"findings": []}),
            ):
                response = app.test_client().post(
                    "/api/report",
                    data={"image": (BytesIO(b"test image"), "study.png")},
                    content_type="multipart/form-data",
                )

            self.assertEqual(response.status_code, 200)
            self.assertNotIn("image_name", response.json)
            self.assertEqual(os.listdir(upload_dir), [])

    def test_api_upload_is_removed_after_analysis(self):
        image = FileStorage(stream=BytesIO(b"test image"), filename="study.png")
        with tempfile.TemporaryDirectory() as upload_dir:
            with (
                patch("app.UPLOAD_DIR", upload_dir),
                patch("app.predict_all", return_value={"model": {}}),
                patch("app.generate_report", return_value={"findings": []}),
            ):
                report = run_pipeline(image)

            self.assertNotIn("image_name", report)
            self.assertEqual(os.listdir(upload_dir), [])

    def test_standalone_report_retains_the_uploaded_image(self):
        image = FileStorage(stream=BytesIO(b"test image"), filename="study.png")
        with tempfile.TemporaryDirectory() as upload_dir:
            with (
                patch("app.UPLOAD_DIR", upload_dir),
                patch("app.predict_all", return_value={"model": {}}),
                patch("app.generate_report", return_value={"findings": []}),
            ):
                report = run_pipeline(image, retain_image=True)

            self.assertTrue(os.path.isfile(os.path.join(upload_dir, report["image_name"])))

    def test_api_upload_is_removed_when_inference_fails(self):
        image = FileStorage(stream=BytesIO(b"test image"), filename="study.png")
        with tempfile.TemporaryDirectory() as upload_dir:
            with (
                patch("app.UPLOAD_DIR", upload_dir),
                patch("app.predict_all", side_effect=RuntimeError("inference failed")),
            ):
                with self.assertRaisesRegex(RuntimeError, "inference failed"):
                    run_pipeline(image)

            self.assertEqual(os.listdir(upload_dir), [])


if __name__ == "__main__":
    unittest.main()
