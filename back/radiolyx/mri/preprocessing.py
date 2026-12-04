import os
import tempfile
from dataclasses import dataclass
from math import isfinite

import numpy as np
from PIL import Image

from .config import MRI_CLASS_LABELS

MRI_SEQUENCE_ORDER = ("flair", "t1ce", "t2")
MRI_INPUT_SIZE = (224, 224)
DENSENET_MEAN = (0.485, 0.456, 0.406)
DENSENET_STD = (0.229, 0.224, 0.225)


class MRIInputSpecificationUnavailable(RuntimeError):
    """Raised rather than guessing values from the original training run."""


@dataclass(frozen=True)
class MRIStudy:
    sequence_volumes: np.ndarray
    voxel_spacing: tuple[float, float, float]
    voxel_spacing_unit: str
    orientation: tuple[str, str, str]
    affine: np.ndarray
    file_names: dict[str, str]

    @property
    def slice_count(self) -> int:
        return int(self.sequence_volumes.shape[3])

    @property
    def volume_shape(self) -> tuple[int, int, int]:
        return tuple(int(size) for size in self.sequence_volumes.shape[1:])


def _nifti_suffix(file_name: str) -> str | None:
    lower_name = file_name.lower()
    if lower_name.endswith(".nii.gz"):
        return ".nii.gz"
    if lower_name.endswith(".nii"):
        return ".nii"
    return None


def _to_uint8(volume: np.ndarray) -> np.ndarray:
    nonzero = volume[volume > 0]
    if nonzero.size == 0:
        return np.zeros(volume.shape, dtype=np.uint8)
    lower, upper = np.percentile(nonzero, (1, 99))
    scaled = np.clip((volume - lower) / max(float(upper - lower), 1e-6), 0.0, 1.0)
    scaled[volume <= 0] = 0.0
    return (scaled * 255.0).astype(np.uint8)


def _read_nifti(path: str, sequence: str, nib):
    try:
        image = nib.load(path)
    except (OSError, nib.filebasedimages.ImageFileError) as error:
        raise ValueError(
            f"{sequence.upper()} is not a readable NIfTI volume."
        ) from error
    try:
        if len(image.shape) != 3:
            raise ValueError(f"{sequence.upper()} must be a 3D NIfTI volume.")
        shape = tuple(int(size) for size in image.shape)
        affine = np.asarray(image.affine, dtype=np.float64)
        spacing = tuple(float(value) for value in image.header.get_zooms()[:3])
        spacing_unit = image.header.get_xyzt_units()[0]
        orientation = tuple(nib.aff2axcodes(affine))
        if not np.isfinite(affine).all() or any(
            axis is None for axis in orientation
        ):
            raise ValueError(f"{sequence.upper()} has invalid spatial orientation.")
        if not isinstance(spacing_unit, str) or not spacing_unit:
            raise ValueError(f"{sequence.upper()} has invalid spatial units.")
        if any(not isfinite(value) or value <= 0 for value in spacing):
            raise ValueError(f"{sequence.upper()} has invalid voxel spacing.")
        volume = np.asarray(image.dataobj, dtype=np.float32).copy()
        if not np.isfinite(volume).all():
            raise ValueError(f"{sequence.upper()} contains non-finite voxel values.")
        return volume, shape, affine, spacing, spacing_unit, orientation
    finally:
        image.uncache()


def load_mri_study(sequence_files: dict[str, object]) -> MRIStudy:
    if set(sequence_files) != set(MRI_SEQUENCE_ORDER):
        raise ValueError("Provide exactly the FLAIR, T1ce, and T2 MRI volumes.")

    try:
        import nibabel as nib
    except ImportError as error:
        raise MRIInputSpecificationUnavailable(
            "NIfTI support is unavailable; install the MRI Python requirements."
        ) from error

    volumes = []
    reference_shape = None
    reference_affine = None
    reference_spacing = None
    reference_spacing_unit = None
    reference_orientation = None
    file_names = {}

    with tempfile.TemporaryDirectory(prefix="radiolyx-mri-") as temp_dir:
        for sequence in MRI_SEQUENCE_ORDER:
            uploaded_file = sequence_files[sequence]
            file_name = getattr(uploaded_file, "filename", "")
            suffix = _nifti_suffix(file_name)
            if suffix is None:
                raise ValueError(f"{sequence.upper()} must be a .nii or .nii.gz file.")

            path = os.path.join(temp_dir, f"{sequence}{suffix}")
            uploaded_file.save(path)
            (
                volume,
                shape,
                affine,
                spacing,
                spacing_unit,
                orientation,
            ) = _read_nifti(path, sequence, nib)

            if reference_shape is None:
                reference_shape = shape
                reference_affine = affine
                reference_spacing = spacing
                reference_spacing_unit = spacing_unit
                reference_orientation = orientation
            elif (
                shape != reference_shape
                or not np.allclose(affine, reference_affine, rtol=0.0, atol=1e-4)
                or not np.allclose(spacing, reference_spacing, rtol=0.0, atol=1e-4)
                or spacing_unit != reference_spacing_unit
                or orientation != reference_orientation
            ):
                raise ValueError(
                    "FLAIR, T1ce, and T2 volumes must have matching voxel grids, "
                    "dimensions, spatial units, and orientation; volumes are not resampled."
                )

            volumes.append(_to_uint8(volume))
            del volume
            file_names[sequence] = os.path.basename(file_name)

    return MRIStudy(
        sequence_volumes=np.stack(volumes, axis=0),
        voxel_spacing=reference_spacing,
        voxel_spacing_unit=reference_spacing_unit,
        orientation=reference_orientation,
        affine=reference_affine,
        file_names=file_names,
    )


