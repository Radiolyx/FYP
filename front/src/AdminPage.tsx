import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, apiRequest } from './api'
import './AdminPage.css'

type Radiologist = {
  id: number
  fullName: string
  email: string
  medicalLicenseId: string
}

type AccountForm = {
  fullName: string
  email: string
  medicalLicenseId: string
  password: string
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

function AdminPage() {
  const navigate = useNavigate()
  const [adminEmail, setAdminEmail] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [radiologists, setRadiologists] = useState<Radiologist[]>([])
  const [account, setAccount] = useState<AccountForm>({
    fullName: '',
    email: '',
    medicalLicenseId: '',
    password: '',
  })
  const [isAdmin, setIsAdmin] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeIsError, setNoticeIsError] = useState(false)

  useEffect(() => {
    let active = true
    apiRequest<{ role: string }>('/auth/me')
      .then(async (profile) => {
        if (profile.role !== 'admin') {
          await apiRequest('/auth/sign-out', { method: 'POST' })
          throw new Error('Administrator access is required.')
        }
        const result = await apiRequest<Radiologist[]>('/radiologists')
        if (active) {
          setIsAdmin(true)
          setRadiologists(result)
        }
      })
      .catch((error: unknown) => {
        if (
          active &&
          !(error instanceof ApiError && error.status === 401)
        ) {
          setNotice(getErrorMessage(error))
          setNoticeIsError(true)
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function handleAdminSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setNotice('')
    try {
      const session = await apiRequest<{ user: { role: string } }>(
        '/auth/admin/sign-in',
        {
          method: 'POST',
          body: JSON.stringify({ email: adminEmail, password: adminPassword }),
        },
      )
      if (session.user.role !== 'admin') {
        await apiRequest('/auth/sign-out', { method: 'POST' })
        throw new Error('Administrator access is required.')
      }

      const result = await apiRequest<Radiologist[]>('/radiologists')
      setIsAdmin(true)
      setRadiologists(result)
      setAdminPassword('')
    } catch (error) {
      setNotice(getErrorMessage(error))
      setNoticeIsError(true)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCreateRadiologist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setNotice('')
    try {
      const created = await apiRequest<Radiologist>('/radiologists', {
        method: 'POST',
        body: JSON.stringify(account),
      })
      setRadiologists((current) => [created, ...current])
      setAccount({
        fullName: '',
        email: '',
        medicalLicenseId: '',
        password: '',
      })
      setNotice('Radiologist account created.')
      setNoticeIsError(false)
    } catch (error) {
      setNotice(getErrorMessage(error))
      setNoticeIsError(true)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSignOut() {
    try {
      await apiRequest('/auth/sign-out', { method: 'POST' })
      navigate('/')
    } catch (error) {
      setNotice(getErrorMessage(error))
      setNoticeIsError(true)
    } finally {
      setAdminPassword('')
    }
  }

  if (checkingSession) {
    return (
      <main className="admin-page">
        <p className="admin-loading">Verifying administrator session…</p>
      </main>
    )
  }

  if (!isAdmin) {
    return (
      <main className="admin-page">
        <section className="admin-login-card">
          <Link className="admin-brand" to="/">
            <span className="material-symbols-outlined" aria-hidden="true">
              neurology
            </span>
            Radiolyx VLM Platform
          </Link>
          <p className="admin-eyebrow">RESTRICTED ACCESS</p>
          <h1>Administrator portal</h1>
          <p className="admin-description">
            Sign in with the provisioned administrator account to create
            radiologist IDs.
          </p>

          {notice && (
            <p className="admin-notice is-error" role="alert">
              {notice}
            </p>
          )}

          <form className="admin-form" onSubmit={handleAdminSignIn}>
            <label htmlFor="admin-email">Administrator ID</label>
            <input
              autoComplete="username"
              id="admin-email"
              onChange={(event) => setAdminEmail(event.target.value)}
              required
              type="email"
              value={adminEmail}
            />
            <label htmlFor="admin-password">Password</label>
            <input
              autoComplete="current-password"
              id="admin-password"
              onChange={(event) => setAdminPassword(event.target.value)}
              required
              type="password"
              value={adminPassword}
            />
            <button className="admin-primary-button" disabled={submitting}>
              {submitting ? 'Verifying…' : 'Sign in as administrator'}
            </button>
          </form>

          <Link className="admin-back-link" to="/">
            Return to clinician sign in
          </Link>
        </section>
      </main>
    )
  }

  return (
    <main className="admin-page">
      <header className="admin-topbar">
        <Link className="admin-brand" to="/admin">
          <span className="material-symbols-outlined" aria-hidden="true">
            neurology
          </span>
          Radiolyx Admin
        </Link>
        <button className="admin-signout-button" onClick={handleSignOut}>
          Sign out
        </button>
      </header>

      <section className="admin-dashboard">
        <p className="admin-eyebrow">ADMINISTRATION / IDENTITIES</p>
        <h1>Radiologist accounts</h1>
        <p className="admin-description">
          Create clinician IDs. Only the administrator can provision or manage
          these accounts.
        </p>

        {notice && (
          <p
            className={`admin-notice ${noticeIsError ? 'is-error' : 'is-success'}`}
            role={noticeIsError ? 'alert' : 'status'}
          >
            {notice}
          </p>
        )}

        <div className="admin-dashboard-grid">
          <section className="admin-panel">
            <h2>Create radiologist ID</h2>
            <p className="admin-panel-description">
              Set the clinician’s initial sign-in credentials.
            </p>
            <form className="admin-form" onSubmit={handleCreateRadiologist}>
              <label htmlFor="radiologist-name">Full name</label>
              <input
                autoComplete="name"
                id="radiologist-name"
                maxLength={100}
                onChange={(event) =>
                  setAccount({ ...account, fullName: event.target.value })
                }
                required
                value={account.fullName}
              />
              <label htmlFor="radiologist-email">Hospital email</label>
              <input
                autoComplete="email"
                id="radiologist-email"
                maxLength={255}
                onChange={(event) =>
                  setAccount({ ...account, email: event.target.value })
                }
                required
                type="email"
                value={account.email}
              />
              <label htmlFor="radiologist-license">Medical license ID</label>
              <input
                id="radiologist-license"
                maxLength={80}
                onChange={(event) =>
                  setAccount({
                    ...account,
                    medicalLicenseId: event.target.value,
                  })
                }
                required
                value={account.medicalLicenseId}
              />
              <label htmlFor="radiologist-password">Temporary password</label>
              <input
                autoComplete="new-password"
                id="radiologist-password"
                minLength={12}
                onChange={(event) =>
                  setAccount({ ...account, password: event.target.value })
                }
                required
                type="password"
                value={account.password}
              />
              <p className="admin-hint">
                Use at least 12 characters. Passwords are stored as hashes.
              </p>
              <button
                className="admin-primary-button"
                disabled={submitting}
                type="submit"
              >
                {submitting ? 'Creating…' : 'Create radiologist ID'}
              </button>
            </form>
          </section>

          <section className="admin-panel">
            <div className="admin-list-heading">
              <div>
                <h2>Provisioned radiologists</h2>
                <p className="admin-panel-description">
                  {radiologists.length} active{' '}
                  {radiologists.length === 1 ? 'account' : 'accounts'}
                </p>
              </div>
              <span className="admin-count">{radiologists.length}</span>
            </div>
            {radiologists.length === 0 ? (
              <p className="admin-empty">No radiologist IDs created yet.</p>
            ) : (
              <ul className="radiologist-list">
                {radiologists.map((radiologist) => (
                  <li className="radiologist-list-item" key={radiologist.id}>
                    <span className="radiologist-avatar" aria-hidden="true">
                      {radiologist.fullName.charAt(0).toUpperCase()}
                    </span>
                    <span className="radiologist-details">
                      <strong>{radiologist.fullName}</strong>
                      <span>{radiologist.email}</span>
                      <span className="radiologist-license">
                        {radiologist.medicalLicenseId}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </section>
    </main>
  )
}

export default AdminPage
