import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, apiRequest } from './api'
import './MriStudyPage.css'

type RadiologistSession = {
  fullName: string
  role: string
}

type MriSequence = 'flair' | 't1ce' | 't2'
type MriClass = 'NCR_NET' | 'Edema' | 'Enhancing'

type PatientDetails = {
  name: string
  medicalRecordNumber: string
  dateOfBirth: string
  sex: string
  examDate: string
  referringClinician: string
  clinicalIndication: string
}

type MriModelStatus = {
  name: string
  architecture: string
  checkpoint: string
  checkpoint_available: boolean
  labels: string[]
}

type MriServiceStatus = {
  modality: 'mri'
  inference_configured: boolean
  class_labels: string[]
  selected_inference_model: string
  training_specifications: string[]
  input_specification_requirements: string[]
  normalization_values_configured: boolean
  missing_python_dependencies: string[]
  validation_status: string
  additional_model_note: string
  reason: string
  models: MriModelStatus[]
}

type MriSliceSelection = {
  study_id: string
  slice_index: number
}

type MriStudyInspection = {
  study_id: string
  sequences: Record<MriSequence, string>
  volume_shape: number[]
  voxel_spacing: number[]
  voxel_spacing_unit: string
  orientation: string[]
  slice_count: number
  slice_index: number
  preview_pngs: Record<MriSequence, string>
  inference_configured: boolean
}

type MriPrediction = {
  slice_index: number
  model_evaluation: {
    mean_class_scores: Record<MriClass, number>
    models: Array<{
      model_name: string
      checkpoint: string
      class_scores: Record<MriClass, number>
    }>
  }
}

type MriReport = {
  modality: 'mri'
  examination_overview: {
    file_name: string
    sequence_information: string
    slice_index: number
    volume_shape: number[]
    voxel_spacing: number[]
    voxel_spacing_unit: string
  }
  model_evaluation: MriPrediction['model_evaluation']
  class_results: Record<
    MriClass,
    {
      mean_score: number
      model_scores: Array<{ model_name: string; score: number }>
    }
  >
  score_display_threshold: number
  findings_interpretation: string
  patient_summary: string
  priority: 'Routine' | 'Priority Review'
  ai_reasoning: {
    findings: Array<{
      label: 'Edema (ED)' | 'NCR (Core)' | 'Enhancing (ET)'
      observation: string
      status: 'Present' | 'Absent' | 'Not assessed'
    }>
    clinical_reasoning: {
      impression: string
      differentials_and_next_steps: string
    }
    patient_summary: string
    limitations: string
    priority: 'Routine' | 'Priority Review'
  }
  limitations: string[]
  recommendations: string[]
  diagnostic_disclaimer: string
}

const SEQUENCES: Array<{ key: MriSequence; label: string }> = [
  { key: 'flair', label: 'FLAIR' },
  { key: 't1ce', label: 'T1ce' },
  { key: 't2', label: 'T2' },
]
const MRI_CLASSES: MriClass[] = ['NCR_NET', 'Edema', 'Enhancing']
const MAX_UPLOAD_SIZE = 50 * 1024 * 1024

const emptySequences = (): Record<MriSequence, File | null> => ({
  flair: null,
  t1ce: null,
  t2: null,
})

