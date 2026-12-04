import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, apiRequest } from './api'
import './RadiologistPortal.css'

type RadiologistSession = {
  sub: number
  email: string
  fullName: string
  role: string
}

type ReportFilter = 'All' | 'X-Ray' | 'CT' | 'MRI'

const reportFilters: ReportFilter[] = ['All', 'X-Ray', 'CT', 'MRI']

function RadiologistPortal() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<RadiologistSession | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)
  const [activeFilter, setActiveFilter] = useState<ReportFilter>('All')
  const [patientIdentifier, setPatientIdentifier] = useState('')
  const modalitySection = useRef<HTMLElement>(null)
  const reportsSection = useRef<HTMLElement>(null)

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
      .catch((sessionError: unknown) => {
        if (sessionError instanceof ApiError && sessionError.status === 401) {
          navigate('/', { replace: true })
          return
        }
        if (active) {
          setError(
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

  async function handleSignOut() {
    try {
      await apiRequest('/auth/sign-out', { method: 'POST' })
      navigate('/', { replace: true })
    } catch (signOutError) {
      setMessage(
        signOutError instanceof Error
          ? signOutError.message
          : 'Unable to sign out. Please try again.',
      )
      setMessageIsError(true)
    }
  }

  function showMessage(nextMessage: string, isError = false) {
    setMessage(nextMessage)
    setMessageIsError(isError)
  }

  function handlePacsSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!patientIdentifier.trim()) {
      showMessage(
        'Enter a patient MRN or accession number to search.',
        true,
      )
      return
    }
    showMessage(
      'PACS search is not connected yet. No patient records were queried.',
    )
  }

  function scrollTo(section: 'studies' | 'reports') {
    const target = section === 'studies' ? modalitySection : reportsSection
    target.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (!profile) {
    return (
      <main className="portal-page portal-loading">
        <p className="portal-status">
          {error || 'Verifying radiologist credentials…'}
        </p>
        {error && (
          <Link className="portal-link" to="/">
            Return to sign in
          </Link>
        )}
      </main>
    )
  }

  return (
    <div className="portal-shell">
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
          <div className="portal-topbar-actions">
            <span className="portal-connection-badge">
              <span className="material-symbols-outlined" aria-hidden="true">
                cloud_off
              </span>
              PACS NOT CONNECTED
            </span>
            <button
              aria-label="Sign out"
              className="portal-signout"
              onClick={handleSignOut}
              title="Sign out"
              type="button"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                logout
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="portal-main">
        <div className="portal-content">
          <section aria-labelledby="duty-title" className="portal-duty">
            <div className="portal-duty-status">
              <span className="portal-live-dot" />
              <span>RADIOLOGIST SESSION • ACTIVE</span>
              <span className="portal-system-badge">
                <span className="material-symbols-outlined" aria-hidden="true">
                  cloud_off
                </span>
                PACS OFFLINE
              </span>
            </div>
            <p className="portal-kicker">Clinical Duty Session</p>
            <h1 id="duty-title">{profile.fullName}</h1>
            <p className="portal-duty-copy">
              Your secure session is active. X-Ray analysis is available;
              PACS lookup is not connected yet.
            </p>
          </section>

          <section
            aria-labelledby="modality-title"
            className="portal-section"
            id="new-study"
            ref={modalitySection}
          >
            <div className="portal-section-heading">
              <div className="portal-section-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  labs
                </span>
                <h2 id="modality-title">Initiate Study Modality</h2>
              </div>
              <span className="portal-section-label">SELECT TARGET</span>
            </div>

            <div className="modality-grid">
              <button
                className="modality-card modality-xray"
                onClick={() => navigate('/portal/xray')}
                type="button"
              >
                <span className="modality-card-main">
                  <span className="modality-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">radiology</span>
                  </span>
                  <span className="modality-copy">
                    <span className="modality-title-row">
                      <span className="modality-name">X-Ray</span>
                      <span className="modality-tag">14-LABEL MULTI-CLASS PATHOLOGY</span>
                    </span>
                    <span className="modality-description">
                      ChestX-ray14 Benchmark • 14 thoracic disease labels
                    </span>
                  </span>
                  <span className="modality-arrow material-symbols-outlined" aria-hidden="true">
                    arrow_forward
                  </span>
                </span>
                <span className="modality-card-footer">
                  <span>Atelectasis, cardiomegaly, effusion, consolidation &amp; more</span>
                  <span className="modality-action">Upload image</span>
                </span>
              </button>

              <button
                className="modality-card modality-ct"
                onClick={() => navigate('/portal/ct')}
                type="button"
              >
                <span className="modality-card-main">
                  <span className="modality-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">view_in_ar</span>
                  </span>
                  <span className="modality-copy">
                    <span className="modality-title-row">
                      <span className="modality-name">CT Scan</span>
                      <span className="modality-tag">FRACTURE DATASET</span>
                    </span>
                    <span className="modality-description">
                      Skeletal / Bone Trauma • Volumetric Slices
                    </span>
                  </span>
                  <span className="modality-arrow material-symbols-outlined" aria-hidden="true">
                    arrow_forward
                  </span>
                </span>
                <span className="modality-card-footer">
                  <span>Cortical disruption, bone trauma &amp; fracture localization</span>
                  <span className="modality-action">Import Series</span>
                </span>
              </button>

              <button
                className="modality-card modality-mri"
                onClick={() => navigate('/portal/mri')}
                type="button"
              >
                <span className="modality-card-main">
                  <span className="modality-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">grid_4x4</span>
                  </span>
                  <span className="modality-copy">
                    <span className="modality-title-row">
                      <span className="modality-name">MRI</span>
                      <span className="modality-tag">3-CLASS EVALUATION</span>
                    </span>
                    <span className="modality-description">
                      MRI classifier workflow • inference configuration pending
                    </span>
                  </span>
                  <span className="modality-arrow material-symbols-outlined" aria-hidden="true">
                    arrow_forward
                  </span>
                </span>
                <span className="modality-card-footer">
                  <span>NCR_NET, Edema, Enhancing · model scores only</span>
                  <span className="modality-action">Upload MRI</span>
                </span>
              </button>
            </div>
          </section>

          <section aria-label="PACS archive search" className="pacs-search">
            <div className="pacs-search-heading">
              <div>
                <span className="material-symbols-outlined" aria-hidden="true">
                  search
                </span>
                <span>PACS Query Engine</span>
              </div>
              <span className="pacs-offline-label">INTEGRATION UNAVAILABLE</span>
            </div>
            <form className="pacs-search-form" onSubmit={handlePacsSearch}>
              <span className="material-symbols-outlined" aria-hidden="true">
                badge
              </span>
              <input
                aria-label="Patient MRN or accession number"
                onChange={(event) => setPatientIdentifier(event.target.value)}
                placeholder="Lookup by Patient MRN or Accession #"
                type="search"
                value={patientIdentifier}
              />
              <button type="submit">
                Query
                <span className="material-symbols-outlined" aria-hidden="true">
                  search
                </span>
              </button>
            </form>
            {message && (
              <p
                aria-live="polite"
                className={`portal-feedback ${messageIsError ? 'is-error' : ''}`}
                role={messageIsError ? 'alert' : 'status'}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {messageIsError ? 'warning' : 'info'}
                </span>
                {message}
              </p>
            )}
          </section>

          <section
            aria-labelledby="reports-title"
            className="portal-section"
            id="reports"
            ref={reportsSection}
          >
            <div className="portal-section-heading">
              <div className="portal-section-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  description
                </span>
                <h2 id="reports-title">Diagnostic Reports</h2>
              </div>
              <span className="portal-count-badge">
                <span>0</span> COMPLETED
              </span>
            </div>

            <div aria-label="Filter reports by modality" className="report-filters">
              {reportFilters.map((filter) => (
                <button
                  aria-pressed={activeFilter === filter}
                  className={activeFilter === filter ? 'is-active' : ''}
                  key={filter}
                  onClick={() => setActiveFilter(filter)}
                  type="button"
                >
                  {filter}{' '}
                  <span>(0)</span>
                </button>
              ))}
            </div>

            <div className="report-empty-state">
              <span className="report-empty-icon">
                <span className="material-symbols-outlined" aria-hidden="true">
                  assignment_late
                </span>
                <span className="report-empty-badge material-symbols-outlined" aria-hidden="true">
                  hourglass_empty
                </span>
              </span>
              <div className="report-empty-copy">
                <h3>
                  {activeFilter === 'All'
                    ? 'No Reports Completed'
                    : `No ${activeFilter} Reports`}
                </h3>
                <p>
                  {activeFilter === 'All'
                    ? 'Completed diagnostic reports will appear here after studies have been processed.'
                    : `No ${activeFilter} studies have been processed in this session.`}
                </p>
              </div>
              <div className="report-status-list">
                <span>
                  <span className="report-status-dot" />
                  SESSION: ACTIVE
                </span>
                <span>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    cloud_off
                  </span>
                  DICOM LISTENER NOT CONNECTED
                </span>
              </div>
            </div>
          </section>

          <section aria-label="Model status" className="model-status">
            <span className="model-status-icon material-symbols-outlined" aria-hidden="true">
              verified_user
            </span>
            <span>
              <strong>Clinical review required</strong>
              <span>No diagnostic results are generated until a study is processed.</span>
            </span>
            <span className="material-symbols-outlined model-info" aria-hidden="true">
              info
            </span>
          </section>
        </div>
      </main>

      <nav aria-label="Main navigation" className="portal-bottom-nav">
        <button
          className="is-active"
          onClick={() => scrollTo('studies')}
          type="button"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            add_circle
          </span>
          <span>New Study</span>
        </button>
        <button onClick={() => scrollTo('reports')} type="button">
          <span className="material-symbols-outlined" aria-hidden="true">
            view_list
          </span>
          <span>Queue</span>
        </button>
        <button
          onClick={() => {
            setActiveFilter('All')
            scrollTo('reports')
          }}
          type="button"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            history
          </span>
          <span>History</span>
        </button>
        <button
          onClick={() =>
            showMessage('Workspace settings are not available yet.')
          }
          type="button"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            settings
          </span>
          <span>Settings</span>
        </button>
      </nav>
    </div>
  )
}

export default RadiologistPortal
