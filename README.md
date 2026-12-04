# Radiolyx development

Start the frontend and NestJS backend from the project root:

```powershell
npm run dev
```

When NestJS starts, it launches separate X-ray and MRI API processes as managed
child processes. They use Python 3.11 and the dependencies installed in the
Radiolyx Python environment. Set `XRAY_PYTHON_EXECUTABLE` and/or
`MRI_PYTHON_EXECUTABLE` if `python` is not available on `PATH`.

Checkpoints stay local and are not uploaded or stored in PostgreSQL. X-ray
checkpoints are in `back/radiolyx/Models/Xray-Models`; MRI checkpoints are
isolated in `back/radiolyx/Models/MRI-Models`. Set
`RADIOLYX_MODEL_STORAGE=local` in `back/.env` to make the X-ray storage mode
explicit. Restart the backend after changing checkpoint files.

The MRI page and authenticated API evaluate the BioViL-T, DenseNet121, and
MedCLIP checkpoints on the radiologist-selected BraTS axial slice. The
notebooks specify the shared three-sequence input (FLAIR, T1ce, T2), 224x224
resize, percentile-to-uint8 preprocessing, and three class labels.
Each model uses its own evaluation transform: BioViL-T receives `[0,1]` tensors,
DenseNet121 uses ImageNet mean/std, and MedCLIP uses its recovered training
normalization. The exact MedCLIP values were reproduced from the preserved
training split and cached images:
`MEAN=0.07960939407348633` and `STD=0.18235765397548676`. The calculation and
verification provenance are recorded in
[`training_normalization.json`](./back/radiolyx/mri/training_normalization.json).
The MedCLIP notebook itself has no execution outputs; its `0.5` values are
initial placeholders overwritten by the training-sample calculation.
The separately shared four-class notebook snapshot's hard-coded
`0.5862785803043838` / `0.27950088968644304` pair is not used: it is not
calculated from MRI samples, its MedCLIP initialization fails in offline mode,
and its four-label output is incompatible with the project's three-label
checkpoint.

The original `split_train.csv` and 2D slice cache were found in the saved
`medclip_brats` training artifacts. The 7,008-row training split was confirmed
against the notebook's patient-level split procedure, all 300 sampled PNGs
matched the archive, and the archived MedCLIP checkpoint SHA-256 matches the
project checkpoint. The verified values are configured in `back/.env` and read
by the existing inference gate. The three checkpoints were loaded strictly
against their notebook-defined architectures and each produced three logits.
The live MRI API was smoke-tested with an actual BraTS test-split case; it
returned scores from all three models and generated a structured local MedGemma
report. For each class and selected slice, the app calculates the unweighted
arithmetic mean of the three sigmoid probabilities and retains every
per-model score in the UI and report. This application-level mean is not a
calibrated or clinically validated ensemble; X-ray-specific thresholds are not
reused. This is technical verification, not clinical or prospective
validation, and no patient-level aggregation is defined. The status endpoint
reports whether all checkpoints, dependencies, and MedCLIP normalization are
configured. The MRI upload accepts aligned
FLAIR/T1ce/T2 `.nii` or `.nii.gz` volumes, checks shape/affine/orientation, and
keeps decoded volumes in a short-lived in-memory study cache for slice preview.
Cached studies expire after 10 minutes of inactivity. MedGemma report generation
requires a backend-cached prediction for the selected study and slice; the
report API does not accept browser-supplied scores or generate reasoning from
placeholder values. Install NIfTI support with
`python -m pip install -r back/radiolyx/requirements-mri.txt` in the same Python
environment that has the project's PyTorch, torchvision, and MedCLIP runtime.
The current MRI models produce per-slice classification scores, not
segmentation masks. Reports do not claim mask-derived findings, tumor location,
or volume; MedGemma receives sequence metadata and above-threshold class scores,
not MRI pixels, and its report requires radiologist review.
The report displays only classes whose unweighted three-model mean score is
strictly greater than 45%; this is a display filter, not a validated clinical
cutoff or a disease diagnosis.

When a report is generated, the backend saves the patient details in
`patient_records` with the MRN as its primary key and links that record
one-to-one to the report in `imaging_studies`. Each generated report receives a
new MRN, and the patient and report rows are saved in one database transaction.

The inference API defaults to `http://127.0.0.1:5000/api/report`. Set
`XRAY_SERVICE_URL` in the backend environment to override it.
The MRI API defaults to `http://127.0.0.1:5001`; set `MRI_SERVICE_URL` or
`MRI_SERVICE_PORT` to override it.

Stop the development services together with Ctrl+C in the terminal running
`npm run dev`. NestJS shuts down both Python child processes as it exits.
