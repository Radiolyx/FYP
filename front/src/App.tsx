import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { apiRequest } from './api'
import AdminPage from './AdminPage'
import MriStudyPage from './MriStudyPage'
import CtStudyPage from './CtStudyPage'
import RadiologistPortal from './RadiologistPortal'
import XrayStudyPage from './XrayStudyPage'
import './App.css'

function SignInPage() {
  const navigate = useNavigate()
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [rememberToken, setRememberToken] = useState(false)
  const [passkeyOpen, setPasskeyOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!passkeyOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setPasskeyOpen(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [passkeyOpen])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setNotice('')
    try {
      const session = await apiRequest<{
        user: { role: string }
      }>('/auth/radiologist/sign-in', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      if (session.user.role !== 'radiologist') {
        throw new Error('Radiologist access is required.')
      }
      navigate('/portal')
    } catch (signInError) {
      setNotice(
        signInError instanceof Error
          ? signInError.message
          : 'Unable to sign in. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="signin-page">
      <div className="ambient-glow ambient-glow-top" aria-hidden="true" />
      <div className="ambient-glow ambient-glow-bottom" aria-hidden="true" />

      <section className="signin-content" aria-labelledby="signin-title">
        <header className="signin-header">
          <div className="brand-icon" aria-hidden="true">
            <span className="brand-icon-glow" />
            <span className="material-symbols-outlined">neurology</span>
          </div>
          <h1 id="signin-title">Radiolyx Clinical VLM</h1>
          <p>
            Authenticate via institutional credentials or biometric security
            key.
          </p>
        </header>

        <section className="credentials-card" aria-label="Institutional sign in">
          <form onSubmit={handleSubmit}>
            <div className="field-group">
              <label htmlFor="clinician-email">
                Clinician ID / Hospital Email
              </label>
              <div className="input-wrap">
                <span className="material-symbols-outlined input-icon" aria-hidden="true">
                  badge
                </span>
                <input
                  autoComplete="username"
                  onChange={(event) => setEmail(event.target.value)}
                  id="clinician-email"
                  name="email"
                  placeholder="dr.alexander@radiolyx.med"
                  required
                  type="email"
                  value={email}
                />
              </div>
            </div>

            <div className="field-group">
              <div className="label-row">
                <label htmlFor="clinician-password">Encrypted Password</label>
                <button
                  className="inline-link"
                  type="button"
                  onClick={() =>
                    setNotice('Password recovery is not available yet.')
                  }
                >
                  Forgot Key?
                </button>
              </div>
              <div className="input-wrap">
                <span className="material-symbols-outlined input-icon" aria-hidden="true">
                  lock_reset
                </span>
                <input
                  autoComplete="current-password"
                  id="clinician-password"
                  name="password"
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••••••••••"
                  required
                  type={passwordVisible ? 'text' : 'password'}
                  value={password}
                />
                <button
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={passwordVisible}
                  className="password-toggle"
                  onClick={() => setPasswordVisible((visible) => !visible)}
                  type="button"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {passwordVisible ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <label className="remember-row">
              <input
                checked={rememberToken}
                onChange={(event) => setRememberToken(event.target.checked)}
                type="checkbox"
              />
              <span className="custom-checkbox" aria-hidden="true">
                <span className="material-symbols-outlined">check</span>
              </span>
              <span>Remember hardware security token</span>
            </label>

            <button className="signin-button" type="submit" disabled={submitting}>
              <span>{submitting ? 'Verifying credentials…' : 'Secure Clinician Sign In'}</span>
              <span
                className="material-symbols-outlined signin-arrow"
                aria-hidden="true"
              >
                arrow_forward
              </span>
            </button>
            {notice && (
              <p className="form-notice" role="status" aria-live="polite">
                {notice}
              </p>
            )}
          </form>
        </section>

        <div className="alternate-auth">
          <div className="divider">
            <span>Or hardware auth</span>
          </div>
          <button
            className="passkey-button"
            onClick={() => {
              setNotice('')
              setPasskeyOpen(true)
            }}
            type="button"
          >
            <span className="fingerprint-icon" aria-hidden="true">
              <span className="material-symbols-outlined">fingerprint</span>
            </span>
            <span className="passkey-copy">
              <span className="passkey-title">
                Passkey / Face ID Authentication
              </span>
              <span className="passkey-caption">Passkey Ready • Touch Sensor</span>
            </span>
          </button>
        </div>

        <p className="create-account">
          Need an account? Contact your administrator.
          <Link className="inline-link create-link" to="/admin">
            Admin portal
          </Link>
        </p>
      </section>

      {passkeyOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPasskeyOpen(false)
          }}
          role="presentation"
        >
          <section
            aria-labelledby="passkey-title"
            aria-modal="true"
            className="passkey-modal"
            role="dialog"
          >
            <div className="modal-icon" aria-hidden="true">
              <span className="material-symbols-outlined">fingerprint</span>
            </div>
            <p className="modal-eyebrow">HARDWARE AUTHENTICATION</p>
            <h2 id="passkey-title">Passkey sign-in</h2>
            <p className="modal-description">
              Passkey authentication is not connected to an identity provider
              yet.
            </p>
            <button
              className="modal-cancel"
              onClick={() => setPasskeyOpen(false)}
              type="button"
            >
              Close
            </button>
          </section>
        </div>
      )}
    </main>
  )
}

function App() {
  const { pathname } = useLocation()

  useEffect(() => {
    document.title =
      pathname === '/admin'
        ? 'Admin Portal | Radiolyx Clinical VLM'
        : pathname === '/portal'
          ? 'Clinical Portal | Radiolyx Clinical VLM'
          : pathname === '/portal/xray'
            ? 'X-Ray Study | Radiolyx Clinical VLM'
            : pathname === '/portal/mri'
              ? 'MRI Study | Radiolyx Clinical VLM'
            : 'Radiolyx Clinical VLM | Sign In'
  }, [pathname])

  return (
    <Routes>
      <Route element={<SignInPage />} path="/" />
      <Route element={<AdminPage />} path="/admin" />
      <Route element={<RadiologistPortal />} path="/portal" />
      <Route element={<XrayStudyPage />} path="/portal/xray" />
      <Route element={<MriStudyPage />} path="/portal/mri" />
      <Route element={<CtStudyPage />} path="/portal/ct" />
      <Route element={<Navigate replace to="/admin" />} path="/signup" />
      <Route element={<Navigate replace to="/" />} path="*" />
    </Routes>
  )
}

export default App
