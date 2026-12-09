import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '../utils/api'
import { useNavigate, useParams } from 'react-router-dom'
import { getMascotColor, getMascotImage, getMascotName } from '../utils/mascots'
import { AnimatedMascot } from '../components/AnimatedMascot'
import { MascotTableScene } from '../components/MascotTableScene'
import type { MascotEvent } from '../hooks/useAnimationTrigger'
import {
  isSoundEffectsEnabled,
  playActionSound,
  playPhaseSound,
  setSoundEffectsEnabled,
} from '../utils/soundEffects'

import rocketSVG from '../assets/rocket.svg'
import chartSVG from '../assets/chart.svg'
import gremlinSVG from '../assets/gremlin.svg'
import walrusSVG from '../assets/walrus.svg'
import goblinSVG from '../assets/goblin.svg'
import robotSVG from '../assets/robot.svg'
import unicornSVG from '../assets/unicorn.svg'
import sharkSVG from '../assets/shark.svg'
import octopusSVG from '../assets/octopus.svg'
import llamaSVG from '../assets/llama.svg'
import hamsterSVG from '../assets/hamster.svg'
import blobSVG from '../assets/blob.svg'
import raccoonSVG from '../assets/raccoon.svg'
import scientistSVG from '../assets/scientist.svg'

type RoomResponse = {
  ok: boolean
  code?: string
  status?: string
  players?: {
    name: string
    isHost: boolean
    mascot?: string
    isBot?: boolean
  }[]
  capacity?: number
  message?: string
  penguin?: string
}

type BotDifficulty = 'easy' | 'normal' | 'sharp'

const BOT_DIFFICULTY_OPTIONS: { id: BotDifficulty; label: string; hint: string }[] = [
  { id: 'easy', label: 'Easy', hint: 'Bots use fewer cards, judge almost at random, and rarely challenge.' },
  { id: 'normal', label: 'Normal', hint: 'Bots mix it up and sometimes challenge pitches.' },
  { id: 'sharp', label: 'Sharp', hint: 'Bots stack cards, judge on merit, and challenge AI pitches often.' },
]

type GameResponse = {
  ok: boolean
  room?: {
    robotVoiceEnabled: boolean
    botDifficulty?: BotDifficulty
    penguinAskTimerSeconds: number
    pitchTimerSeconds: number
    phase?: string
  }
}

