import base64
import os
from io import BytesIO

from flask import Flask, jsonify, request
from pydantic import ValidationError
from werkzeug.exceptions import RequestEntityTooLarge

from mri.config import get_model_status
from mri.predict import MRIInferenceNotConfigured, model_status, predict_mri
from mri.preprocessing import (
    MRIInputSpecificationUnavailable,
    MRI_SEQUENCE_ORDER,
    get_axial_preview,
    load_mri_study,
)
from mri.reasoning import generate_mri_reasoning
from mri.report import build_mri_report
from mri.studies import (
    get_evaluation,
    get_study,
    MRIStudyNotFound,
    MRISliceEvaluationNotFound,
    store_evaluation,
    store_study,
)

MAX_UPLOAD_SIZE_BYTES = 150 * 1024 * 1024

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_SIZE_BYTES


def _uploaded_sequences():
    sequence_files = {}
    for sequence in MRI_SEQUENCE_ORDER:
        uploaded_file = request.files.get(sequence)
        if uploaded_file is None or not uploaded_file.filename:
            return None, (jsonify(error=f"Choose the {sequence.upper()} NIfTI volume."), 400)
        if not uploaded_file.stream.read(1):
            return None, (jsonify(error=f"The {sequence.upper()} upload is empty."), 400)
        uploaded_file.stream.seek(0)
        sequence_files[sequence] = uploaded_file
    return sequence_files, None


def _slice_request():
    if not request.is_json:
        return None, (jsonify(error="A JSON body is required."), 400)
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None, (jsonify(error="A JSON object is required."), 400)
    study_id = payload.get("study_id")
    slice_index = payload.get("slice_index")
    if not isinstance(study_id, str) or not study_id:
        return None, (jsonify(error="A valid MRI study identifier is required."), 400)
    if isinstance(slice_index, bool) or not isinstance(slice_index, int):
        return None, (jsonify(error="Axial slice index must be an integer."), 400)
    return (study_id, slice_index), None


def _preview_payload(study, slice_index):
    previews = get_axial_preview(study, slice_index)
    encoded = {}
    for sequence, image in previews.items():
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        encoded[sequence] = base64.b64encode(buffer.getvalue()).decode("ascii")
    return encoded


@app.get("/health")
def health():
    return jsonify(model_status())


@app.post("/api/inspect")
def inspect_study():
    sequence_files, error_response = _uploaded_sequences()
    if error_response is not None:
        return error_response
    try:
        study = load_mri_study(sequence_files)
    except MRIInputSpecificationUnavailable as error:
        return jsonify(error=str(error)), 503
    except ValueError as error:
        return jsonify(error=str(error)), 400

    study_id = store_study(study)
    return jsonify(
        study_id=study_id,
        sequences={
            sequence: study.file_names[sequence]
            for sequence in MRI_SEQUENCE_ORDER
        },
        volume_shape=list(study.volume_shape),
        voxel_spacing=list(study.voxel_spacing),
        voxel_spacing_unit=study.voxel_spacing_unit,
        orientation=list(study.orientation),
        slice_count=study.slice_count,
        slice_index=0,
        preview_pngs=_preview_payload(study, 0),
        inference_configured=get_model_status()["inference_configured"],
    )


@app.post("/api/slice")
def get_slice():
    selection, error_response = _slice_request()
    if error_response is not None:
        return error_response
    study_id, slice_index = selection
    try:
        study = get_study(study_id)
        preview_pngs = _preview_payload(study, slice_index)
    except MRIStudyNotFound as error:
        return jsonify(error=str(error).strip("'")), 404
    except ValueError as error:
        return jsonify(error=str(error)), 400
    return jsonify(
        slice_index=slice_index,
        slice_count=study.slice_count,
        preview_pngs=preview_pngs,
    )


@app.post("/api/predict")
def predict():
    selection, error_response = _slice_request()
    if error_response is not None:
        return error_response
    study_id, slice_index = selection
    try:
        study = get_study(study_id)
        evaluation = predict_mri(study, slice_index)
        store_evaluation(study_id, slice_index, evaluation)
    except MRIStudyNotFound as error:
        return jsonify(error=str(error).strip("'")), 404
    except ValueError as error:
        return jsonify(error=str(error)), 400
    except MRIInferenceNotConfigured as error:
        return jsonify(
            status="inference_not_configured",
            inference_configured=False,
            error=str(error),
            models=get_model_status()["models"],
        ), 503
    return jsonify(
        slice_index=slice_index,
        model_evaluation=evaluation.model_dump(),
    )


@app.post("/api/report")
def create_report():
    selection, error_response = _slice_request()
    if error_response is not None:
        return error_response
    study_id, slice_index = selection
    try:
        study = get_study(study_id)
        evaluation = get_evaluation(study_id, slice_index)
    except MRIStudyNotFound as error:
        return jsonify(error=str(error).strip("'")), 404
    except MRISliceEvaluationNotFound as error:
        return jsonify(error=str(error)), 409
    except ValueError as error:
        return jsonify(error=str(error)), 400

    examination_information = {
        "file_name": ", ".join(study.file_names.values()),
        "sequence_information": "FLAIR, T1ce, T2",
        "available_sequences": ["FLAIR", "T1ce", "T2"],
        "slice_index": slice_index,
        "volume_shape": list(study.volume_shape),
        "voxel_spacing": list(study.voxel_spacing),
        "voxel_spacing_unit": study.voxel_spacing_unit,
    }
    try:
        reasoning = generate_mri_reasoning(evaluation, examination_information)
    except ValidationError as error:
        app.logger.error("MedGemma returned invalid MRI reasoning: %s", error)
        return jsonify(
            error="MedGemma returned incomplete structured reasoning. Retry report generation."
        ), 502
    return jsonify(
        build_mri_report(examination_information, evaluation, reasoning)
    )


@app.errorhandler(RequestEntityTooLarge)
def handle_upload_too_large(_error):
    return jsonify(error="Combined MRI sequence uploads exceed the 150 MB limit."), 413


if __name__ == "__main__":
    port = int(os.getenv("MRI_SERVICE_PORT", "5001"))
    app.run(host="127.0.0.1", port=port, debug=False)
