import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, apiRequest } from './api'
import type { XrayFinding, XrayReport } from './xrayTypes'
import './XrayStudyPage.css'

type RadiologistSession = {
  email: string
  fullName: string
  role: string
}

type PatientDetails = {
  name: string
  medicalRecordNumber: string
  dateOfBirth: string
  sex: string
  examDate: string
  referringClinician: string
  clinicalIndication: string
}

const maxImageSize = 50 * 1024 * 1024
const supportedImageExtensions = new Set([
  'png',
  'jpg',
  'jpeg',
  'bmp',
  'tif',
  'tiff',
])

function XrayStudyPage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<RadiologistSession | null>(null)
  const [sessionError, setSessionError] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const [selectedImage, setSelectedImage] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [report, setReport] = useState<XrayReport | null>(null)
  const [patientDetails, setPatientDetails] = useState<PatientDetails>(
    createInitialPatientDetails,
  )
  const [savedPatientDetails, setSavedPatientDetails] =
    useState<PatientDetails | null>(null)
  const [reportGeneratedAt, setReportGeneratedAt] = useState<Date | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const imageInput = useRef<HTMLInputElement>(null)
  const previewUrlRef = useRef('')

  useEffect(() => {
    let active = true
    apiRequest<RadiologistSession>('/auth/me')
      .then((session) => {
        if (session.role !== 'radiologist') {
          navigate('/', { replace: true })
          return
        }
        if (active) setProfile(session)
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          navigate('/', { replace: true })
          return
        }
        if (active) {
          setSessionError(
            error instanceof Error
              ? error.message
              : 'Unable to verify your sign-in.',
          )
        }
      })

    return () => {
      active = false
    }
  }, [navigate])

  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    },
    [],
  )

  async function handleSelectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!supportedImageExtensions.has(extension)) {
      setAnalysisError('Choose a PNG, JPG, BMP, or TIFF chest X-ray image.')
      return
    }
    if (file.size > maxImageSize) {
      setAnalysisError('The image must be smaller than 50 MB.')
      return
    }

    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = URL.createObjectURL(file)
    setPreviewUrl(previewUrlRef.current)
    setSelectedImage(file)
    setReport(null)
    setSavedPatientDetails(null)
    setReportGeneratedAt(null)
    setAnalysisError('')
  }

  async function handleAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedImage) return

    const submittedPatientDetails = {
      ...patientDetails,
      medicalRecordNumber: generateMedicalRecordNumber(),
    }
    setPatientDetails(submittedPatientDetails)
    setIsAnalyzing(true)
    setAnalysisError('')
    setReport(null)
    setSavedPatientDetails(null)
    setReportGeneratedAt(null)
    const formData = new FormData()
    formData.append('image', selectedImage)
    formData.append(
      'medicalRecordNumber',
      submittedPatientDetails.medicalRecordNumber,
    )
    formData.append('name', submittedPatientDetails.name)
    formData.append('dateOfBirth', submittedPatientDetails.dateOfBirth)
    formData.append('examDate', submittedPatientDetails.examDate)
    if (submittedPatientDetails.sex) {
      formData.append('sex', submittedPatientDetails.sex)
    }
    if (submittedPatientDetails.referringClinician) {
      formData.append(
        'referringClinician',
        submittedPatientDetails.referringClinician,
      )
    }
    if (submittedPatientDetails.clinicalIndication) {
      formData.append(
        'clinicalIndication',
        submittedPatientDetails.clinicalIndication,
      )
    }

    try {
      const result = await apiRequest<XrayReport>('/xray/report', {
        method: 'POST',
        body: formData,
      })
      setReport(result)
      setSavedPatientDetails({
        ...submittedPatientDetails,
        medicalRecordNumber:
          result.medical_record_number ??
          submittedPatientDetails.medicalRecordNumber,
      })
      setReportGeneratedAt(new Date())
    } catch (error) {
      setAnalysisError(
        error instanceof Error
          ? error.message
          : 'Unable to analyze this X-ray image.',
      )
    } finally {
      setIsAnalyzing(false)
    }
  }

  async function handleSignOut() {
    try {
      await apiRequest('/auth/sign-out', { method: 'POST' })
      navigate('/', { replace: true })
    } catch (error) {
      setAnalysisError(
        error instanceof Error
          ? error.message
          : 'Unable to sign out. Please try again.',
      )
    }
  }

  const displayedPatientDetails = savedPatientDetails ?? patientDetails

  if (!profile) {
    return (
      <main className="portal-page portal-loading">
        <p className="portal-status">
          {sessionError || 'Verifying radiologist credentials…'}
        </p>
        {sessionError && (
          <Link className="portal-link" to="/">
            Return to sign in
          </Link>
        )}
      </main>
    )
  }

  return (
    <div className="xray-page">
      <header className="portal-topbar">
        <div className="portal-topbar-inner">
          <Link className="portal-brand" to="/portal" aria-label="Radiolyx home">
            <span className="portal-brand-icon material-symbols-outlined" aria-hidden="true">
              neurology
            </span>
            <span className="portal-brand-copy">
              <span className="portal-brand-title">
                Radiolyx <span className="portal-brand-tag">VLM</span>
              </span>
              <span className="portal-brand-meta">
                <span className="portal-status-dot" />
                SECURE SESSION
                <span className="portal-meta-divider">•</span>
                <span className="material-symbols-outlined" aria-hidden="true">
                  lock
                </span>
                AUTHENTICATED
              </span>
            </span>
          </Link>
          <button
            className="portal-signout"
            onClick={handleSignOut}
            title={`Sign out ${profile.fullName}`}
            type="button"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              logout
            </span>
            <span className="xray-signout-label">Sign out</span>
          </button>
        </div>
      </header>

      <main className="xray-page-main">
        <div className="xray-page-content">
          <Link className="xray-back-link" to="/portal">
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            Back to workspace
          </Link>

          <header className="xray-page-heading">
            <span className="xray-page-eyebrow">
              <span className="material-symbols-outlined" aria-hidden="true">
                radiology
              </span>
              CHEST X-RAY WORKSPACE
            </span>
            <h1>Upload an X-Ray image</h1>
            <p>
              Select a chest X-Ray image to review a model-generated analysis.
              Supported formats: PNG, JPG, BMP, and TIFF, up to 50 MB.
            </p>
          </header>

          <form
            aria-labelledby="upload-title"
            className="xray-upload-card"
            onSubmit={handleAnalyze}
          >
            <div className="xray-upload-heading">
              <span className="material-symbols-outlined" aria-hidden="true">
                upload_file
              </span>
              <div>
                <h2 id="upload-title">Study image</h2>
                <p>Choose an image from this device to continue.</p>
              </div>
            </div>
            <input
              accept=".png,.jpg,.jpeg,.bmp,.tif,.tiff"
              aria-label="Choose chest X-ray image"
              className="xray-file-input"
              disabled={isAnalyzing}
              onChange={handleSelectImage}
              ref={imageInput}
              type="file"
            />
            <button
              className="xray-choose-button"
              disabled={isAnalyzing}
              onClick={() => imageInput.current?.click()}
              type="button"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add_photo_alternate
              </span>
              {selectedImage ? 'Choose a different image' : 'Choose X-Ray image'}
            </button>
            {selectedImage && previewUrl && (
              <figure className="xray-selected-image">
                <img alt="Selected chest X-ray preview" src={previewUrl} />
                <figcaption>{selectedImage.name}</figcaption>
              </figure>
            )}
            <section
              aria-labelledby="patient-details-title"
              className="xray-patient-form"
            >
              <div className="xray-upload-heading">
                <span className="material-symbols-outlined" aria-hidden="true">
                  patient_list
                </span>
                <div>
                  <h2 id="patient-details-title">Patient and exam details</h2>
                  <p>
                    These details appear on the report and are not sent to the
                    analysis service.
                  </p>
                </div>
              </div>
              <div className="xray-patient-fields">
                <label className="xray-field xray-field-wide">
                  <span>Patient name <span aria-hidden="true">*</span></span>
                  <input
                    autoComplete="name"
                    disabled={isAnalyzing}
                    maxLength={160}
                    onChange={(event) =>
                      setPatientDetails({
                        ...patientDetails,
                        name: event.currentTarget.value,
                      })
                    }
                    required
                    value={patientDetails.name}
                  />
                </label>
                <label className="xray-field">
                  <span>Medical record number (generated)</span>
                  <input
                    aria-label="Medical record number (automatically generated)"
                    readOnly
                    value={patientDetails.medicalRecordNumber}
                  />
                </label>
                <label className="xray-field">
                  <span>Date of birth <span aria-hidden="true">*</span></span>
                  <input
                    autoComplete="bday"
                    disabled={isAnalyzing}
                    max={patientDetails.examDate || undefined}
                    onChange={(event) =>
                      setPatientDetails({
                        ...patientDetails,
                        dateOfBirth: event.currentTarget.value,
                      })
                    }
                    required
                    type="date"
                    value={patientDetails.dateOfBirth}
                  />
                </label>
                <label className="xray-field">
                  <span>Sex</span>
                  <select
                    disabled={isAnalyzing}
                    onChange={(event) =>
                      setPatientDetails({
                        ...patientDetails,
                        sex: event.currentTarget.value,
                      })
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
                <label className="xray-field">
                  <span>Exam date <span aria-hidden="true">*</span></span>
                  <input
                    disabled={isAnalyzing}
                    onChange={(event) =>
                      setPatientDetails({
                        ...patientDetails,
                        examDate: event.currentTarget.value,
                      })
                    }
                    required
                    type="date"
                    value={patientDetails.examDate}
                  />
                </label>
                <label className="xray-field xray-field-wide">
                  <span>Referring clinician</span>
                  <input
                    autoComplete="off"
                    disabled={isAnalyzing}
                    maxLength={160}
                    onChange={(event) =>
                      setPatientDetails({
                        ...patientDetails,
                        referringClinician: event.currentTarget.value,
                      })
                    }
                    value={patientDetails.referringClinician}
                  />
                </label>
                <label className="xray-field xray-field-wide">
                  <span>Clinical indication</span>
                  <textarea
                    disabled={isAnalyzing}
                    maxLength={1000}
                    onChange={(event) =>
                      setPatientDetails({
                        ...patientDetails,
                        clinicalIndication: event.currentTarget.value,
                      })
                    }
                    rows={3}
                    value={patientDetails.clinicalIndication}
                  />
                </label>
              </div>
            </section>
            {analysisError && (
              <p className="xray-page-error" role="alert">
                <span className="material-symbols-outlined" aria-hidden="true">
                  warning
                </span>
                {analysisError}
              </p>
            )}
            {isAnalyzing && (
              <p className="xray-page-progress" role="status">
                <span className="material-symbols-outlined" aria-hidden="true">
                  progress_activity
                </span>
                Analyzing with the trained models. This can take a few minutes.
              </p>
            )}
            <button
              className="xray-analyze-button"
              disabled={!selectedImage || isAnalyzing}
              type="submit"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {isAnalyzing ? 'progress_activity' : 'biotech'}
              </span>
              {isAnalyzing ? 'Generating report…' : 'Generate Medical Report'}
            </button>
          </form>

          {report && (
            <article
              aria-labelledby="xray-result-title"
              className="xray-result xray-print-sheet"
            >
              <header className="xray-report-masthead">
                <div className="xray-report-brand">
                  <span
                    className="material-symbols-outlined"
                    aria-hidden="true"
                  >
                    radiology
                  </span>
                  <div>
                    <p>Radiolyx · Diagnostic Imaging Report</p>
                    <h2 id="xray-result-title">
                      Thoracic Radiograph — Chest X-Ray
                    </h2>
                    <span>AI-assisted report · Requires clinician review</span>
                  </div>
                </div>
                <div className="xray-report-actions">
                  <span
                    className={`xray-report-status ${report.findings.length ? 'has-findings' : ''}`}
                    role="status"
                  >
                    {report.findings.length
                      ? 'Findings for review'
                      : 'No threshold findings'}
                  </span>
                  <button
                    className="xray-print-button"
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

              {report.llm_error && (
                <p className="xray-fallback-note" role="status">
                  The reasoning model was unavailable. A rule-based summary is
                  shown instead.
                </p>
              )}
              <section
                aria-label="Patient information"
                className="xray-report-patient"
              >
                <ReportDetail
                  label="Patient name"
                  value={displayedPatientDetails.name}
                />
                <ReportDetail
                  label="MRN"
                  value={displayedPatientDetails.medicalRecordNumber}
                />
                <ReportDetail
                  label="DOB / Sex"
                  value={[
                    formatReportDate(displayedPatientDetails.dateOfBirth),
                    displayedPatientDetails.sex,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <ReportDetail
                  label="Exam date"
                  value={formatReportDate(displayedPatientDetails.examDate)}
                />
                <ReportDetail
                  label="Referring clinician"
                  value={displayedPatientDetails.referringClinician}
                />
                <div className="xray-report-indication">
                  <span>Clinical indication</span>
                  <p>
                    {displayedPatientDetails.clinicalIndication || 'Not provided'}
                  </p>
                </div>
              </section>

              <div className="xray-report-columns">
                <section
                  aria-label="Chest X-ray image"
                  className="xray-report-image-panel"
                >
                  <header>
                    <h3>Radiograph</h3>
                    <span>{selectedImage?.name}</span>
                  </header>
                  {previewUrl && (
                    <img alt="Patient chest X-ray" src={previewUrl} />
                  )}
                  <div className="xray-report-image-meta">
                    <span>Chest X-Ray</span>
                    {report.study_id !== undefined && (
                      <span>Study #{report.study_id}</span>
                    )}
                  </div>
                </section>

                <section
                  aria-labelledby="xray-findings-title"
                  className="xray-report-findings"
                >
                  <header>
                    <h3 id="xray-findings-title">Radiographic Findings</h3>
                    <span>
                      {report.findings.length
                        ? `${report.findings.length} for review`
                        : 'No threshold findings'}
                    </span>
                  </header>
                  {report.examination_overview && (
                    <p className="xray-report-overview">
                      {report.examination_overview}
                    </p>
                  )}
                  {report.findings.length > 0 ? (
                    report.findings.map((finding) => (
                      <FindingCard finding={finding} key={finding.label} />
                    ))
                  ) : (
                    <p className="xray-report-muted">
                      No findings crossed the model reporting thresholds. This
                      does not rule out disease.
                    </p>
                  )}
                  {report.not_detected.length > 0 && (
                    <p className="xray-not-detected">
                      Not detected by the models: {report.not_detected.join(', ')}
                    </p>
                  )}
                </section>
              </div>

              <section className="xray-report-section">
                <header>
                  <h3>Impression</h3>
                  <span>Radiology summary</span>
                </header>
                <ol>
                  {report.impression.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ol>
                {report.differential?.length ? (
                  <div className="xray-report-subsection">
                    <h4>Differential considerations</h4>
                    <ul>
                      {report.differential.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {report.recommendations?.length ? (
                  <div className="xray-report-subsection">
                    <h4>Recommendations</h4>
                    <ul>
                      {report.recommendations.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>

              <section className="xray-report-section">
                <header>
                  <h3>Clinical Reasoning</h3>
                  <span>SYNTHESIS</span>
                </header>
                <p>{report.narrative}</p>
                {(report.detailed_reasoning || report.clinical_significance) && (
                  <p>
                    {[
                      report.detailed_reasoning,
                      report.clinical_significance,
                    ]
                      .filter((text): text is string => Boolean(text))
                      .join(' ')}
                  </p>
                )}
              </section>

              <aside className="xray-clinical-note">
                <span className="material-symbols-outlined" aria-hidden="true">
                  health_and_safety
                </span>
                <p>
                  <strong>Decision support only — not a diagnosis.</strong>{' '}
                  Have this model-generated analysis reviewed by a qualified
                  radiologist. {report.limitations}
                </p>
              </aside>

              <footer className="xray-report-footer">
                <div>
                  <strong>{profile.fullName}</strong>
                  <span>Radiologist · Radiolyx</span>
                </div>
                <div>
                  <span>
                    Generated:{' '}
                    {reportGeneratedAt
                      ? reportGeneratedAt.toLocaleString()
                      : '—'}
                  </span>
                  {report.study_id !== undefined && (
                    <span>Report ID: RLX-{report.study_id}</span>
                  )}
                </div>
              </footer>
            </article>
          )}

        </div>
      </main>
    </div>
  )
}

function createInitialPatientDetails(): PatientDetails {
  const now = new Date()
  const localDate = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')

  return {
    name: '',
    medicalRecordNumber: generateMedicalRecordNumber(),
    dateOfBirth: '',
    sex: '',
    examDate: localDate,
    referringClinician: '',
    clinicalIndication: '',
  }
}

function generateMedicalRecordNumber() {
  return `MRN-${crypto.randomUUID().toUpperCase()}`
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

function ReportDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="xray-report-detail">
      <span>{label}</span>
      <strong>{value || 'Not provided'}</strong>
    </div>
  )
}

function FindingCard({ finding }: { finding: XrayFinding }) {
  const probability = Math.min(100, Math.max(0, finding.probability * 100))

  return (
    <section className="xray-finding">
      <div className="xray-finding-heading">
        <h4>{finding.label}</h4>
        <span className={`xray-finding-status ${finding.status}`}>
          {finding.status}
        </span>
      </div>
      <div
        aria-label={`Model probability ${Math.round(probability)} percent`}
        className="xray-probability-track"
        role="img"
      >
        <span
          className={`xray-probability-fill ${finding.status}`}
          style={{ width: `${probability}%` }}
        />
      </div>
      {finding.medical_explanation ? (
        <>
          <p>
            <strong>Medical Explanation:</strong>{' '}
            {finding.medical_explanation}
          </p>
          {finding.radiological_significance && (
            <p>
              <strong>Radiological Significance:</strong>{' '}
              {finding.radiological_significance}
            </p>
          )}
          {finding.clinical_significance && (
            <p>
              <strong>Clinical Significance:</strong>{' '}
              {finding.clinical_significance}
            </p>
          )}
        </>
      ) : (
        <p>{finding.reasoning}</p>
      )}
    </section>
  )
}

export default XrayStudyPage