function MriStudyPage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<RadiologistSession | null>(null)
  const [pageError, setPageError] = useState('')
  const [status, setStatus] = useState<MriServiceStatus | null>(null)
  const [files, setFiles] = useState<Record<MriSequence, File | null>>(
    emptySequences,
  )
  const [inspection, setInspection] = useState<MriStudyInspection | null>(null)
  const [sliceIndex, setSliceIndex] = useState(0)
  const [prediction, setPrediction] = useState<MriPrediction | null>(null)
  const [report, setReport] = useState<MriReport | null>(null)
  const [patientDetails, setPatientDetails] = useState<PatientDetails>(
    createInitialPatientDetails,
  )
  const [reportGeneratedAt, setReportGeneratedAt] = useState<Date | null>(null)
  const [pageBusy, setPageBusy] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const inputRefs = useRef<Record<MriSequence, HTMLInputElement | null>>({
    flair: null,
    t1ce: null,
    t2: null,
  })
  const sliceRequestId = useRef(0)
  const reportClassesAboveThreshold = report
    ? MRI_CLASSES.filter(
        (label) =>
          report.class_results[label].mean_score >
          report.score_display_threshold,
      )
    : []

  function updatePatientDetails<K extends keyof PatientDetails>(
    field: K,
    value: PatientDetails[K],
  ) {
    setPatientDetails((current) => ({ ...current, [field]: value }))
  }

  useEffect(() => {
    let active = true
    apiRequest<RadiologistSession>('/auth/me')
      .then(async (session) => {
        if (session.role !== 'radiologist') {
          navigate('/', { replace: true })
          return
        }
        if (active) setProfile(session)

        try {
          const serviceStatus =
            await apiRequest<MriServiceStatus>('/mri/status')
          if (active) setStatus(serviceStatus)
        } catch (statusError) {
          if (active) {
            setPageError(
              statusError instanceof Error
                ? statusError.message
                : 'Unable to retrieve MRI model status.',
            )
          }
        }
      })
      .catch((sessionError: unknown) => {
        if (sessionError instanceof ApiError && sessionError.status === 401) {
          navigate('/', { replace: true })
          return
        }
        if (active) {
          setPageError(
            sessionError instanceof Error
              ? sessionError.message
              : 'Unable to verify your sign-in.',
          )
        }
      })

    return () => {
      active = false
    }
  }, [navigate])

  function handleSelectSequence(
    sequence: MriSequence,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    const lowerName = file.name.toLowerCase()
    if (!lowerName.endsWith('.nii') && !lowerName.endsWith('.nii.gz')) {
      setAnalysisError(`${sequence.toUpperCase()} must be a .nii or .nii.gz file.`)
      return
    }
    if (file.size > MAX_UPLOAD_SIZE) {
      setAnalysisError('Each MRI volume must be smaller than 50 MB.')
      return
    }

    setFiles((current) => ({ ...current, [sequence]: file }))
    setInspection(null)
    setPrediction(null)
    setReport(null)
    setReportGeneratedAt(null)
    setAnalysisError('')
  }

  function buildUploadForm() {
    if (!files.flair || !files.t1ce || !files.t2) return null
    const formData = new FormData()
    for (const sequence of SEQUENCES) {
      const file = files[sequence.key]
      if (!file) return null
      formData.append(sequence.key, file)
    }
    return formData
  }

  async function handleInspect() {
    const formData = buildUploadForm()
    if (!formData) {
      setAnalysisError('Upload all three sequences: FLAIR, T1ce, and T2.')
      return
    }

    setPageBusy('inspect')
    setAnalysisError('')
    setPrediction(null)
    setReport(null)
    try {
      const result = await apiRequest<MriStudyInspection>('/mri/inspect', {
        method: 'POST',
        body: formData,
      })
      setInspection(result)
      setSliceIndex(result.slice_index)
    } catch (error) {
      setAnalysisError(
        error instanceof Error ? error.message : 'MRI sequence validation failed.',
      )
    } finally {
      setPageBusy('')
    }
  }

  function handleUploadSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void handleInspect()
  }

  async function handleSliceChange(nextIndex: number) {
    if (!inspection) return
    setSliceIndex(nextIndex)
    setPrediction(null)
    setReport(null)
    const requestId = ++sliceRequestId.current
    setPageBusy('slice')
    setAnalysisError('')
    try {
      const result = await apiRequest<
        Pick<MriStudyInspection, 'slice_index' | 'slice_count' | 'preview_pngs'>
      >('/mri/slice', {
        method: 'POST',
        body: JSON.stringify({
          study_id: inspection.study_id,
          slice_index: nextIndex,
        } satisfies MriSliceSelection),
      })
      if (requestId === sliceRequestId.current) {
        setInspection((current) =>
          current ? { ...current, ...result } : current,
        )
      }
    } catch (error) {
      if (requestId === sliceRequestId.current) {
        setAnalysisError(
          error instanceof Error ? error.message : 'Unable to load this axial slice.',
        )
      }
    } finally {
      if (requestId === sliceRequestId.current) setPageBusy('')
    }
  }

  async function handleAnalyze() {
    if (!inspection) return
    setPageBusy('predict')
    setAnalysisError('')
    setReport(null)
    try {
      const result = await apiRequest<MriPrediction>('/mri/predict', {
        method: 'POST',
        body: JSON.stringify({
          study_id: inspection.study_id,
          slice_index: sliceIndex,
        } satisfies MriSliceSelection),
      })
      setPrediction(result)
    } catch (error) {
      setAnalysisError(
        error instanceof Error ? error.message : 'MRI inference is unavailable.',
      )
    } finally {
      setPageBusy('')
    }
  }

  async function handleGenerateReport() {
    if (!inspection || !prediction) return
    setPageBusy('report')
    setAnalysisError('')
    try {
      const result = await apiRequest<MriReport>('/mri/report', {
        method: 'POST',
        body: JSON.stringify({
          study_id: inspection.study_id,
          slice_index: sliceIndex,
        } satisfies MriSliceSelection),
      })
      setReport(result)
      setReportGeneratedAt(new Date())
    } catch (error) {
      setAnalysisError(
        error instanceof Error ? error.message : 'Unable to generate MRI reasoning.',
      )
    } finally {
      setPageBusy('')
    }
  }

  async function handleSignOut() {
    try {
      await apiRequest('/auth/sign-out', { method: 'POST' })
      navigate('/', { replace: true })
    } catch (error) {
      setPageError(
        error instanceof Error
          ? error.message
          : 'Unable to sign out. Please try again.',
      )
    }
  }

  if (!profile) {
    return (
      <main className="portal-page portal-loading">
        <p className="portal-status">
          {pageError || 'Verifying radiologist credentials…'}
        </p>
        {pageError && (
          <Link className="portal-link" to="/">
            Return to sign in
          </Link>
        )}
      </main>
    )
  }

  return (
    <div className="mri-page">
      <header className="portal-topbar">
        <div className="portal-topbar-inner">
          <Link className="portal-brand" to="/portal" aria-label="Radiolyx home">
            <span className="portal-brand-icon material-symbols-outlined" aria-hidden="true">
              neurology
            </span>
            <span className="portal-brand-copy">
              <span className="portal-brand-title">
                Radiolyx <span className="portal-brand-tag">MRI</span>
              </span>
              <span className="portal-brand-meta">
                <span className="portal-status-dot" />
                SECURE SESSION
              </span>
            </span>
          </Link>
          <button
            aria-label="Sign out"
            className="portal-signout"
            onClick={handleSignOut}
            type="button"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              logout
            </span>
          </button>
        </div>
      </header>

      <main className="mri-main">
        <div className="mri-content">
          <Link className="mri-back-link" to="/portal">
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            Back to modality selection
          </Link>

          <header className="mri-page-heading">
            <span className="mri-eyebrow">MRI CLASSIFICATION WORKFLOW</span>
            <h1>MRI Study</h1>
            <p>
              Upload aligned FLAIR, T1ce, and T2 NIfTI volumes, inspect axial
              slices, and evaluate each slice independently.
            </p>
          </header>

          {(pageError || status?.inference_configured === false) && (
            <section
              aria-live="polite"
              className="mri-status-banner"
              role="status"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {pageError ? 'cloud_off' : 'info'}
              </span>
              <div>
                <strong>
                  {pageError
                    ? 'MRI service status unavailable'
                    : 'MRI inference is not configured'}
                </strong>
                <p>{pageError || status?.reason || 'Waiting for MRI service status.'}</p>
                {status && (
                  <>
                    <strong>Recovered from the training notebook</strong>
                    <ul>
                      {status.training_specifications.map((specification) => (
                        <li key={specification}>{specification}</li>
                      ))}
                    </ul>
                    <strong>Still required</strong>
                    <ul>
                      {status.input_specification_requirements.map((requirement) => (
                        <li key={requirement}>{requirement}</li>
                      ))}
                    </ul>
                    <p>{status.additional_model_note}</p>
                  </>
                )}
              </div>
            </section>
          )}

          {status?.validation_status === 'not_clinically_validated' && (
            <p className="mri-validation-note" role="status">
              Technical model outputs are decision support only; these
              checkpoints have not undergone prospective or clinical validation.
            </p>
          )}

          <section className="mri-card mri-upload-card">
            <div className="mri-section-heading">
              <span className="material-symbols-outlined" aria-hidden="true">
                image
              </span>
              <div>
                <h2>MRI Sequence Upload</h2>
                <p>
                  Upload one .nii or .nii.gz volume for each required sequence.
                  Files are held in memory temporarily and expire after 10 minutes of inactivity.
                </p>
              </div>
            </div>

            <form className="mri-upload-form" onSubmit={handleUploadSubmit}>
              <div className="mri-sequence-grid">
                {SEQUENCES.map((sequence) => (
                  <div className="mri-sequence-upload" key={sequence.key}>
                    <h3>{sequence.label}</h3>
                    <input
                      accept=".nii,.nii.gz"
                      className="mri-file-input"
                      onChange={(event) =>
                        handleSelectSequence(sequence.key, event)
                      }
                      ref={(element) => {
                        inputRefs.current[sequence.key] = element
                      }}
                      type="file"
                    />
                    <button
                      className="mri-secondary-button"
                      onClick={() => inputRefs.current[sequence.key]?.click()}
                      type="button"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        upload_file
                      </span>
                      {files[sequence.key] ? 'Replace volume' : 'Choose volume'}
                    </button>
                    <span className="mri-file-details">
                      {files[sequence.key]
                        ? `${files[sequence.key]?.name} · ${formatBytes(files[sequence.key]?.size ?? 0)}`
                        : 'No volume selected'}
                    </span>
                  </div>
                ))}
              </div>

              <section
                aria-labelledby="mri-patient-details-title"
                className="mri-patient-form"
              >
                <div className="mri-section-heading">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    patient_list
                  </span>
                  <div>
                    <h2 id="mri-patient-details-title">
                      Patient and exam details
                    </h2>
                    <p>
                      These details appear on the report and are not sent to
                      the analysis service.
                    </p>
                  </div>
                </div>
                <div className="mri-patient-fields">
                  <label className="mri-field mri-field-wide">
                    <span>
                      Patient name <span aria-hidden="true">*</span>
                    </span>
                    <input
                      autoComplete="name"
                      disabled={Boolean(pageBusy)}
                      maxLength={160}
                      onChange={(event) =>
                        updatePatientDetails('name', event.currentTarget.value)
                      }
                      required
                      value={patientDetails.name}
                    />
                  </label>
                  <label className="mri-field">
                    <span>Medical record number (generated)</span>
                    <input
                      aria-label="Medical record number (automatically generated)"
                      readOnly
                      value={patientDetails.medicalRecordNumber}
                    />
                  </label>
                  <label className="mri-field">
                    <span>
                      Date of birth <span aria-hidden="true">*</span>
                    </span>
                    <input
                      autoComplete="bday"
                      disabled={Boolean(pageBusy)}
                      max={patientDetails.examDate || undefined}
                      onChange={(event) =>
                        updatePatientDetails(
                          'dateOfBirth',
                          event.currentTarget.value,
                        )
                      }
                      required
                      type="date"
                      value={patientDetails.dateOfBirth}
                    />
                  </label>
                  <label className="mri-field">
                    <span>Sex</span>
                    <select
                      disabled={Boolean(pageBusy)}
                      onChange={(event) =>
                        updatePatientDetails('sex', event.currentTarget.value)
                      }
                      value={patientDetails.sex}
                    >
                      <option value="">Not specified</option>
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Intersex">Intersex</option>
                      <option value="Unknown">Unknown</option>
                      <option value="Prefer not to say">Prefer not to say</option>
                    </select>
                  </label>
                  <label className="mri-field">
                    <span>
                      Exam date <span aria-hidden="true">*</span>
                    </span>
                    <input
                      disabled={Boolean(pageBusy)}
                      onChange={(event) =>
                        updatePatientDetails('examDate', event.currentTarget.value)
                      }
                      required
                      type="date"
                      value={patientDetails.examDate}
                    />
                  </label>
                  <label className="mri-field mri-field-wide">
                    <span>Referring clinician</span>
                    <input
                      autoComplete="off"
                      disabled={Boolean(pageBusy)}
                      maxLength={160}
                      onChange={(event) =>
                        updatePatientDetails(
                          'referringClinician',
                          event.currentTarget.value,
                        )
                      }
                      value={patientDetails.referringClinician}
                    />
                  </label>
                  <label className="mri-field mri-field-wide">
                    <span>Clinical indication</span>
                    <textarea
                      disabled={Boolean(pageBusy)}
                      maxLength={1000}
                      onChange={(event) =>
                        updatePatientDetails(
                          'clinicalIndication',
                          event.currentTarget.value,
                        )
                      }
                      rows={3}
                      value={patientDetails.clinicalIndication}
                    />
                  </label>
                </div>
              </section>

              <button
                className="mri-primary-button"
                disabled={
                  !files.flair ||
                  !files.t1ce ||
                  !files.t2 ||
                  pageBusy === 'inspect'
                }
                type="submit"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {pageBusy === 'inspect' ? 'progress_activity' : 'fact_check'}
                </span>
                {pageBusy === 'inspect'
                  ? 'Validating NIfTI volumes…'
                  : 'Validate sequences and preview'}
              </button>
              {analysisError && (
                <p className="mri-error" role="alert">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    warning
                  </span>
                  {analysisError}
                </p>
              )}
            </form>
          </section>

          {inspection && (
            <section
              aria-labelledby="mri-slice-title"
              className="mri-card mri-slice-review"
            >
              <header className="mri-section-heading">
                <span className="material-symbols-outlined" aria-hidden="true">
                  view_in_ar
                </span>
                <div>
                  <h2 id="mri-slice-title">Axial Slice Review</h2>
                  <p>
                    Grid: {inspection.volume_shape.join(' × ')} · Voxel spacing ({inspection.voxel_spacing_unit}):{' '}
                    {inspection.voxel_spacing.map((value) => value.toFixed(3)).join(' × ')} ·
                    Orientation: {inspection.orientation.join('')}
                  </p>
                </div>
              </header>
              <label className="mri-slice-control">
                Axial slice z = {sliceIndex} of {inspection.slice_count - 1}
                <input
                  aria-label="Select axial MRI slice"
                  max={inspection.slice_count - 1}
                  min={0}
                  onChange={(event) =>
                    void handleSliceChange(Number(event.currentTarget.value))
                  }
                  type="range"
                  value={sliceIndex}
                />
              </label>
              {pageBusy === 'slice' && (
                <p className="mri-unavailable">Loading selected slice preview…</p>
              )}
              <div className="mri-preview-grid">
                {SEQUENCES.map((sequence) => (
                  <figure className="mri-preview" key={sequence.key}>
                    <img
                      alt={`${sequence.label} axial slice ${sliceIndex}`}
                      src={`data:image/png;base64,${inspection.preview_pngs[sequence.key]}`}
                    />
                    <figcaption>{sequence.label} · z={sliceIndex}</figcaption>
                  </figure>
                ))}
              </div>
              <div className="mri-upload-actions">
                <button
                  className="mri-primary-button"
                  disabled={
                    !status?.inference_configured ||
                    pageBusy === 'predict' ||
                    pageBusy === 'slice'
                  }
                  onClick={handleAnalyze}
                  type="button"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {pageBusy === 'predict' ? 'progress_activity' : 'biotech'}
                  </span>
                  {pageBusy === 'predict'
                    ? 'Evaluating selected slice…'
                    : `Analyze slice z=${sliceIndex}`}
                </button>
                {prediction && (
                  <button
                    className="mri-secondary-button"
                    disabled={pageBusy === 'report'}
                    onClick={handleGenerateReport}
                    type="button"
                  >
                    {pageBusy === 'report'
                      ? 'Generating report…'
                      : 'Generate Medical Report'}
                  </button>
                )}
              </div>
            </section>
          )}

          <section aria-labelledby="mri-evaluation-title" className="mri-card">
            <header className="mri-section-heading">
              <span className="material-symbols-outlined" aria-hidden="true">
                analytics
              </span>
              <div>
                <h2 id="mri-evaluation-title">MRI Model Evaluation</h2>
                <p>
                  The combined score is the equal-weight mean of all three
                  sigmoid outputs for this selected slice. Individual scores
                  remain visible; the mean is not clinically calibrated.
                </p>
              </div>
              <span className="mri-state-badge">
                {status?.inference_configured ? 'CONFIGURED' : 'DISABLED'}
              </span>
            </header>
            {status && (
              <div className="mri-model-list">
                {status.models.map((model) => (
                  <div className="mri-model-row" key={model.name}>
                    <span>{model.architecture}</span>
                    <span>{model.checkpoint}</span>
                    <strong>
                      {model.checkpoint_available
                        ? status.inference_configured
                          ? 'Enabled independently'
                          : 'Checkpoint available'
                        : 'Checkpoint missing'}
                    </strong>
                  </div>
                ))}
              </div>
            )}
            <div className="mri-class-grid">
              {report && reportClassesAboveThreshold.length === 0 ? (
                <p className="mri-unavailable">
                  No model class exceeded the{' '}
                  {(report.score_display_threshold * 100).toFixed(0)}% display
                  threshold.
                </p>
              ) : (report ? reportClassesAboveThreshold : MRI_CLASSES).map((label) => (
                <article className="mri-class-card" key={label}>
                  <h3>{label}</h3>
                  {prediction ? (
                    <>
                      <p>
                        <span>Three-model mean</span>
                        <strong>
                          {prediction.model_evaluation.mean_class_scores[
                            label
                          ].toFixed(4)}
                        </strong>
                      </p>
                      {prediction.model_evaluation.models.map((model) => (
                        <p key={model.model_name}>
                          <span>{model.model_name}</span>
                          <strong>{model.class_scores[label].toFixed(4)}</strong>
                        </p>
                      ))}
                    </>
                  ) : (
                    <p className="mri-unavailable">
                      No score generated for this slice.
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="mri-reasoning-title" className="mri-card">
            <header className="mri-section-heading">
              <span className="material-symbols-outlined" aria-hidden="true">
                neurology
              </span>
              <div>
                <h2 id="mri-reasoning-title">MRI classifier interpretation</h2>
                <p>
                  Only selected-slice mean scores above the display threshold
                  are summarized. Scores do not confirm a disease.
                </p>
              </div>
            </header>
            {report ? (
              <div className="mri-prose">
                <p>{report.findings_interpretation}</p>
              </div>
            ) : (
              <p className="mri-unavailable">
                Not generated. No unverified scores are sent to MedGemma.
              </p>
            )}
          </section>

          {report ? (
            <article aria-labelledby="mri-report-title" className="mri-report-sheet">
              <header className="mri-report-masthead">
                <div className="mri-report-brand">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    neurology
                  </span>
                  <div>
                    <p>Radiolyx · Diagnostic Imaging Report</p>
                    <h2 id="mri-report-title">
                      Brain MRI — FLAIR, T1ce &amp; T2
                    </h2>
                    <span>
                      AI-assisted selected-slice classification · Radiologist
                      review required
                    </span>
                  </div>
                </div>
                <div className="mri-report-toolbar mri-no-print">
                  <span className="mri-report-status">
                    {report.priority.toUpperCase()} · UNSIGNED
                  </span>
                  <button
                    className="mri-report-print-button"
                    onClick={() => window.print()}
                    type="button"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      print
                    </span>
                    Print / Save PDF
                  </button>
                </div>
              </header>

              <section aria-label="Patient information" className="mri-report-patient">
                <ReportDetail label="Patient name" value={patientDetails.name} />
                <ReportDetail
                  label="MRN"
                  value={patientDetails.medicalRecordNumber}
                />
                <ReportDetail
                  label="DOB / Sex"
                  value={[
                    formatReportDate(patientDetails.dateOfBirth),
                    patientDetails.sex,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <ReportDetail
                  label="Exam date"
                  value={formatReportDate(patientDetails.examDate)}
                />
                <ReportDetail
                  label="Referring clinician"
                  value={patientDetails.referringClinician}
                />
                <div className="mri-report-indication">
                  <span>Clinical indication</span>
                  <p>{patientDetails.clinicalIndication || 'Not provided'}</p>
                </div>
                <ReportDetail
                  label="Selected axial slice"
                  value={`z=${report.examination_overview.slice_index}`}
                />
              </section>

              <div className="mri-report-columns">
                <section
                  aria-label="Selected axial MRI sequences"
                  className="mri-report-image-panel"
                >
                  <header>
                    <h3>MRI Sequences</h3>
                    <span>Slice z={report.examination_overview.slice_index}</span>
                  </header>
                  <div className="mri-report-sequences">
                    {SEQUENCES.map((sequence) => (
                      <figure key={sequence.key}>
                        <img
                          alt={`${sequence.label} axial slice ${report.examination_overview.slice_index}`}
                          src={`data:image/png;base64,${inspection?.preview_pngs[sequence.key] ?? ''}`}
                        />
                        <figcaption>{sequence.label}</figcaption>
                      </figure>
                    ))}
                  </div>
                  <div className="mri-report-image-meta">
                    <span>{report.examination_overview.sequence_information}</span>
                    <span>
                      Grid: {report.examination_overview.volume_shape.join(' × ')}
                    </span>
                    <span>
                      Voxel spacing:{' '}
                      {report.examination_overview.voxel_spacing
                        .map((value) => value.toFixed(3))
                        .join(' × ')}{' '}
                      {report.examination_overview.voxel_spacing_unit}
                    </span>
                  </div>
                  <p className="mri-report-file-name">
                    {report.examination_overview.file_name}
                  </p>
                </section>

                <section
                  aria-label="MRI classifier results above threshold"
                  className="mri-report-findings"
                >
                  <header>
                    <h3>MRI Radiological Findings</h3>
                    <span>
                      {reportClassesAboveThreshold.length
                        ? `${reportClassesAboveThreshold.length} for review`
                        : 'No threshold findings'}
                    </span>
                  </header>
                  {reportClassesAboveThreshold.length > 0 ? (
                    reportClassesAboveThreshold.map((label) => {
                      const explanation = getMriClassExplanation(label)
                      return (
                        <article className="mri-finding-card" key={label}>
                          <header>
                            <h4>{formatMriClassName(label)}</h4>
                            <span>
                              {(report.class_results[label].mean_score * 100).toFixed(1)}%
                            </span>
                          </header>
                          <p>
                            <strong>Medical explanation:</strong>{' '}
                            {explanation.medical}
                          </p>
                          <p>
                            <strong>Radiological significance:</strong>{' '}
                            {explanation.radiological}
                          </p>
                          <p>
                            <strong>Clinical significance:</strong>{' '}
                            {explanation.clinical}
                          </p>
                        </article>
                      )
                    })
                  ) : (
                    <p className="mri-report-overview">
                      No model class scored above{' '}
                      {(report.score_display_threshold * 100).toFixed(0)}% on
                      this selected slice.
                      This display filter does not rule out disease.
                    </p>
                  )}
                </section>
              </div>

              <section className="mri-report-section">
                <header>
                  <h3>Impression</h3>
                  <span>Radiology summary</span>
                </header>
                <ol>
                  {reportClassesAboveThreshold.length > 0 ? (
                    reportClassesAboveThreshold.map((label) => (
                      <li key={label}>
                        Possible {formatMriClassName(label)} classifier signal
                        on the selected axial slice; not confirmed on imaging.
                      </li>
                    ))
                  ) : (
                    <li>
                      No classifier class crossed the reporting display
                      threshold on the selected slice.
                    </li>
                  )}
                  <li>
                    Radiologist review of the original MRI is required before
                    clinical use.
                  </li>
                </ol>
              </section>

              <section className="mri-report-section">
                <header>
                  <h3>Recommendations</h3>
                  <span>Clinical correlation</span>
                </header>
                <ul>
                  {report.recommendations.map((recommendation) => (
                    <li key={recommendation}>{recommendation}</li>
                  ))}
                  <li>
                    Correlate the imaging findings with clinical history,
                    neurological examination, and, when appropriate, prior
                    MRI studies.
                  </li>
                </ul>
              </section>

              <section className="mri-report-section">
                <header>
                  <h3>Clinical Reasoning</h3>
                  <span>Synthesis</span>
                </header>
                <p>{report.ai_reasoning.clinical_reasoning.impression}</p>
                <p>{report.ai_reasoning.clinical_reasoning.differentials_and_next_steps}</p>
                <p>{report.patient_summary}</p>
              </section>

              <section className="mri-report-section">
                <header>
                  <h3>Radiologist review</h3>
                  <span>REVIEW REQUIRED</span>
                </header>
                <p>
                  This report is a draft based on selected-slice classification
                  scores. Review the original MRI before clinical use.
                </p>
                <p className="mri-report-disclaimer">
                  {report.diagnostic_disclaimer}
                </p>
              </section>

              <footer className="mri-report-footer">
                <div>
                  <strong>{profile.fullName}</strong>
                  <span>Radiologist · Review and signature pending</span>
                </div>
                <div>
                  <span>
                    Generated:{' '}
                    {reportGeneratedAt?.toLocaleString() ?? 'Not recorded'}
                  </span>
                  <span>MRN: {patientDetails.medicalRecordNumber}</span>
                </div>
              </footer>
            </article>
          ) : (
            <article aria-labelledby="mri-report-title" className="mri-card mri-report">
              <header className="mri-section-heading">
                <span className="material-symbols-outlined" aria-hidden="true">
                  description
                </span>
                <div>
                  <h2 id="mri-report-title">Final MRI Report</h2>
                  <p>
                    The report is prepared from genuine selected-slice scores
                    and reasoning after analysis.
                  </p>
                </div>
              </header>
              <p className="mri-unavailable">
                No clinical report has been generated. Analyze a selected
                axial slice and generate reasoning to prepare the report.
              </p>
            </article>
          )}
        </div>
      </main>
    </div>
  )
}

function formatBytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function createInitialPatientDetails(): PatientDetails {
  const now = new Date()
  const examDate = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')

  return {
    name: '',
    medicalRecordNumber: `MRN-${crypto.randomUUID().toUpperCase()}`,
    dateOfBirth: '',
    sex: '',
    examDate,
    referringClinician: '',
    clinicalIndication: '',
  }
}

function formatReportDate(value: string) {
  if (!value) return 'Not provided'
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
}

function formatMriClassName(label: MriClass) {
  if (label === 'NCR_NET') return 'NCR/NET'
  if (label === 'Edema') return 'Edema'
  return 'Enhancing'
}

function getMriClassExplanation(label: MriClass) {
  if (label === 'NCR_NET') {
    return {
      medical:
        'NCR/NET refers to the non-enhancing tumor core or necrotic component used by the BraTS imaging framework. It may contain necrotic tissue or non-enhancing tumor.',
      radiological:
        'The corresponding region may have abnormal signal or reduced contrast enhancement, but this cannot be confirmed without segmentation or visual radiologist review.',
      clinical:
        'Clinical importance depends on lesion location, extent, and progression, and cannot be established from a classifier score alone.',
    }
  }
  if (label === 'Edema') {
    return {
      medical:
        'Edema means abnormal accumulation of extracellular fluid around brain tissue. In brain tumors, it is often peritumoral vasogenic edema, but edema may also arise from other causes.',
      radiological:
        'Edema commonly appears as a region of abnormal signal on fluid-sensitive sequences such as FLAIR, although the selected slice and provided data do not confirm a visual finding.',
      clinical:
        'The significance depends on location and mass effect, including any pressure on adjacent brain structures. A radiologist must correlate it with the complete MRI.',
    }
  }
  return {
    medical:
      'Enhancing tumor tissue is the region that takes up contrast following disruption or abnormal permeability of the blood-brain barrier.',
    radiological:
      'Post-contrast T1 imaging may show abnormal enhancement. Because T1ce data are not being shown as segmentations here, this classifier result does not confirm a visible enhancing lesion.',
    clinical:
      'Enhancement can indicate active tumor, inflammation, ischemia, infection, or treatment effects. Clinical and radiological correlation is required.',
  }
}

function ReportDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="mri-report-detail">
      <span>{label}</span>
      <strong>{value || 'Not provided'}</strong>
    </div>
  )
}

export default MriStudyPage
