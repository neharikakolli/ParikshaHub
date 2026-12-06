import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

function App() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [register, setRegister] = useState(false);
  const [user, setUser] = useState(null);
  const [token, setToken] = useState('');
  const [out, setOut] = useState('');
  const [error, setError] = useState(false);
  const [id, setId] = useState('');
  const [version, setVersion] = useState('student-v1');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function request(port, path, body, auth = token) {
    const response = await fetch(
     `/api/${port}${path}`,
      {
        headers: {
          'Content-Type': 'application/json',
          ...(auth
            ? { Authorization: `Bearer ${auth}` }
            : {})
        },
        ...(body !== undefined
          ? {
              method: 'POST',
              body: JSON.stringify(body)
            }
          : {})
      }
    );

    const text = await response.text();

    let data;

    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }

    if (!response.ok) {
      throw new Error(
        data.error || data.message || 'Request failed'
      );
    }

    return data;
  }

  async function handleAuth(e) {
    e.preventDefault();
    setBusy(true);
    setError(false);

    try {
      const data = await request(
        3001,
        register ? '/auth/register' : '/auth/login',
        { email, password },
        ''
      );

      if (register) {
        setOut('Registration successful. Please log in.');
        setRegister(false);
      } else {
        setUser(data.user);
        setToken(data.token);
        setId(data.user.id);
        setOut('Login successful');
      }

      setPassword('');

    } catch (err) {
      setError(true);
      setOut(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function call(port, path, body, message) {
    setBusy(true);
    setError(false);

    try {
      const data = await request(port, path, body);

      setOut(
        message || data.message ||
        JSON.stringify(data, null, 2)
      );

      return data;

    } catch (err) {
      setError(true);
      setOut(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function downloadAdmitCard() {
    setBusy(true);
    setError(false);

    try {
      const response = await fetch(
      "/api/3002/me/admit-card",
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      if (!response.ok) {
        const text = await response.text();
        let message = text;

        try {
          message = JSON.parse(text).error || text;
        } catch {}

        throw new Error(message || 'Download failed');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');

      link.href = url;
      link.download = 'ParikshaHub-AdmitCard.pdf';

      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setOut('Admit card download started successfully.');

    } catch (err) {
      setError(true);
      setOut(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function publishResults() {
    if (!version.trim()) {
      setError(true);
      setOut('Enter an answer key version');
      return;
    }

    if (!window.confirm(`Publish results for ${version}?`)) {
      return;
    }

    await call(3003, '/publish', { version });
  }

  async function viewResults() {
    setResult(null);

    if (!version.trim()) {
      setError(true);
      setOut('Enter a result version');
      return;
    }

    const data = await call(
      3005,
      '/me/results/' + encodeURIComponent(version),
      undefined,
      'Published result retrieved successfully.'
    );

    if (data) {
      setResult(data);
    }
  }

  function logout() {
    setUser(null);
    setToken('');
    setPassword('');
    setEmail('');
    setOut('');
    setError(false);
    setResult(null);
    setVersion('student-v1');
  }

  // LOGIN PAGE

  if (!user) {
    return (
      <div className="login-page">

        <div className="login-intro">
          <div className="brand-icon">PH</div>

          <small>EXAMINATION MANAGEMENT PLATFORM</small>

          <h1>ParikshaHub</h1>

          <p>
            A unified platform for examination applications,
            centre allocation, evaluation and result management.
          </p>

          <div className="feature">âœ“ Secure authentication</div>
          <div className="feature">âœ“ Digital admit cards</div>
          <div className="feature">âœ“ Automated evaluation</div>
          <div className="feature">âœ“ Online examination results</div>
        </div>

        <div className="login-card">

          <small>WELCOME TO PARIKSHAHUB</small>

          <h2>
            {register ? 'Create your account' : 'Welcome back'}
          </h2>

          <p>
            {register
              ? 'Register as an examination candidate.'
              : 'Sign in to access your examination portal.'}
          </p>

          <form onSubmit={handleAuth}>

            <label>Email Address</label>

            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="Enter your email"
              required
            />

            <label>Password</label>

            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Enter your password"
              minLength={8}
              required
            />

            <button type="submit" disabled={busy}>
              {busy
                ? 'Please wait...'
                : register
                  ? 'Create Account'
                  : 'Sign In'}
            </button>

            <button
              type="button"
              className="secondary"
              onClick={() => {
                setRegister(!register);
                setOut('');
                setError(false);
              }}
            >
              {register
                ? 'Already registered? Sign In'
                : 'New candidate? Register'}
            </button>

          </form>

          {out && (
            <div className={error ? 'alert error' : 'alert success'}>
              {out}
            </div>
          )}

        </div>

      </div>
    );
  }

  // DASHBOARD

  return (
    <div className="dashboard">

      <aside className="sidebar">

        <div className="brand-icon">PH</div>

        <h2>ParikshaHub</h2>

        <small>EXAMINATION PORTAL</small>

        <div className="nav-title">WORKSPACE</div>

        <div className="nav-item active">Dashboard</div>

        {user.role === 'candidate' && (
          <>
            <div className="nav-item">Application Services</div>
            <div className="nav-item">Admit Card</div>
            <div className="nav-item">Examination Results</div>
          </>
        )}

        {user.role === 'admin' && (
          <>
            <div className="nav-item">Administration</div>
            <div className="nav-item">Centre Allocation</div>
            <div className="nav-item">Result Management</div>
          </>
        )}

        {user.role === 'evaluator' && (
          <div className="nav-item">Evaluation</div>
        )}

        <div className="sidebar-bottom">
          <p>ParikshaHub v1.0</p>
          <small>Examination Management System</small>
        </div>

      </aside>

      <main className="workspace">

        <header className="topbar">

          <div>
            <small>PARIKSHAHUB PORTAL</small>

            <h1>
              {user.role.charAt(0).toUpperCase() +
                user.role.slice(1)} Dashboard
            </h1>

            <p>{user.email}</p>
          </div>

          <div className="profile">
            <span className="role-badge">{user.role}</span>

            <button className="logout" onClick={logout}>
              Logout
            </button>
          </div>

        </header>

        {/* CANDIDATE DASHBOARD */}

        {user.role === 'candidate' && (
          <>
            <div className="welcome">
              <h2>Welcome to your examination portal</h2>
              <p>
                Manage your application, admit card
                and examination results in one place.
              </p>
            </div>

            <div className="panel">
              <label>Candidate ID</label>
              <input value={user.id} readOnly />
            </div>

            <div className="service-grid">

              <div className="panel">
                <span className="service-icon">01</span>
                <h2>Application</h2>
                <p>Submit your examination application.</p>

                <button
                  disabled={busy}
                  onClick={() =>
                    call(
                      3001,
                      '/candidates',
                      { id: user.id },
                      'Application submitted successfully.'
                    )
                  }
                >
                  Submit Application
                </button>
              </div>

              <div className="panel">
                <span className="service-icon">02</span>
                <h2>Exam Fee</h2>
                <p>Complete the simulated examination payment.</p>

                <button
                  disabled={busy}
                  onClick={() =>
                    call(
                      3004,
                      '/payment',
                      {
                        id: user.id,
                        gateway: user.id
                      },
                      'Payment simulation completed.'
                    )
                  }
                >
                  Simulate Payment
                </button>
              </div>

              <div className="panel">
                <span className="service-icon">03</span>
                <h2>Admit Card</h2>
                <p>Download your examination admit card.</p>
                <button disabled={busy} onClick={()=>call(3002,'/me/card-status')}>
                    Check Card Status
                </button>

                <button
                  disabled={busy}
                  onClick={downloadAdmitCard}
                >
                  Download PDF
                </button>
              </div>

            </div>

            <div className="panel">

              <h2>Examination Results</h2>

              <label>Result Version</label>

              <input
                value={version}
                onChange={e => {
                  setVersion(e.target.value);
                  setResult(null);
                }}
              />

              <button disabled={busy} onClick={viewResults}>
                View Results
              </button>

              {result && (
                <div className="result-card">

                  <div className="result-header">
                    <h2>Score Report</h2>
                    <span className="published">Published</span>
                  </div>

                  <div className="score-grid">

                    <div className="score">
                      <span>Raw Marks</span>
                      <strong>{result.raw}</strong>
                    </div>

                    <div className="score">
                      <span>Normalized Marks</span>
                      <strong>{result.normalized}</strong>
                    </div>

                    <div className="score">
                      <span>Wrong Answers</span>
                      <strong>{result.wrong}</strong>
                    </div>

                  </div>

                  <p>Examination Shift: {result.shift}</p>
                  <p>Result Version: {result.version}</p>

                  <p>
                    Published on:{' '}
                    {new Date(result.publishedAt).toLocaleString()}
                  </p>

                </div>
              )}

            </div>
          </>
        )}

        {user.role === 'candidate' && (
          <div className="panel">
            <h2>Additional Candidate Services</h2>
            <label>Update Photograph</label>
            <input
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy}
              onChange={e => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 1400000) {
                  alert('Please select an image below 1.4 MB');
                  return;
                }
                const reader = new FileReader();
                reader.onload = () =>
                  call(3002, '/me/photo', {
                    photo: reader.result
                  });
                reader.readAsDataURL(file);
              }}
            />
            <div className="actions">
              <button disabled={busy} onClick={() => {
                const question = Number(prompt('Question number (1-150)'));
                const reason = prompt('Reason for objection');
                if (!reason || !Number.isInteger(question) ||
                    question < 1 || question > 150) return;
                if (confirm('Submit objection with simulated Rs.100 fee?')) {
                  call(3003, '/objections', {
                    version, question, reason
                  });
                }
              }}>
                Submit Objection
              </button>
              <button disabled={busy}
                onClick={() => call(3003, '/me/objections')}>
                View Objections and Refunds
              </button>
              <button disabled={busy} onClick={() => {
                const oldVersion = prompt('Previous result version');
                if (!oldVersion) return;
                call(3003,
                  '/me/changes/' +
                  encodeURIComponent(oldVersion) + '/' +
                  encodeURIComponent(version)
                );
              }}>
                Compare Revised Results
              </button>
            </div>
          </div>
        )}
        {/* ADMIN DASHBOARD */}

        {user.role === 'admin' && (
          <>
            <div className="welcome">
              <h2>Administration Workspace</h2>
              <p>
                Manage examination payments, allocations,
                admit cards and result publication.
              </p>
            </div>

            <div className="panel">

              <h2>Examination Administration</h2>

              <label>Candidate ID</label>

              <input
                value={id}
                onChange={e => setId(e.target.value)}
              />

              <div className="actions">

                <button
                  disabled={busy}
                  onClick={() => call(3001, '/payments')}
                >
                  View Payments
                </button>

                <button
                  disabled={busy}
                  onClick={() =>
                    call(3002, '/allocate', {
                      candidates: [
                        {
                          id,
                          time: 1,
                          prefs: ['A'],
                          accessible: false
                        }
                      ],
                      centres: [
                        {
                          id: 'A1',
                          district: 'A',
                          capacity: 20,
                          accessible: true
                        }
                      ]
                    })
                  }
                >
                  Allocate Demo Exam Centre
                </button>

                <button
                  disabled={busy}
                  onClick={() => call(3002, '/cards')}
                >
                  View Admit Card Status
                </button>

              </div>

            </div>
          </>
        )}

        {user.role === 'admin' && (
          <div className="panel">
            <h2>Advanced Administration</h2>
            <div className="actions">
              <button disabled={busy} onClick={() => {
                if (!confirm('Replace existing allocations with demo shift allocations?')) return;
                call(3002, '/allocate/shifts', {
                  candidates: [{
                    id,
                    time: 1,
                    prefs: ['A'],
                    accessible: false,
                    scribe: false
                  }],
                  centres: [
                    {id:'A1',district:'A',capacity:20,accessible:true,scribes:5},
                    {id:'A2',district:'A',capacity:20,accessible:true,scribes:5}
                  ]
                });
              }}>
                Allocate Demo Shifts
              </button>
              <button disabled={busy} onClick={() => {
                const cancelledCentre = prompt('Centre ID to cancel');
                if (cancelledCentre &&
                    confirm('Cancel centre and reallocate candidates?')) {
                  call(3002, '/allocate/cancel', {
                    cancelledCentre
                  });
                }
              }}>
                Cancel Exam Centre
              </button>
              <button disabled={busy} onClick={() => {
                const value = prompt(
                  'Release date and time (YYYY-MM-DDTHH:mm:ss)'
                );
                if (!value) return;
                const release = new Date(value);
                if (!Number.isFinite(release.getTime())) {
                  alert('Invalid release date');
                  return;
                }
                const reason = prompt('Publication reason');
                if (!reason) return;
                call(3003, '/publish', {
                  version,
                  releaseAt: release.toISOString(),
                  reason
                });
              }}>
                Schedule Result Publication
              </button>
              <button disabled={busy}
                onClick={() => call(3003,
                  '/notifications/start', {version})}>
                Notify Candidates
              </button>
              <button disabled={busy}
                onClick={() => call(3003,
                  '/notifications/departments', {version})}>
                Notify Departments
              </button>
              <button disabled={busy}
                onClick={() => call(3003,
                  '/notifications/status')}>
                Notification Status
              </button>
              <button disabled={busy}
                onClick={() => call(3003,
                  '/objections/pending')}>
                Pending Objections
              </button>
              <button disabled={busy} onClick={() => {
                const objectionId = prompt('Objection ID');
                if (!objectionId) return;
                const decision = prompt('Enter uphold or reject');
                if (!['uphold','reject'].includes(decision)) return;
                call(3003, '/objections/decide', {
                  id: objectionId,
                  upheld: decision === 'uphold'
                });
              }}>
                Decide Objection
              </button>
              <button disabled={busy}
                onClick={() => call(3003,
                  '/attendance/conflicts')}>
                Attendance Conflicts
              </button>
              <button disabled={busy}
                onClick={() => call(3003,
                  '/attendance/status')}>
                Attendance Status
              </button>
            </div>
          </div>
        )}
        {['admin','evaluator'].includes(user.role) && (
          <div className="panel">
            <h2>Manual Answer Sheet Review</h2>
            <div className="actions">
              <button disabled={busy}
                onClick={() => call(3003, '/review/pending')}>
                Pending Reviews
              </button>
              <button disabled={busy} onClick={() => {
                const sheetId = prompt('Answer sheet ID');
                const reason = prompt('Review reason');
                if (sheetId && reason) {
                  call(3003, '/review/flag', {
                    id: sheetId,
                    shift: '1',
                    reason
                  });
                }
              }}>
                Flag Unreadable Sheet
              </button>
            </div>
          </div>
        )}
        {/* SCORING DASHBOARD */}

        {['admin', 'evaluator'].includes(user.role) && (
          <div className="panel">

            <h2>Evaluation and Scoring</h2>

            <label>Candidate ID</label>

            <input
              value={id}
              onChange={e => setId(e.target.value)}
            />

            <div className="actions">

              <button
                disabled={busy}
                onClick={() =>
                  call(
                    3003,
                    '/upload/part',
                    {
                      id,
                      part: 0,
                      data: ['A', 'B']
                    },
                    'Sample answer sheet uploaded.'
                  )
                }
              >
                Upload Sample Answer Sheet
              </button>

              <button
                disabled={busy}
                onClick={() =>
                  call(
                    3003,
                    '/upload/finish',
                    {
                      id,
                      parts: 1,
                      shift: '1'
                    },
                    'Answer sheet upload completed.'
                  )
                }
              >
                Complete Upload
              </button>

            </div>

            <label>Answer Key Version</label>

            <input
              value={version}
              onChange={e => setVersion(e.target.value)}
            />

            <div className="actions">

              <button
                disabled={busy}
                onClick={() =>
                  call(3003, '/keys', {
                    version,
                    key: [['A'], null]
                  })
                }
              >
                Queue Scoring
              </button>

              <button
                disabled={busy}
                onClick={() =>
                  call(
                    3003,
                    '/marks/' + encodeURIComponent(version)
                  )
                }
              >
                View Draft Marks
              </button>

              {user.role === 'admin' && (
                <button
                  className="publish-button"
                  disabled={busy}
                  onClick={publishResults}
                >
                  Publish Results
                </button>
              )}

            </div>

          </div>
        )}

        <div className="panel">

          <h2>Activity Output</h2>

          <pre className={error ? 'output-error' : ''}>
            {busy
              ? 'Processing request...'
              : out || 'No recent activity.'}
          </pre>

        </div>

        <footer>
          ParikshaHub Â· Examination Management Platform
        </footer>

      </main>

    </div>
  );
}

createRoot(
  document.getElementById('root')
).render(<App />);



