import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, apiRequest } from './api'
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
  scanRegion: string
  otherScanRegion: string
}

type CtReport = {
  modality: 'ct'
  examination_overview: string
  models_used: string[]
  model_scores: Record<string, number>
  fracture_probability: number
  status: 'Present' | 'Uncertain' | 'Absent'
  impression: string[]
  recommendations: string[]
  detailed_reasoning: string
  diagnostic_disclaimer: string
  medical_record_number?: string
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

function CtStudyPage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<RadiologistSession | null>(null)
  const [sessionError, setSessionError] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const [selectedImage, setSelectedImage] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [report, setReport] = useState<CtReport | null>(null)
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

  function handleSelectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!supportedImageExtensions.has(extension)) {
      setAnalysisError('Choose a PNG, JPG, BMP, or TIFF CT image.')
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
    formData.append('medicalRecordNumber', submittedPatientDetails.medicalRecordNumber)
    formData.append('name', submittedPatientDetails.name)
    formData.append('dateOfBirth', submittedPatientDetails.dateOfBirth)
    formData.append('examDate', submittedPatientDetails.examDate)
    if (submittedPatientDetails.sex) formData.append('sex', submittedPatientDetails.sex)
    if (submittedPatientDetails.referringClinician) {
      formData.append('referringClinician', submittedPatientDetails.referringClinician)
    }
    if (submittedPatientDetails.clinicalIndication) {
      formData.append('clinicalIndication', submittedPatientDetails.clinicalIndication)
    }

    try {
      const result = await apiRequest<CtReport>('/ct/report', {
        method: 'POST',
        body: formData,
      })
      setReport(result)
      setSavedPatientDetails({
        ...submittedPatientDetails,
        medicalRecordNumber:
          result.medical_record_number ?? submittedPatientDetails.medicalRecordNumber,
      })
      setReportGeneratedAt(new Date())
    } catch (error) {
      setAnalysisError(
        error instanceof Error
          ? error.message
          : 'Unable to analyze this CT image.',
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
          </button>
        </div>
      </header>

      <main className="xray-page-main">
        <div className="xray-page-content">
          <Link className="xray-back-link" to="/portal">
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            Radiology Worklist
          </Link>

          <header className="xray-page-heading">
            <p className="xray-eyebrow">SKELETAL / BONE TRAUMA</p>
            <h1>CT Scan Fracture Analysis</h1>
            <p>Upload an axial CT image for three-model bone-fracture assessment.</p>
          </header>

          <section className="xray-upload-card" aria-label="CT image and patient details">
            <form className="xray-upload-form" onSubmit={handleAnalyze}>
              <div className="xray-upload-heading">
                <span className="material-symbols-outlined" aria-hidden="true">
                  view_in_ar
                </span>
                <div>
                  <h2>CT study input</h2>
                  <p>PNG, JPG, BMP, or TIFF · Maximum 50 MB</p>
                </div>
              </div>

              {analysisError && (
                <div className="xray-status-banner" role="alert">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    warning
                  </span>
                  <div>
                    <strong>Unable to complete analysis</strong>
                    <p>{analysisError}</p>
                  </div>
                </div>
              )}

              <button
                className="xray-choose-button"
                onClick={() => imageInput.current?.click()}
                type="button"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  add_photo_alternate
                </span>
                {selectedImage ? 'Replace CT image' : 'Select CT image'}
              </button>
              <input
                accept=".png,.jpg,.jpeg,.bmp,.tif,.tiff"
                className="xray-file-input"
                onChange={handleSelectImage}
                ref={imageInput}
                type="file"
              />

              {previewUrl && (
                <div className="xray-selected-image">
                  <img alt="Selected CT" src={previewUrl} />
                  <div className="xray-image-file">
                    <span>{selectedImage?.name}</span>
                    <span>{formatBytes(selectedImage?.size ?? 0)}</span>
                  </div>
                </div>
              )}

              <div className="xray-patient-form">
                <div className="xray-upload-heading">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    badge
                  </span>
                  <div>
                    <h2>Patient information</h2>
                    <p>Required fields are marked</p>
                  </div>
                </div>
                <div className="xray-patient-fields">
                  <PatientField label="Patient name" required>
                    <input
                      onChange={(event) => updateField(setPatientDetails, 'name', event.currentTarget.value)}
                      required
                      value={patientDetails.name}
                    />
                  </PatientField>
                  <PatientField label="Medical record number">
                    <input
                      onChange={(event) => updateField(setPatientDetails, 'medicalRecordNumber', event.currentTarget.value)}
                      value={patientDetails.medicalRecordNumber}
                    />
                  </PatientField>
                  <PatientField label="Date of birth">
                    <input
                      onChange={(event) => updateField(setPatientDetails, 'dateOfBirth', event.currentTarget.value)}
                      type="date"
                      value={patientDetails.dateOfBirth}
                    />
                  </PatientField>
                  <PatientField label="Sex">
                    <select
                      onChange={(event) => updateField(setPatientDetails, 'sex', event.currentTarget.value)}
                      value={patientDetails.sex}
                    >
                      <option value="">Not provided</option>
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Other">Other</option>
                    </select>
                  </PatientField>
                  <PatientField label="Exam date" required>
                    <input
                      onChange={(event) => updateField(setPatientDetails, 'examDate', event.currentTarget.value)}
                      required
                      type="date"
                      value={patientDetails.examDate}
                    />
                  </PatientField>
                  <PatientField label="Scan region (not AI-detected)" required>
                    <select
                      onChange={(event) => updateField(setPatientDetails, 'scanRegion', event.currentTarget.value)}
                      required
                      value={patientDetails.scanRegion}
                    >
                      <option value="">Select region</option>
                      <option value="Hand">Hand</option>
                      <option value="Foot">Foot</option>
                      <option value="Other">Other</option>
                    </select>
                  </PatientField>
                  {patientDetails.scanRegion === 'Other' && (
                    <PatientField label="Other scan region" required>
                      <input
                        onChange={(event) => updateField(setPatientDetails, 'otherScanRegion', event.currentTarget.value)}
                        required
                        value={patientDetails.otherScanRegion}
                      />
                    </PatientField>
                  )}
                  <PatientField label="Referring clinician">
                    <input
                      onChange={(event) => updateField(setPatientDetails, 'referringClinician', event.currentTarget.value)}
                      value={patientDetails.referringClinician}
                    />
                  </PatientField>
                  <div className="xray-field xray-field-wide">
                    <span>Clinical indication</span>
                    <textarea
                      onChange={(event) => updateField(setPatientDetails, 'clinicalIndication', event.currentTarget.value)}
                      value={patientDetails.clinicalIndication}
                    />
                  </div>
                </div>
              </div>

              <button className="xray-analyze-button" disabled={isAnalyzing || !selectedImage} type="submit">
                <span className="material-symbols-outlined" aria-hidden="true">
                  {isAnalyzing ? 'progress_activity' : 'neurology'}
                </span>
                {isAnalyzing ? 'Analyzing CT…' : 'Analyze CT image'}
              </button>
            </form>
          </section>

          {report ? (
            <article className="xray-result xray-print-sheet">
              <header className="xray-report-masthead">
                <div className="xray-report-brand">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    view_in_ar
                  </span>
                  <div>
                    <p>Radiolyx · Diagnostic Imaging Report</p>
                    <h2>CT Scan — Bone / Skeletal Fracture</h2>
                    <span>AI-assisted fracture classification · Radiologist review required</span>
                  </div>
                </div>
                <div className="xray-report-actions xray-no-print">
                  <span className="xray-report-status">UNSIGNED</span>
                  <button
                    className="xray-report-print-button"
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

              <section className="xray-report-patient" aria-label="Patient information">
                <ReportDetail label="Patient name" value={displayedPatientDetails.name} />
                <ReportDetail label="MRN" value={displayedPatientDetails.medicalRecordNumber} />
                <ReportDetail
                  label="DOB / Sex"
                  value={[formatReportDate(displayedPatientDetails.dateOfBirth), displayedPatientDetails.sex].filter(Boolean).join(' · ')}
                />
                <ReportDetail label="Exam date" value={formatReportDate(displayedPatientDetails.examDate)} />
                <ReportDetail
                  label="Scan region"
                  value={formatScanRegion(displayedPatientDetails)}
                />
                <ReportDetail label="Referring clinician" value={displayedPatientDetails.referringClinician} />
                <div className="xray-report-indication">
                  <span>Clinical indication</span>
                  <p>{displayedPatientDetails.clinicalIndication || 'Not provided'}</p>
                </div>
              </section>

              <div className="xray-report-columns">
                <section className="xray-report-image-panel" aria-label="CT image">
                  <header>
                    <h3>CT Image</h3>
                    <span>Study image</span>
                  </header>
                  {previewUrl && <img alt="Patient CT" src={previewUrl} />}
                  <div className="xray-report-image-meta">
                    <span>CT Scan</span>
                  </div>
                </section>

                <section className="xray-report-findings" aria-label="CT radiographic findings">
                  <header>
                    <h3>Radiographic Findings</h3>
                    <span>{report.status === 'Absent' ? 'No threshold finding' : '1 for review'}</span>
                  </header>
                  <p className="xray-report-overview">{report.examination_overview}</p>
                  {report.status === 'Absent' ? (
                    <p className="xray-report-muted" role="status">
                      <strong>No fracture detected by the model</strong> for the
                      selected scan region ({formatScanRegion(displayedPatientDetails)}).
                      This low model signal does not rule out a fracture; the CT
                      image still requires radiologist review.
                    </p>
                  ) : (
                    <article className="xray-finding-card">
                      <header>
                        <h4>Bone Fracture</h4>
                        <span>{(report.fracture_probability * 100).toFixed(1)}%</span>
                      </header>
                      <p>
                        <strong>Medical explanation:</strong> Fracture is a discontinuity or loss of normal cortical and trabecular integrity in bone.
                      </p>
                      <p>
                        <strong>Radiological significance:</strong> Cortical disruption may appear as a lucent line, cortical step-off, or abnormal alignment on CT. This automated result is not a confirmed visual finding.
                      </p>
                      <p>
                        <strong>Clinical significance:</strong> The result requires correlation with symptoms, mechanism of injury, anatomical location, and radiologist review.
                      </p>
                    </article>
                  )}
                </section>
              </div>

              <section className="xray-report-section">
                <header>
                  <h3>Impression</h3>
                  <span>Radiology summary</span>
                </header>
                <ol>{report.impression.map((item) => <li key={item}>{item}</li>)}</ol>
              </section>

              <section className="xray-report-section">
                <header>
                  <h3>Recommendations</h3>
                  <span>Clinical correlation</span>
                </header>
                <ul>{report.recommendations.map((item) => <li key={item}>{item}</li>)}</ul>
              </section>

              <section className="xray-report-section">
                <header>
                  <h3>Clinical Reasoning</h3>
                  <span>SYNTHESIS</span>
                </header>
                <p>{report.detailed_reasoning}</p>
              </section>

              <section className="xray-report-disclaimer">
                <strong>Decision support only — not a diagnosis.</strong>
                <p>{report.diagnostic_disclaimer}</p>
              </section>

              <footer className="xray-report-footer">
                <div>
                  <strong>{profile.fullName}</strong>
                  <span>Radiologist · Review and signature pending</span>
                </div>
                <div>
                  <span>Generated: {reportGeneratedAt?.toLocaleString() ?? 'Not recorded'}</span>
                  <span>MRN: {displayedPatientDetails.medicalRecordNumber}</span>
                </div>
              </footer>
            </article>
          ) : null}
        </div>
      </main>
    </div>
  )
}

function PatientField({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <label className="xray-field">
      <span>{label}{required && <span> *</span>}</span>
      {children}
    </label>
  )
}

function ReportDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="xray-report-detail">
      <span>{label}</span>
      <strong>{value || 'Not provided'}</strong>
    </div>
  )
}

function updateField(
  setDetails: Dispatch<SetStateAction<PatientDetails>>,
  field: keyof PatientDetails,
  value: string,
) {
  setDetails((current) => ({ ...current, [field]: value }))
}

function formatBytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function generateMedicalRecordNumber() {
  return `MRN-${crypto.randomUUID().toUpperCase()}`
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
    scanRegion: '',
    otherScanRegion: '',
  }
}

function formatScanRegion(details: PatientDetails) {
  if (details.scanRegion === 'Other') {
    return details.otherScanRegion.trim() || 'Other (not specified)'
  }
  return details.scanRegion || 'Not provided'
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

export default CtStudyPage
