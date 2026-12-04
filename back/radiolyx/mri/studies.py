import secrets
import threading
import time
from collections import OrderedDict

from .contracts import MRIEvaluation
from .preprocessing import MRIStudy

MAX_CACHED_STUDIES = 3
STUDY_TTL_SECONDS = 600


class MRIStudyNotFound(KeyError):
    pass


class MRISliceEvaluationNotFound(RuntimeError):
    pass


_STUDIES: OrderedDict[str, tuple[float, MRIStudy]] = OrderedDict()
_EVALUATIONS: dict[tuple[str, int], MRIEvaluation] = {}
_LOCK = threading.Lock()


def store_study(study: MRIStudy) -> str:
    now = time.monotonic()
    with _LOCK:
        _remove_expired(now)
        while len(_STUDIES) >= MAX_CACHED_STUDIES:
            expired_study_id, _ = _STUDIES.popitem(last=False)
            _remove_study_evaluations(expired_study_id)
        study_id = secrets.token_urlsafe(24)
        _STUDIES[study_id] = (now, study)
    return study_id


def get_study(study_id: str) -> MRIStudy:
    now = time.monotonic()
    with _LOCK:
        _remove_expired(now)
        entry = _STUDIES.get(study_id)
        if entry is None:
            raise MRIStudyNotFound(
                "MRI study was not found or has expired. Upload the sequences again."
            )
        _STUDIES.move_to_end(study_id)
        _STUDIES[study_id] = (now, entry[1])
        return entry[1]


def store_evaluation(
    study_id: str,
    slice_index: int,
    evaluation: MRIEvaluation,
) -> None:
    with _LOCK:
        if study_id not in _STUDIES:
            raise MRIStudyNotFound(
                "MRI study was not found or has expired. Upload the sequences again."
            )
        _EVALUATIONS[(study_id, slice_index)] = evaluation


def get_evaluation(study_id: str, slice_index: int) -> MRIEvaluation:
    with _LOCK:
        if study_id not in _STUDIES:
            raise MRIStudyNotFound(
                "MRI study was not found or has expired. Upload the sequences again."
            )
        evaluation = _EVALUATIONS.get((study_id, slice_index))
        if evaluation is None:
            raise MRISliceEvaluationNotFound(
                "Analyze this axial slice before generating its report."
            )
        return evaluation


def _remove_expired(now: float) -> None:
    expired = [
        study_id
        for study_id, (created_at, _) in _STUDIES.items()
        if now - created_at >= STUDY_TTL_SECONDS
    ]
    for study_id in expired:
        del _STUDIES[study_id]
        _remove_study_evaluations(study_id)


def _remove_study_evaluations(study_id: str) -> None:
    stale = [key for key in _EVALUATIONS if key[0] == study_id]
    for key in stale:
        del _EVALUATIONS[key]