export default function Lobby() {
  const DEFAULT_DEAL_TIMER_SECONDS = 30
  const DEFAULT_PITCH_TIMER_SECONDS = 180
  const navigate = useNavigate()
  const { code } = useParams()
  const [players, setPlayers] = useState<RoomResponse['players']>([])
  const [roomStatus, setRoomStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  )
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>(
    'idle'
  )
  const [capacity, setCapacity] = useState(14)
  const [leaveStatus, setLeaveStatus] = useState<'idle' | 'leaving' | 'error'>(
    'idle'
  )
  const [robotVoiceEnabled, setRobotVoiceEnabled] = useState(true)
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('normal')
  const [dealTimerSeconds, setDealTimerSeconds] = useState(DEFAULT_DEAL_TIMER_SECONDS)
  const [pitchTimerSeconds, setPitchTimerSeconds] = useState(DEFAULT_PITCH_TIMER_SECONDS)
  const [phase, setPhase] = useState('lobby')
  const [hostName, setHostName] = useState('')
  const [hostChanged, setHostChanged] = useState(false)
  const [activityLog, setActivityLog] = useState<string[]>([])
  const [selectedMascot, setSelectedMascot] = useState('')
  const [hoveredMascot, setHoveredMascot] = useState<string | null>(null)
  const [sfxEnabled, setSfxEnabled] = useState(isSoundEffectsEnabled())
  const previousPlayers = useRef<string[]>([])
  const mascotAnimationRefs = useRef<Record<string, (event: MascotEvent) => void>>({})
  
  const mascotOptions = [
    { name: 'Rocket CEO', id: 'rocket', svg: rocketSVG },
    { name: 'Chart Wizard', id: 'chart', svg: chartSVG },
    { name: 'Idea Gremlin', id: 'gremlin', svg: gremlinSVG },
    { name: 'Corporate Walrus', id: 'walrus', svg: walrusSVG },
    { name: 'Growth Goblin', id: 'goblin', svg: goblinSVG },
    { name: 'AI Founder Bot', id: 'robot', svg: robotSVG },
    { name: 'Unicorn Founder', id: 'unicorn', svg: unicornSVG },
    { name: 'VC Shark', id: 'shark', svg: sharkSVG },
    { name: 'Multitasking Octo-Founder', id: 'octopus', svg: octopusSVG },
    { name: 'Hyper Influencer Llama', id: 'llama', svg: llamaSVG },
    { name: 'Hustler Hamster', id: 'hamster', svg: hamsterSVG },
    { name: 'Brainstorm Blob', id: 'blob', svg: blobSVG },
    { name: 'Crypto Raccoon', id: 'raccoon', svg: raccoonSVG },
    { name: 'Mad Scientist (PhD)', id: 'scientist', svg: scientistSVG }
  ]

  const formatPitchTimerLabel = (seconds: number) => {
    const minutes = Math.floor(seconds / 60)
    const remainder = seconds % 60
    if (!remainder) {
      return `${minutes}m`
    }
    return `${minutes}m ${remainder}s`
  }

  useEffect(() => {
    playPhaseSound('lobby')
  }, [])

  useEffect(() => {
    let refreshId: number | undefined

    const load = async () => {
      if (!code) {
        setRoomStatus('error')
        return
      }
      const response = await apiFetch(`/api/room/${code}`)
      const data = (await response.json()) as RoomResponse
      if (!data.ok || !data.players) {
        setRoomStatus('error')
        return
      }
      const storedName = localStorage.getItem(`pp:player:${code}`) ?? ''
      if (storedName) {
        const exists = data.players.some(
          (player) => player.name.toLowerCase() === storedName.toLowerCase()
        )
        if (!exists) {
          await apiFetch('/api/rooms/join', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, playerName: storedName })
          })
        }
      }

      const gameResponse = await apiFetch(`/api/room/${code}/game`)
      const gameData = (await gameResponse.json()) as GameResponse
      if (gameData.ok && gameData.room) {
        setRobotVoiceEnabled(gameData.room.robotVoiceEnabled)
        setBotDifficulty(gameData.room.botDifficulty ?? 'normal')
        setDealTimerSeconds(gameData.room.penguinAskTimerSeconds)
        setPitchTimerSeconds(gameData.room.pitchTimerSeconds)
        const nextPhase = gameData.room.phase ?? 'lobby'
        setPhase(nextPhase)
        if (nextPhase !== 'lobby') {
          const nextPath =
            nextPhase === 'deal'
              ? '/deal'
              : nextPhase === 'pitch'
                ? '/pitch'
                : nextPhase === 'reveal'
                  ? '/reveal'
                  : nextPhase === 'results'
                    ? '/results'
                    : '/deal'
          navigate(nextPath)
          return
        }
      }

      const nextPlayers = data.players.map((player) => player.name)
      const previous = previousPlayers.current
      const joined = nextPlayers.filter(
        (name) => !previous.some((prev) => prev.toLowerCase() === name.toLowerCase())
      )
      const left = previous.filter(
        (name) => !nextPlayers.some((next) => next.toLowerCase() === name.toLowerCase())
      )
      if (joined.length > 0) {
        const [first] = joined
        const message =
          joined.length === 1
            ? `${first} joined the room.`
            : `${first} and ${joined.length - 1} others joined the room.`
        setActivityLog((previousLog) => [message, ...previousLog].slice(0, 5))
      } else if (left.length > 0) {
        const [first] = left
        const message =
          left.length === 1
            ? `${first} left the room.`
            : `${first} and ${left.length - 1} others left the room.`
        setActivityLog((previousLog) => [message, ...previousLog].slice(0, 5))
      }
      previousPlayers.current = nextPlayers

      const host = data.players.find((player) => player.isHost)?.name ?? ''
      if (host && hostName && host !== hostName) {
        setHostChanged(true)
        window.setTimeout(() => setHostChanged(false), 2500)
      }
      if (host) {
        setHostName(host)
      }

      setPlayers(data.players)
      const current = data.players.find(
        (player) => player.name.toLowerCase() === (storedName || '').toLowerCase()
      )
      if (current?.mascot) {
        setSelectedMascot(current.mascot)
      }
      setCapacity(data.capacity ?? 14)
      setRoomStatus('ready')
    }

    void load()
    refreshId = window.setInterval(load, 2000)

    return () => {
      if (refreshId) {
        window.clearInterval(refreshId)
      }
    }
  }, [code, hostName, navigate])

  const handleLeave = async () => {
    if (!code) {
      setLeaveStatus('error')
      return
    }
    const playerName = localStorage.getItem(`pp:player:${code}`)
    if (!playerName) {
      setLeaveStatus('error')
      return
    }
    try {
      setLeaveStatus('leaving')
      const response = await apiFetch('/api/rooms/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, playerName })
      })
      const data = (await response.json()) as RoomResponse
      if (!data.ok) {
        setLeaveStatus('error')
        return
      }
      localStorage.removeItem(`pp:player:${code}`)
      setLeaveStatus('idle')
      navigate('/')
    } catch (err) {
      setLeaveStatus('error')
    }
  }

  const handleCopy = async () => {
    if (!code) {
      setCopyStatus('error')
      return
    }
    try {
      await navigator.clipboard.writeText(code)
      setCopyStatus('copied')
      window.setTimeout(() => setCopyStatus('idle'), 1500)
    } catch (err) {
      setCopyStatus('error')
    }
  }

  const handleVoiceToggle = async () => {
    if (!code) {
      return
    }
    const nextValue = !robotVoiceEnabled
    setRobotVoiceEnabled(nextValue)
    await apiFetch(`/api/room/${code}/toggle-voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: nextValue })
    })
  }

  const handleSfxToggle = () => {
    const nextValue = !sfxEnabled
    setSfxEnabled(nextValue)
    setSoundEffectsEnabled(nextValue)
    if (nextValue) {
      playPhaseSound('lobby')
    }
  }

  const handleDealTimerChange = async (nextValue: number) => {
    if (!code || !isHost) {
      return
    }
    setDealTimerSeconds(nextValue)
    const playerName = localStorage.getItem(`pp:player:${code}`) ?? ''
    await apiFetch(`/api/room/${code}/timers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerName,
        dealTimerSeconds: nextValue,
        pitchTimerSeconds
      })
    })
  }

  const handlePitchTimerChange = async (nextValue: number) => {
    if (!code || !isHost) {
      return
    }
    setPitchTimerSeconds(nextValue)
    const playerName = localStorage.getItem(`pp:player:${code}`) ?? ''
    await apiFetch(`/api/room/${code}/timers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerName,
        dealTimerSeconds,
        pitchTimerSeconds: nextValue
      })
    })
  }

  const handleRestoreDefaults = async () => {
    if (!code || !isHost) {
      return
    }

    const playerName = localStorage.getItem(`pp:player:${code}`) ?? ''
    setDealTimerSeconds(DEFAULT_DEAL_TIMER_SECONDS)
    setPitchTimerSeconds(DEFAULT_PITCH_TIMER_SECONDS)
    setRobotVoiceEnabled(true)
    setSfxEnabled(true)
    setSoundEffectsEnabled(true)

    await Promise.all([
      apiFetch(`/api/room/${code}/timers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName,
          dealTimerSeconds: DEFAULT_DEAL_TIMER_SECONDS,
          pitchTimerSeconds: DEFAULT_PITCH_TIMER_SECONDS
        })
      }),
      apiFetch(`/api/room/${code}/toggle-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true })
      }),
      handleBotDifficulty('normal')
    ])
  }

  const handleMascotSelect = async (mascot: string) => {
    if (!code) {
      return
    }
    const playerName = localStorage.getItem(`pp:player:${code}`) ?? ''
    if (!playerName) {
      return
    }
    const response = await apiFetch(`/api/room/${code}/mascot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName, mascot })
    })
    const data = (await response.json()) as { ok: boolean; mascot?: string }
    if (data.ok) {
      setSelectedMascot(data.mascot ?? mascot)
    }
  }

  const handleAdvance = async () => {
    if (!code) {
      return
    }
    const playerName = localStorage.getItem(`pp:player:${code}`) ?? ''
    const response = await apiFetch(`/api/room/${code}/advance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName })
    })
    const data = (await response.json()) as { ok: boolean; phase?: string }
    if (data.ok && data.phase === 'deal') {
      playActionSound('start_round')
      navigate(`/deal`)
    }
  }

  const handleBotDifficulty = async (difficulty: BotDifficulty) => {
    if (!code) {
      return
    }
    setBotDifficulty(difficulty)
    await apiFetch(`/api/room/${code}/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName: currentPlayer, action: 'difficulty', difficulty })
    })
  }

  const handleBots = async (action: 'add' | 'remove', botName?: string) => {
    if (!code) {
      return
    }
    await apiFetch(`/api/room/${code}/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName: currentPlayer, action, botName })
    })
  }

  const currentPlayer = localStorage.getItem(`pp:player:${code}`) ?? ''
  const isHost = players?.some(
    (player) =>
      player.isHost &&
      currentPlayer &&
      player.name.toLowerCase() === currentPlayer.toLowerCase()
  )
  const takenMascots = new Set(
    (players ?? [])
      .map((player) => player.mascot)
      .filter((mascot): mascot is string => Boolean(mascot))
  )

  useEffect(() => {
    mascotOptions.forEach((mascot) => {
      const trigger = mascotAnimationRefs.current[`select-${mascot.id}`]
      if (!trigger) return
      const isTaken = takenMascots.has(mascot.id) && selectedMascot !== mascot.id
      if (hoveredMascot === mascot.id || selectedMascot === mascot.id) {
        trigger('select')
        return
      }
      if (isTaken) {
        trigger('deselect')
        return
      }
      trigger('idle')
    })
  }, [hoveredMascot, selectedMascot, players])

  return (
    <>
      <section
        className="page-header"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          alignItems: 'start',
          width: '100%',
          gap: '16px',
        }}
      >
        <div>
          <div className="eyebrow">Room</div>
          <h1>Lobby</h1>
          <p>
            {players?.length ?? 0} of {capacity} players joined. Sync devices,
            then start the chaos.
          </p>
          {hostChanged && <span className="badge">Host changed</span>}
          <div
            style={{
              marginTop: '12px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '12px',
              alignItems: 'stretch',
            }}
          >
            <div className="panel" style={{ margin: 0 }}>
              <h3>Activity</h3>
              {activityLog.length > 0 ? (
                <ul className="list">
                  {activityLog.map((entry, index) => (
                    <li key={`${entry}-${index}`}>{entry}</li>
                  ))}
                </ul>
              ) : (
                <p style={{ marginTop: '8px', color: '#6b6056' }}>No recent activity yet.</p>
              )}
            </div>
          </div>
        </div>
        <div style={{ alignSelf: 'stretch', display: 'flex', alignItems: 'center' }}>
          <MascotTableScene />
        </div>
        <div className="panel">
          <h3>Room code</h3>
          <div className="timer">{code ?? 'TBD'}</div>
          <div className="footer-actions cta-stack" style={{ marginTop: '12px' }}>
            <button className="button primary" onClick={handleCopy}>
              {copyStatus === 'copied' ? 'Copied' : 'Copy code'}
            </button>
            <button
              className="button secondary"
              onClick={handleLeave}
              disabled={leaveStatus === 'leaving'}
            >
              Leave room
            </button>
            {copyStatus === 'error' && (
              <span style={{ color: '#8c2d2a' }}>Copy failed</span>
            )}
            {leaveStatus === 'error' && (
              <span style={{ color: '#8c2d2a' }}>Leave failed</span>
            )}
          </div>
        </div>
      </section>

      <section className="grid">
        <div className="panel">
          <h3>Players</h3>
          {roomStatus === 'error' ? (
            <p>Room not found. Double-check the code.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}onMouseEnter={(e) => {
            e.currentTarget.style.transition = 'all 0.1s ease-in'
            e.currentTarget.style.transform = 'scale(1.05)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transition = 'all 0.1s ease-in'
            e.currentTarget.style.transform = 'scale(1)'
        }}>
              {players?.map((player) => {
                const mascotImg = getMascotImage(player.mascot)
                const mascotTitle = getMascotName(player.mascot) ?? 'Mascot'
                return (
                  <div
                    key={player.name}
                    style={{
                      borderRadius: '14px',
                      border: '1px solid rgba(70, 60, 50, 0.12)',
                      padding: '12px',
                      background: getMascotColor(player.mascot),
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      boxShadow: '0 6px 14px rgba(40, 30, 20, 0.08)'
                    }}
                  >
                    <div
                      style={{
                        width: '52px',
                        height: '52px',
                        borderRadius: '16px',
                        background: 'rgba(59, 42, 21, 0.08)',
                        border: '1px solid rgba(59, 42, 21, 0.12)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      {mascotImg && (
                        <AnimatedMascot
                          src={mascotImg}
                          alt={player.mascot || 'mascot'}
                          character={player.mascot}
                          width="36px"
                          height="36px"
                          setAnimationTrigger={(trigger) => {
                            mascotAnimationRefs.current[player.name] = trigger
                          }}
                        />
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontWeight: 700 }}>{player.name}</span>
                        {player.isHost ? <span className="badge">Host</span> : null}
                        {player.isBot ? <span className="badge">Bot</span> : null}
                        {player.isBot && isHost && phase === 'lobby' ? (
                          <button
                            className="button secondary"
                            style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                            onClick={() => handleBots('remove', player.name)}
                            aria-label={`Remove ${player.name}`}
                          >
                            ✕
                          </button>
                        ) : null}
                      </div>
                      <span style={{ fontSize: '0.85rem', color: '#6b6056' }}>{mascotTitle}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className="panel">
          <h3>Choose your mascot</h3>
          <p style={{ marginTop: '6px', fontSize: '0.9rem', color: '#666' }}>
            Pick a business-themed mascot to rep your pitch style.
          </p>
          <div style={{ 
            marginTop: '12px', 
            display: 'grid', 
            gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))', 
            gap: '10px' 
          }}>
            {mascotOptions.map((mascot) => {
              const isTaken = takenMascots.has(mascot.id) && selectedMascot !== mascot.id
              const isHovered = hoveredMascot === mascot.id
              const isSelected = selectedMascot === mascot.id
              return (
              <button
                key={mascot.id}
                className="button secondary"
                onClick={() => {
                  handleMascotSelect(mascot.id)
                  // Trigger select animation when clicked
                  setTimeout(() => {
                    mascotAnimationRefs.current[`select-${mascot.id}`]?.('select')
                  }, 50)
                }}
                onMouseEnter={() => setHoveredMascot(mascot.id)}
                onMouseLeave={() => setHoveredMascot(null)}
                disabled={isTaken}
                title={isTaken ? `${mascot.name} (Taken)` : mascot.name}
                style={{
                  padding: '8px',
                  borderRadius: '8px',
                  border: isSelected ? '2px solid #3b2a15' : isHovered ? '2px solid #d4a574' : '1px solid rgba(70, 60, 50, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: isTaken ? 'not-allowed' : 'pointer',
                  backgroundColor: isSelected ? 'rgba(59, 42, 21, 0.15)' : isHovered ? 'rgba(212, 165, 116, 0.08)' : 'transparent',
                  opacity: isTaken ? 0.45 : 1,
                  transition: 'all 0.2s',
                  filter: isTaken ? 'grayscale(1)' : 'none'
                }}
              >
                <AnimatedMascot
                  src={mascot.svg}
                  alt={mascot.name}
                  character={mascot.id}
                  width="40px"
                  height="40px"
                  setAnimationTrigger={(trigger) => {
                    mascotAnimationRefs.current[`select-${mascot.id}`] = trigger
                  }}
                />
              </button>
              )
            })}
          </div>
          {selectedMascot && (
            <p style={{ marginTop: '10px', color: '#2d7c2d' }}>
              Selected: {mascotOptions.find(m => m.id === selectedMascot)?.name}
            </p>
          )}
        </div>
        <div className="panel">
          <h3>Game settings</h3>
          <ul className="list">
            <li>
              <span>Deal timer: {dealTimerSeconds}s</span>
              {isHost && (
                <input
                  type="range"
                  min={15}
                  max={45}
                  step={5}
                  value={dealTimerSeconds}
                  onChange={(event) => handleDealTimerChange(Number(event.target.value))}
                  style={{ width: '100%' }}
                />
              )}
            </li>
            <li>
              <span>
                Pitch timer: {pitchTimerSeconds}s
                {isHost && (
                  <span style={{ marginLeft: '8px', fontSize: '0.9rem', color: '#6b6056' }}>
                    ({formatPitchTimerLabel(pitchTimerSeconds)})
                  </span>
                )}
              </span>
              {isHost && (
                <input
                  type="range"
                  min={60}
                  max={300}
                  step={30}
                  value={pitchTimerSeconds}
                  onChange={(event) => handlePitchTimerChange(Number(event.target.value))}
                  style={{ width: '100%' }}
                />
              )}
            </li>
            <li>
              <span>Robot voices: {robotVoiceEnabled ? 'Enabled' : 'Disabled'}</span>
              <button
                className="button secondary"
                onClick={handleVoiceToggle}
              >
                {robotVoiceEnabled ? 'Disable' : 'Enable'}
              </button>
            </li>
            {players?.some((player) => player.isBot) && (
              <li style={{ flexWrap: 'wrap', gap: '8px' }}>
                <span>
                  Bot difficulty:{' '}
                  {BOT_DIFFICULTY_OPTIONS.find((option) => option.id === botDifficulty)?.label}
                </span>
                {isHost && (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {BOT_DIFFICULTY_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        className={`button${option.id === botDifficulty ? '' : ' secondary'}`}
                        onClick={() => handleBotDifficulty(option.id)}
                        disabled={phase !== 'lobby'}
                        title={option.hint}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}
                <small style={{ width: '100%', color: '#6b6056' }}>
                  {BOT_DIFFICULTY_OPTIONS.find((option) => option.id === botDifficulty)?.hint}
                </small>
              </li>
            )}
            <li>
              <span>SFX: {sfxEnabled ? 'Enabled' : 'Disabled'}</span>
              <button
                className="button secondary"
                onClick={handleSfxToggle}
              >
                {sfxEnabled ? 'Disable' : 'Enable'}
              </button>
            </li>
          </ul>
          {isHost && (
            <div style={{ marginTop: '14px' }}>
              <button className="button secondary" onClick={handleRestoreDefaults}>
                Restore defaults
              </button>
            </div>
          )}
        </div>
        <div className="panel">
          <h3>Start the Game</h3>
          <p>
            Players: {players?.length ?? 0} / {capacity}
          </p>
          <div style={{ marginTop: '12px' }}>
            {players && players.length < 3 && (
              <p style={{ color: '#d4a574' }}>
                ⏳ Waiting for at least 3 players to start.
                {isHost ? ' Playing alone? Add bots to fill the table.' : ''}
              </p>
            )}
            {players && players.length >= 3 && (
              <p style={{ color: '#2d7c2d' }}>
                ✓ Ready to begin. {isHost ? 'Press below to start!' : 'Waiting for host...'}
              </p>
            )}
          </div>
          {isHost ? (
            <div className="footer-actions cta-stack" style={{ marginTop: '16px' }}>
              <button
                className="button primary-cta"
                onClick={handleAdvance}
                disabled={(players?.length ?? 0) < 3}
              >
                {phase === 'lobby' ? '🎮 Start Game' : '→ Next Phase'}
              </button>
              {phase === 'lobby' && (
                <button
                  className="button secondary"
                  onClick={() => handleBots('add')}
                  disabled={(players?.length ?? 0) >= capacity}
                >
                  🤖 Add a bot
                </button>
              )}
            </div>
          ) : (
            <p style={{ marginTop: '16px', color: '#6b6056' }}>
              Waiting for host to start the game.
            </p>
          )}
        </div>
      </section>
    </>
  )
}
