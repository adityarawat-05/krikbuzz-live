import { useEffect, useRef, useState } from 'react'
import {
  predictions,
} from './data/sampleMatch.js'
import './App.css'

const API_BASE = 'http://localhost:5001'

function CricketMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <circle cx="20" cy="20" r="18" fill="currentColor" />
        <path d="M12 7.5c7 4.1 12.8 10 16.7 17.1M7.5 12c7.1 3.9 13 9.7 17.1 16.7" stroke="#08110c" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M27.3 7.8 12 32.2M32.2 12 7.8 27.3" stroke="#08110c" strokeWidth="1.4" strokeLinecap="round" opacity=".7" />
      </svg>
    </span>
  )
}

function Header({ apiStatus, user, onOpenAuth, onLogout }) {
  const links = [
    ['Live', '#live'],
    ['Predictions', '#predictions'],
    ['Leaderboard', '#leaderboard'],
    ['Chat', '#chat'],
  ]

  return (
    <header className="site-header">
      <a className="brand" href="#top" aria-label="Krikbuzz Live home">
        <CricketMark />
        <span className="brand-name">krikbuzz<span>live</span></span>
      </a>
      <nav className="main-nav" aria-label="Main navigation">
        {links.map(([label, href], index) => (
          <a className={index === 0 ? 'nav-link active' : 'nav-link'} href={href} key={label}>
            {index === 0 && <span className="nav-live-dot" />}
            {label}
          </a>
        ))}
      </nav>
      <div className="header-profile">
        <span className="status-indicator" />
        <span>Match centre</span>
        {user ? (
          <button className="profile-avatar auth-user-button" type="button" onClick={onLogout} aria-label="Log out" title="Log out">
            {user.name.slice(0, 1).toUpperCase()}
          </button>
        ) : (
          <button className="profile-avatar auth-user-button" type="button" onClick={onOpenAuth} aria-label="Sign up or log in">
            +
          </button>
        )}
        <span className={`api-status ${apiStatus}`} role="status" aria-live="polite">
          <span className="api-status-dot" />
          {apiStatus === 'connected'
            ? 'API Connected'
            : apiStatus === 'disconnected'
              ? 'API Disconnected'
              : 'Connecting...'}
        </span>
      </div>
    </header>
  )
}

function SectionTitle({ eyebrow, title, titleId, action }) {
  return (
    <div className="section-title">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 id={titleId}>{title}</h2>
      </div>
      {action}
    </div>
  )
}

function TeamBadge({ teamName, side, featured = false }) {
  return (
    <div className={`team-badge team-${side} ${featured ? 'featured' : ''}`}>
      {teamName.slice(0, 3).toUpperCase()}
    </div>
  )
}

function getInningsLabel(currentInnings) {
  const suffix =
    currentInnings === 1 ? 'ST' : currentInnings === 2 ? 'ND' : currentInnings === 3 ? 'RD' : 'TH'
  return `${currentInnings}${suffix} INNINGS`
}

function isBallMessage(message) {
  const ball = message?.data

  return (
    message?.type === 'ball' &&
    ball !== null &&
    typeof ball === 'object' &&
    !Array.isArray(ball) &&
    ball.matchId === 'demo' &&
    Number.isSafeInteger(ball.seq) &&
    ball.seq > 0 &&
    Number.isInteger(ball.innings) &&
    Number.isInteger(ball.over) &&
    Number.isInteger(ball.ball) &&
    Number.isInteger(ball.runs) &&
    Number.isInteger(ball.wickets) &&
    ball.extras !== null &&
    typeof ball.extras === 'object' &&
    typeof ball.isLegalDelivery === 'boolean' &&
    typeof ball.eventType === 'string' &&
    typeof ball.commentary === 'string' &&
    typeof ball.commentaryGenerated === 'boolean' &&
    typeof ball.createdAt === 'string'
  )
}

function isCommentaryMessage(message) {
  const delivery = message?.data

  return (
    message?.type === 'commentary' &&
    delivery !== null &&
    typeof delivery === 'object' &&
    !Array.isArray(delivery) &&
    delivery.matchId === 'demo' &&
    Number.isSafeInteger(delivery.seq) &&
    typeof delivery.commentary === 'string' &&
    delivery.commentaryGenerated === true
  )
}