def get_medclip_normalization() -> tuple[float, float]:
    mean_value = os.getenv("RADIOLYX_MRI_MEDCLIP_MEAN")
    std_value = os.getenv("RADIOLYX_MRI_MEDCLIP_STD")
    if mean_value is None or std_value is None:
        raise MRIInputSpecificationUnavailable(
            "The exact MedCLIP training MEAN and STD are required in "
            "RADIOLYX_MRI_MEDCLIP_MEAN and RADIOLYX_MRI_MEDCLIP_STD."
        )
    try:
        mean, std = float(mean_value), float(std_value)
    except ValueError as error:
        raise MRIInputSpecificationUnavailable(
            "MedCLIP MEAN and STD must be numeric training values."
        ) from error
    if not isfinite(mean) or not isfinite(std) or std <= 0:
        raise MRIInputSpecificationUnavailable(
            "MedCLIP MEAN must be finite and STD must be finite and greater than zero."
        )
    return mean, std


def get_axial_preview(study: MRIStudy, slice_index: int) -> dict[str, Image.Image]:
    _validate_slice_index(study, slice_index)
    return {
        sequence: Image.fromarray(
            np.rot90(study.sequence_volumes[channel, :, :, slice_index])
        )
        for channel, sequence in enumerate(MRI_SEQUENCE_ORDER)
    }


def prepare_axial_tensor(study: MRIStudy, slice_index: int):
    mean, std = get_medclip_normalization()
    return _prepare_axial_tensor(
        study,
        slice_index,
        normalization=([mean] * 3, [std] * 3),
    )


def prepare_biovilt_tensor(study: MRIStudy, slice_index: int):
    return _prepare_axial_tensor(study, slice_index)


def prepare_densenet_tensor(study: MRIStudy, slice_index: int):
    return _prepare_axial_tensor(
        study,
        slice_index,
        normalization=(DENSENET_MEAN, DENSENET_STD),
    )


def _prepare_axial_tensor(
    study: MRIStudy,
    slice_index: int,
    normalization: tuple[tuple[float, ...], tuple[float, ...]] | None = None,
):
    _validate_slice_index(study, slice_index)
    from torchvision import transforms

    rgb_slice = np.stack(
        [
            np.rot90(study.sequence_volumes[channel, :, :, slice_index])
            for channel in range(len(MRI_SEQUENCE_ORDER))
        ],
        axis=-1,
    )
    image = Image.fromarray(rgb_slice, mode="RGB")
    transform_steps = [
        transforms.Resize(MRI_INPUT_SIZE),
        transforms.ToTensor(),
    ]
    if normalization is not None:
        transform_steps.append(transforms.Normalize(*normalization))
    evaluation_transform = transforms.Compose(transform_steps)
    tensor = evaluation_transform(image)
    if tensor.shape != (3, 224, 224):
        raise ValueError("Preprocessed MRI slice has an unexpected tensor shape.")
    if len(MRI_CLASS_LABELS) != 3:
        raise RuntimeError("The configured class order does not match the checkpoint.")
    return tensor.unsqueeze(0)


def _validate_slice_index(study: MRIStudy, slice_index: int) -> None:
    if isinstance(slice_index, bool) or not isinstance(slice_index, int):
        raise ValueError("Axial slice index must be an integer.")
    if slice_index < 0 or slice_index >= study.slice_count:
        raise ValueError(
            f"Axial slice index must be between 0 and {study.slice_count - 1}."
        )
