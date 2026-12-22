import { useEffect, useRef, useState } from 'react'
import {
  leaderboard,
  predictionOver,
  predictions,
  sampleOnlineFans,
  sampleChat,
} from './data/sampleMatch.js'
import './App.css'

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

function Header({ apiStatus }) {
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
        <span className="profile-avatar">K</span>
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
    typeof ball.createdAt === 'string'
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
                <p>{delivery.commentary}</p>
                {index === 0 && <span className="latest-label">LATEST</span>}
              </div>
            </article>
          ))
        )}
      </div>
      <button className="text-action" type="button" disabled>
        Full commentary <span aria-hidden="true">↗</span>
      </button>
    </section>
  )
}

function PredictionCard() {
  const [selected, setSelected] = useState(null)

  return (
    <section className="card prediction-card" id="predictions" aria-labelledby="prediction-title">
      <div className="prediction-topline">
        <span className="prediction-icon" aria-hidden="true">✳</span>
        <span className="coming-soon">DEMO PICK</span>
      </div>
      <p className="eyebrow">YOUR CALL</p>
      <h2 id="prediction-title">How many runs<br />in the next over?</h2>
      <p className="prediction-context">Over {predictionOver} · India batting</p>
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
      <p className="demo-note">
        {selected ? `Demo pick: ${selected} runs. Nothing has been submitted.` : 'Tap a range to preview your pick. No prediction is submitted.'}
      </p>
    </section>
  )
}

function Leaderboard() {
  return (
    <section className="card leaderboard-card" id="leaderboard" aria-labelledby="leaderboard-title">
      <SectionTitle
        eyebrow="FAN STANDINGS"
        title="Leaderboard"
        titleId="leaderboard-title"
        action={<span className="period-select">THIS MATCH <span aria-hidden="true">⌄</span></span>}
      />
      <div className="leaderboard-list">
        {leaderboard.map((user, index) => (
          <div className="leader-row" key={user.name}>
            <span className={`leader-rank ${index === 0 ? 'top-rank' : ''}`}>{String(index + 1).padStart(2, '0')}</span>
            <span className={`leader-avatar avatar-${index + 1}`}>{user.initials}</span>
            <span className="leader-name">{user.name}{user.you && <span className="you-tag">YOU</span>}</span>
            <span className="leader-points">{user.points.toLocaleString()} <small>pts</small></span>
          </div>
        ))}
      </div>
      <p className="leaderboard-note">Sample leaderboard · points are for display only</p>
    </section>
  )
}

function FanChat() {
  return (
    <section className="card chat-card" id="chat" aria-labelledby="chat-title">
      <SectionTitle
        eyebrow="THE STANDS ARE TALKING"
        title="Fan chat"
        titleId="chat-title"
        action={<span className="online-count"><span /> {sampleOnlineFans} here</span>}
      />
      <div className="chat-messages">
        {sampleChat.map((message) => (
          <article className="chat-message" key={`${message.name}-${message.time}`}>
            <span className={`chat-avatar ${message.color}`}>{message.initials}</span>
            <div className="chat-bubble">
              <div className="chat-meta"><strong>{message.name}</strong><span>{message.time}</span></div>
              <p>{message.text}</p>
            </div>
          </article>
        ))}
      </div>
      <form className="chat-composer" onSubmit={(event) => event.preventDefault()}>
        <label className="visually-hidden" htmlFor="chat-input">Write a fan chat message</label>
        <input id="chat-input" placeholder="Say something about the match…" />
        <button type="submit" aria-label="Send message" disabled>↑</button>
      </form>
      <p className="preview-note">Chat preview · sending is not enabled</p>
    </section>
  )
}

function AskMatch() {
  return (
    <section className="ask-card" aria-labelledby="ask-title">
      <div className="ask-heading">
        <span className="ask-sparkle" aria-hidden="true">✳</span>
        <span className="eyebrow">CURIOUS ABOUT THE GAME?</span>
      </div>
      <h2 id="ask-title">Ask the match.</h2>
      <p>Get the moment behind the numbers. Match insights are coming soon.</p>
      <form className="ask-form" onSubmit={(event) => event.preventDefault()}>
        <label className="visually-hidden" htmlFor="ask-input">Ask a question about the match</label>
        <input id="ask-input" placeholder="Why did India choose to bat…?" />
        <button type="submit" disabled>Ask <span aria-hidden="true">↗</span></button>
      </form>
      <span className="preview-note">PREVIEW MODE · AI INSIGHTS COMING SOON</span>
    </section>
  )
}

function App() {
  const [apiStatus, setApiStatus] = useState('connecting')
  const [featuredMatch, setFeaturedMatch] = useState(null)
  const [matchesStatus, setMatchesStatus] = useState('loading')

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

    return () => {
      isActive = false
    }
  }, [])

  return (
    <div className="app-shell" id="top">
      <Header apiStatus={apiStatus} />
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
            <PredictionCard />
            <Leaderboard />
            <FanChat />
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