function getDeliveryResult(delivery) {
  switch (delivery.eventType) {
    case 'dot':
      return 'DOT'
    case 'single':
      return '1 RUN'
    case 'two':
    case 'three':
      return `${delivery.runs} RUNS`
    case 'four':
      return 'FOUR'
    case 'six':
      return 'SIX'
    case 'wicket':
      return 'WICKET'
    case 'wide':
      return 'WIDE'
    case 'no-ball':
      return 'NO-BALL'
    default:
      return `${delivery.runs} RUN${delivery.runs === 1 ? '' : 'S'}`
  }
}

function getDeliveryKind(eventType) {
  if (eventType === 'four' || eventType === 'six') return 'boundary'
  if (eventType === 'wicket') return 'wicket'
  if (eventType === 'wide' || eventType === 'no-ball') return 'extra'
  return 'single'
}

function AuthPanel({ open, onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const closeButtonRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    closeButtonRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = mode === 'signup'
        ? form
        : { email: form.email, password: form.password }
      const response = await fetch(`${API_BASE}/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Authentication failed')
      localStorage.setItem('krikbuzz_token', data.token)
      localStorage.setItem('krikbuzz_user', JSON.stringify(data.user))
      onAuthenticated(data.user)
      onClose()
    } catch (authError) {
      setError(authError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-overlay" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <form className="card auth-panel" onSubmit={submit}>
        <button ref={closeButtonRef} className="auth-close" type="button" onClick={onClose} aria-label="Close authentication dialog">×</button>
        <p className="eyebrow">KRIKBUZZ LIVE ACCOUNT</p>
        <h2 id="auth-title">{mode === 'login' ? 'Welcome back' : 'Join the fan zone'}</h2>
        {mode === 'signup' && (
          <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        )}
        <label>Email<input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></label>
        <label>Password<input type="password" minLength={8} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}</button>
        <button className="auth-switch" type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError('') }}>
          {mode === 'login' ? 'Create an account' : 'Already have an account? Log in'}
        </button>
      </form>
    </div>
  )
}

function FeaturedMatch({ match, matchesStatus }) {
  if (matchesStatus === 'loading') {
    return (
      <section className="card featured-card match-state-card" id="live" aria-label="Featured live match">
        <div className="match-state" role="status">
          <span className="match-loading-dot" />
          <p>Loading match data...</p>
        </div>
      </section>
    )
  }

  if (matchesStatus === 'error') {
    return (
      <section className="card featured-card match-state-card" id="live" aria-label="Featured live match">
        <div className="match-state" role="alert">
          <h2>Unable to load match data</h2>
          <p>Check that the backend is running on port 5001, then refresh the page.</p>
        </div>
      </section>
    )
  }

  if (matchesStatus === 'empty') {
    return (
      <section className="card featured-card match-state-card" id="live" aria-label="Featured live match">
        <div className="match-state">
          <h2>No matches available</h2>
          <p>There are no matches to display right now.</p>
        </div>
      </section>
    )
  }

  const inningsLabel = getInningsLabel(match.currentInnings)
  const statusLabel = match.status === 'live' ? 'LIVE NOW' : match.status.toUpperCase()

  return (
    <section className="card featured-card" id="live" aria-labelledby="match-title">
      <div className="match-card-top">
        <div className="live-label"><span /> {statusLabel}</div>
        <span className="match-format">{match.format}</span>
      </div>
      <div className="match-scoreboard">
        <div className="score-team">
          <TeamBadge teamName={match.homeTeam} side="home" featured />
          <div>
            <p className="team-name">{match.homeTeam}</p>
            <p className="team-score">{match.homeScore}<span>/{match.homeWickets}</span></p>
            <p className="team-overs">{match.homeOvers} overs</p>
          </div>
        </div>
        <div className="versus">
          <span>VS</span>
          <span className="versus-line" />
        </div>
        <div className="score-team score-team-away">
          <div className="score-team-info">
            <p className="team-name">{match.awayTeam}</p>
            <p className="team-score">{match.awayScore}<span>/{match.awayWickets}</span></p>
            <p className="team-overs">{match.awayOvers} overs</p>
          </div>
          <TeamBadge teamName={match.awayTeam} side="away" featured />
        </div>
      </div>
      <div className="match-status">
        <span className="innings-tag">{inningsLabel}</span>
        <span className="status-copy">{match.status.toUpperCase()}</span>
        <span className="match-ground">{match.venue}</span>
      </div>
      <div className="match-card-footer">
        <span className="match-id">MATCH ID <span>·</span> {match.id.toUpperCase()}</span>
        <span className="match-id">INNINGS <span>·</span> {match.currentInnings}</span>
      </div>
      <h2 className="visually-hidden" id="match-title">
        Featured live match: {match.homeTeam} vs {match.awayTeam}
      </h2>
    </section>
  )
}

function CommentaryPanel() {
  const [deliveries, setDeliveries] = useState([])
  const [connectionStatus, setConnectionStatus] = useState('connecting')
  const lastSequence = useRef(0)

  useEffect(() => {
    let isActive = true
    let reconnectTimer = null
    let socket = null
    let hasAttemptedConnection = false
    const reconnectDelay = 3000

    function connect() {
      if (!isActive) return

      setConnectionStatus(hasAttemptedConnection ? 'reconnecting' : 'connecting')
      hasAttemptedConnection = true
      socket = new WebSocket(
        `ws://localhost:5001/ws?matchId=demo&since=${lastSequence.current}`,
      )

      socket.onopen = () => {
        if (isActive) {
          setConnectionStatus('live')
        }
      }

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data)
          if (message?.type === 'commentary') {
            if (!isCommentaryMessage(message)) {
              console.error('Ignored an invalid commentary update from the WebSocket')
              return
            }
            setDeliveries((currentDeliveries) =>
              currentDeliveries.map((delivery) =>
                delivery.seq === message.data.seq
                  ? { ...delivery, commentary: message.data.commentary, commentaryGenerated: true }
                  : delivery,
              ),
            )
            return
          }
          if (message?.type !== 'ball') {
            return
          }
          if (!isBallMessage(message)) {
            console.error('Ignored an invalid ball message from the WebSocket')
            return
          }

          const delivery = message.data
          if (delivery.seq <= lastSequence.current) {
            return
          }

          lastSequence.current = delivery.seq
          setDeliveries((currentDeliveries) => {
            const withoutDuplicate = currentDeliveries.filter(
              (item) => item.seq !== delivery.seq,
            )
            return [delivery, ...withoutDuplicate].slice(0, 10)
          })
        } catch (error) {
          console.error('Could not read a WebSocket ball message:', error)
        }
      }

      socket.onerror = (error) => {
        if (!isActive) return

        console.error('WebSocket connection error:', error)
        setConnectionStatus('disconnected')
      }

      socket.onclose = () => {
        if (!isActive) return

        setConnectionStatus('reconnecting')
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null
          connect()
        }, reconnectDelay)
      }
    }

    connect()

    return () => {
      isActive = false
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
      }
      if (socket && socket.readyState < WebSocket.CLOSING) {
        socket.close(1000, 'Commentary panel unmounted')
      }
    }
  }, [])

  const statusLabels = {
    connecting: 'CONNECTING',
    live: 'LIVE',
    disconnected: 'DISCONNECTED',
    reconnecting: 'RECONNECTING',
  }

  return (
    <section className="card commentary-card" aria-labelledby="commentary-title">
      <SectionTitle
        eyebrow="THE ACTION, BALL BY BALL"
        title="Commentary"
        titleId="commentary-title"
        action={
          <span className={`live-label compact ws-status ${connectionStatus}`} role="status" aria-live="polite">
            <span />
            {statusLabels[connectionStatus]}
          </span>
        }
      />
      <div className="commentary-list">
        {deliveries.length === 0 ? (
          <p className="commentary-empty">Waiting for live deliveries…</p>
        ) : (
          deliveries.map((delivery, index) => (
            <article className="delivery" key={delivery.seq}>
              <span className="delivery-over">{`${delivery.over}.${delivery.ball}`}</span>
              <span className={`delivery-result ${getDeliveryKind(delivery.eventType)}`}>
                {getDeliveryResult(delivery)}
              </span>
              <div className="delivery-copy">
                <div>
                  <p>{delivery.commentary}</p>
                  <span className="commentary-source">
                    {delivery.commentaryGenerated ? 'AI COMMENTARY' : 'FACTUAL FALLBACK'}
                  </span>
                </div>
                {index === 0 && <span className="latest-label">LATEST</span>}
              </div>
            </article>
          ))
        )}
      </div>
      {deliveries.length > 0 && (
        <p className="text-action" aria-label="Commentary history limit">Latest 10 deliveries</p>
      )}
    </section>
  )
}

function PredictionCard({ user, onOpenAuth, match }) {
  const [selected, setSelected] = useState(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  async function submitPrediction() {
    if (!selected) return
    if (!user) {
      onOpenAuth()
      return
    }
    setBusy(true)
    setStatus('')
    try {
      const response = await fetch(`${API_BASE}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('krikbuzz_token')}`,
        },
        body: JSON.stringify({
          innings: match?.currentInnings || 1,
          over: match ? Number(String(match.homeOvers).split('.')[0]) + 1 : 18,
          bucket: selected,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Could not submit prediction')
      setStatus('Prediction submitted.')
    } catch (error) {
      setStatus(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card prediction-card" id="predictions" aria-labelledby="prediction-title">
      <div className="prediction-topline">
        <span className="prediction-icon" aria-hidden="true">✳</span>
        <span className="coming-soon">DEMO PICK</span>
      </div>
      <p className="eyebrow">YOUR CALL</p>
      <h2 id="prediction-title">How many runs<br />in the next over?</h2>
      <p className="prediction-context">
        Over {match ? Number(String(match.homeOvers).split('.')[0]) + 1 : '—'} · {match?.homeTeam || 'India'} batting
      </p>
      <div className="prediction-options" role="group" aria-label="Choose runs in the next over">
        {predictions.map((option) => (
          <button
            className={`prediction-option ${selected === option ? 'selected' : ''}`}
            key={option}
            onClick={() => setSelected(option)}
            type="button"
            aria-pressed={selected === option}
          >
            {option}
          </button>
        ))}
      </div>
      <button className="prediction-submit" type="button" onClick={submitPrediction} disabled={!selected || busy}>
        {busy ? 'Submitting…' : 'Submit prediction'}
      </button>
      <p className="demo-note">{status || (selected ? `Selected: ${selected} runs.` : 'Tap a range, then submit before the over starts.')}</p>
    </section>
  )
}

function Leaderboard() {
  const [rows, setRows] = useState([])
  const [status, setStatus] = useState('loading')
  useEffect(() => {
    let active = true
    async function loadLeaderboard() {
      try {
        const response = await fetch(`${API_BASE}/api/matches/demo/leaderboard`)
        if (!response.ok) throw new Error(`Leaderboard request failed with status ${response.status}`)
        const data = await response.json()
        if (!active) return
        setRows(data.leaderboard || [])
        setStatus('success')
      } catch {
        if (active) setStatus('error')
      }
    }
    loadLeaderboard()
    const refreshTimer = window.setInterval(loadLeaderboard, 3000)
    return () => { active = false; window.clearInterval(refreshTimer) }
  }, [])
  return (
    <section className="card leaderboard-card" id="leaderboard" aria-labelledby="leaderboard-title">
      <SectionTitle
        eyebrow="FAN STANDINGS"
        title="Leaderboard"
        titleId="leaderboard-title"
        action={<span className="period-select">THIS MATCH <span aria-hidden="true">⌄</span></span>}
      />
      <div className="leaderboard-list">
        {status === 'loading' && <p className="preview-note">Loading leaderboard…</p>}
        {status === 'error' && <p className="preview-note" role="alert">Could not load leaderboard.</p>}
        {status === 'success' && rows.length === 0 && <p className="preview-note">No scored predictions yet.</p>}
        {rows.map((entry, index) => (
          <div className="leader-row" key={entry.user.id}>
            <span className={`leader-rank ${index === 0 ? 'top-rank' : ''}`}>{String(entry.rank).padStart(2, '0')}</span>
            <span className={`leader-avatar avatar-${index % 3 + 1}`}>{entry.user.name.slice(0, 2).toUpperCase()}</span>
            <span className="leader-name">{entry.user.name}</span>
            <span className="leader-points">{entry.totalPoints} <small>pts</small></span>
          </div>
        ))}
      </div>
    </section>
  )
}

function FanChat({ user, onOpenAuth }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')
  const [connectionStatus, setConnectionStatus] = useState('connecting')
  useEffect(() => {
    let active = true
    let socket = null
    let reconnectTimer = null

    async function loadHistory() {
      try {
        const response = await fetch(`${API_BASE}/api/matches/demo/chat`)
        if (!response.ok) throw new Error('Chat history could not be loaded')
        const data = await response.json()
        if (active) setMessages(data.messages || [])
      } catch (error) {
        if (active) setStatus(error.message)
      }
    }

    function connect() {
      if (!active) return
      setConnectionStatus('connecting')
      socket = new WebSocket('ws://localhost:5001/ws?matchId=demo&since=0')
      socket.onopen = () => { if (active) setConnectionStatus('live') }
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data)
          if (message.type === 'chat') {
            setMessages((current) => {
              if (current.some((item) => item.id === message.data.id)) return current
              return [...current, message.data].slice(-30)
            })
          }
        } catch (error) {
          console.error('Could not read a fan chat event:', error)
        }
      }
      socket.onerror = () => { if (active) setConnectionStatus('disconnected') }
      socket.onclose = () => {
        if (!active) return
        setConnectionStatus('reconnecting')
        reconnectTimer = window.setTimeout(connect, 3000)
      }
    }

    loadHistory()
    connect()
    return () => {
      active = false
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Fan chat unmounted')
    }
  }, [])
  async function submit(event) {
    event.preventDefault()
    if (!user) { onOpenAuth(); return }
    setStatus('')
    try {
      const response = await fetch(`${API_BASE}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('krikbuzz_token')}`,
        },
        body: JSON.stringify({ text }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Could not send message')
      setText('')
    } catch (error) {
      setStatus(error.message)
    }
  }
  return (
    <section className="card chat-card" id="chat" aria-labelledby="chat-title">
      <SectionTitle
        eyebrow="THE STANDS ARE TALKING"
        title="Fan chat"
        titleId="chat-title"
        action={
          <span className={`online-count chat-status-${connectionStatus}`} role="status" aria-live="polite">
          <span /> {connectionStatus === 'live' ? 'Live' : connectionStatus === 'reconnecting' ? 'Reconnecting' : connectionStatus === 'disconnected' ? 'Disconnected' : 'Connecting'}
          </span>
        }
      />
      <div className="chat-messages">
        {messages.length === 0 && <p className="preview-note">No new chat messages yet.</p>}
        {messages.map((message) => (
          <article className="chat-message" key={message.id}>
            <span className="chat-avatar chat-blue">{message.user.name.slice(0, 2).toUpperCase()}</span>
            <div className="chat-bubble">
              <div className="chat-meta"><strong>{message.user.name}</strong><span>now</span></div>
              <p>{message.text}</p>
            </div>
          </article>
        ))}
      </div>
      <form className="chat-composer" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="chat-input">Write a fan chat message</label>
        <input id="chat-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Say something about the match…" maxLength={500} />
        <button type="submit" aria-label="Send message" disabled={!text.trim()}>↑</button>
      </form>
      {status && <p className="preview-note" role="alert">{status}</p>}
    </section>
  )
}

function AskMatch() {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setAnswer('')
    try {
      const response = await fetch(`${API_BASE}/api/matches/demo/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Could not answer question')
      setAnswer(data.answer)
    } catch (error) {
      setAnswer(error.message === 'Failed to fetch'
        ? 'Ask the Match is temporarily unavailable. Check your connection and try again.'
        : error.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="ask-card" aria-labelledby="ask-title">
      <div className="ask-heading">
        <span className="ask-sparkle" aria-hidden="true">✳</span>
        <span className="eyebrow">CURIOUS ABOUT THE GAME?</span>
      </div>
      <h2 id="ask-title">Ask the match.</h2>
      <p>Get grounded insights from verified match data.</p>
      <form className="ask-form" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="ask-input">Ask a question about the match</label>
        <input id="ask-input" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="What is the current score?" maxLength={1000} />
        <button type="submit" disabled={!question.trim() || busy}>{busy ? 'Asking…' : <>Ask <span aria-hidden="true">↗</span></>}</button>
      </form>
      {answer && <p className="ask-answer" role="status">{answer}</p>}
    </section>
  )
}

function App() {
  const [apiStatus, setApiStatus] = useState('connecting')
  const [featuredMatch, setFeaturedMatch] = useState(null)
  const [matchesStatus, setMatchesStatus] = useState('loading')
  const [authOpen, setAuthOpen] = useState(false)
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('krikbuzz_user') || 'null') } catch { return null }
  })

  useEffect(() => {
    let isActive = true

    async function checkApiHealth() {
      try {
        const response = await fetch('http://localhost:5001/api/health')

        if (!response.ok) {
          throw new Error(`Health check failed with status ${response.status}`)
        }

        const data = await response.json()
        if (data.status !== 'ok') {
          throw new Error('Health check returned an unexpected response')
        }

        if (isActive) {
          setApiStatus('connected')
        }
      } catch (error) {
        console.error('Could not connect to the backend health endpoint:', error)
        if (isActive) {
          setApiStatus('disconnected')
        }
      }
    }

    checkApiHealth()

    return () => {
      isActive = false
    }
  }, [])

  useEffect(() => {
    let isActive = true

    async function loadMatches() {
      try {
        const response = await fetch('http://localhost:5001/api/matches')

        if (!response.ok) {
          throw new Error(`Matches request failed with status ${response.status}`)
        }

        const data = await response.json()
        if (data.success !== true || !Array.isArray(data.matches)) {
          throw new Error('Matches endpoint returned an unexpected response')
        }

        const firstMatch = data.matches[0] ?? null
        if (isActive) {
          setFeaturedMatch(firstMatch)
          setMatchesStatus(firstMatch ? 'success' : 'empty')
        }
      } catch (error) {
        console.error('Could not load matches from the backend:', error)
        if (isActive) {
          setMatchesStatus('error')
        }
      }
    }

    loadMatches()
    const refreshTimer = window.setInterval(loadMatches, 3000)

    return () => {
      isActive = false
      window.clearInterval(refreshTimer)
    }
  }, [])

  return (
    <div className="app-shell" id="top">
      <Header
        apiStatus={apiStatus}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={() => {
          localStorage.removeItem('krikbuzz_token')
          localStorage.removeItem('krikbuzz_user')
          setUser(null)
        }}
      />
      <AuthPanel open={authOpen} onClose={() => setAuthOpen(false)} onAuthenticated={setUser} />
      <main className="dashboard">
        <div className="welcome-row">
          <div>
            <p className="eyebrow">KRIKBUZZ LIVE <span>·</span> MATCH CENTRE</p>
            <h1>The game, <span>at a glance.</span></h1>
          </div>
          <span className="demo-badge"><span /> LIVE MATCH CENTRE</span>
        </div>
        <div className="dashboard-grid">
          <div className="main-column">
            <FeaturedMatch match={featuredMatch} matchesStatus={matchesStatus} />
            <CommentaryPanel />
          </div>
          <aside className="side-column" aria-label="Match extras">
            <AskMatch />
            <PredictionCard user={user} onOpenAuth={() => setAuthOpen(true)} match={featuredMatch} />
            <Leaderboard />
            <FanChat user={user} onOpenAuth={() => setAuthOpen(true)} />
          </aside>
        </div>
        <footer className="page-footer">
          <a className="brand footer-brand" href="#top"><CricketMark /><span className="brand-name">krikbuzz<span>live</span></span></a>
          <span>Made for the love of the game.</span>
          <span className="footer-demo">DEMO DATA · NOT LIVE SCORES</span>
        </footer>
      </main>
    </div>
  )
}

export default App
