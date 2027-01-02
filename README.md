# Pitch Penguin 🐧

**A browser party game where friends pitch ridiculous startups under silly constraints, and a rotating "Penguin" judge decides who gets funded.**

**▶ Play now: https://pitch-penguin.vercel.app/** · no accounts, no installs, 3–14 players on their own phones or laptops.

![Pitch Penguin home page](docs/home.png)

![A lobby with four players, mascots and game settings](docs/lobby.png)

## How a round plays

1. One player is the **Penguin** (the judge); the role rotates every round.
2. The Penguin draws a 💡 **PROBLEM** ("Your coffee gets cold in 30 seconds. Save the vibes.").
3. Everyone else gets 🧩 **CONSTRAINTS** ("Must involve an octopus somehow.") and must use at least one. One player secretly gets a ⭐️ **TWIST**.
4. Pitch against the clock. Robot voices can read pitches aloud.
5. The Penguin funds the best pitch: $100, plus $25 per extra constraint used, or $200 if the twist player wins.
6. Stuck? Spend $50 of your in-game cash and an AI helper writes your pitch, but anyone can **challenge** a pitch as AI-written. Guess right and the pitcher is disqualified; guess wrong and *you* are.
7. Top players meet in a Final Round pitch-off.

No group handy? **Play solo vs. 2 bots** from the home page, or add bots in the lobby. Bots pitch, judge, and challenge, and the host can set them to Easy, Normal, or Sharp.

### A round in screenshots

| The Penguin picks a 💡 PROBLEM | Everyone else pitches against the clock |
| --- | --- |
| ![Deal screen: the Penguin chooses one of three problem cards](docs/deal.png) | ![Pitch screen with the problem, timer and player status](docs/pitch.png) |
| **The Penguin steps through every pitch** | **Funding goes out, the leaderboard updates** |
| ![Reveal screen: judging one pitch with its used constraints](docs/reveal.png) | ![Round results with the winner and leaderboard](docs/results.png) |

<img src="docs/pitch-phone.png" alt="The pitch screen at phone width" width="260" align="right">

Each player uses their own phone, so every screen works at 390px wide (right).
`scripts/screenshots.cjs` plays a 4-player round against `npm run dev` and
regenerates these images.

<br clear="right">

The decks ship with 92 problems, 260 constraints and 151 twists (`api/src/cards.json`).

## What's technically interesting

- **Server-authoritative realtime state.** Players act through small REST endpoints; after every change the server broadcasts a full `room:state` snapshot over Socket.IO to the room. Clients render the latest snapshot instead of replaying events, so there's no client-side state to drift out of sync.
- **Rejoin mid-game.** If you drop out after the game starts, rejoining with the same name restores your score and pitch status instead of locking you out.
- **One TTS call per pitch, not per listener.** Generated audio is cached in memory and on disk (24 h TTL), keyed by text + voice + model + language, so a room of 10 hearing the same pitch costs one generation.
- **A social-deduction layer on top of an AI feature.** Each pitch carries a flag for whether the AI helper wrote it, and the server resolves challenges against that flag. That turns "use AI" into a risk/reward bet instead of a shortcut.
- **No database.** Rooms live in memory and empty rooms are swept after 10 minutes, which keeps the deploy to one Render service + one static Vercel site.

## Quickstart

```bash
git clone https://github.com/bodlasahith/pitch-penguin.git
cd pitch-penguin
npm install
npm run dev          # web on http://localhost:5173, API on http://localhost:3001
```

To try a full round alone, click **Play solo vs. 2 bots** (the lobby needs 3 players to start, and bots count). To test real multiplayer locally, open the game in separate browser profiles (names are stored in `localStorage`, so tabs in one profile share an identity). The game itself needs no API keys. Only AI pitch generation and robot voices call external APIs; for those, add `GROQ_API_KEY` and `DEAPI_KEY` to a root `.env` (see [Environment Variables](#environment-variables)).

---

## Contents

- [Core Features](#core-features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Local Development](#local-development)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [API Surface](#api-surface)
- [Deployment](#deployment)
- [Operational Notes](#operational-notes)

## Core Features

- Realtime room sync using Socket.IO
- Room lifecycle with host transfer and player leave/join handling
- Phase-based gameplay:
  - lobby
  - deal
  - pitch
  - reveal
  - vote
  - results
  - final-round
- Constraint and twist card mechanics
- AI pitch generation option (Groq)
- Server-side TTS audio generation (deAPI)
- Challenge/disqualification mechanics for AI-generated pitches
- Final-round ranking and tiebreak handling

## Tech Stack

- Frontend:
  - React 19
  - React Router 6
  - Vite 7
  - TypeScript
  - Socket.IO client
- Backend:
  - Fastify 4
  - Socket.IO server
  - TypeScript
  - dotenv
- Monorepo tooling:
  - npm workspaces
  - concurrently

## Project Structure

```text
.
├── api/
│   ├── src/
│   │   ├── index.ts         # Fastify server + Socket.IO + game engine
│   │   └── cards.json       # Rules and card decks
│   ├── package.json
│   └── tsconfig.json
├── web/
│   ├── src/
│   │   ├── pages/           # Home, Lobby, Deal, Pitch, Reveal, Results, FinalRound
│   │   ├── components/      # Layout/UI components
│   │   └── utils/
│   │       ├── api.ts       # API base URL + fetch helper
│   │       └── socket.ts    # Socket.IO client setup
│   ├── package.json
│   └── vite.config.ts
├── package.json             # workspace scripts
└── README.md
```

## Local Development

### Prerequisites

- Node.js 20+ recommended
- npm 10+ recommended

### Install

```bash
npm install
```

### Run both frontend and backend

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend health: `http://localhost:3001/api/health`

Vite proxies `/api` and `/socket.io` to the backend during local dev.

### Build

```bash
npm run build
```

## Environment Variables

Create local `.env` in repo root for backend development.

### Backend (`api`)

- `PORT` (optional): API port. Defaults to `3001`.
- `CORS_ORIGIN` (optional): Comma-separated allowed origins for browser requests.
  - Example: `https://pitch-penguin.vercel.app,https://preview.vercel.app`
- `DEAPI_KEY` (required for TTS endpoint)
- `GROQ_API_KEY` (required for AI pitch generation)
- Optional deAPI overrides:
  - `DEAPI_BASE_URL`
  - `DEAPI_TTS_MODEL`
  - `DEAPI_TTS_FORMAT`
  - `DEAPI_TTS_LANG`
  - `DEAPI_TTS_SAMPLE_RATE`

### Frontend (`web`)

- `VITE_API_BASE_URL` (optional in local dev, required in split deployment)
  - Example: `https://pitch-penguin.onrender.com`
  - If protocol is omitted, frontend helper will normalize to `https://...`

## Available Scripts

From repo root:

- `npm run dev`: run frontend and backend concurrently
- `npm run dev:web`: run only frontend
- `npm run dev:api`: run only backend
- `npm run build`: build both apps
- `npm run build:web`: build frontend
- `npm run build:api`: build backend
- `npm run start:api`: run compiled backend

Within `web`:

- `npm run lint`
- `npm run preview`

Smoke test (plays one full 3-player round in three browser contexts: lobby → deal → pitch → reveal → results → round 2; no API keys needed):

```bash
npm run dev                                          # in one terminal
npm i --no-save playwright && npx playwright install chromium   # once
node scripts/smoke-round.cjs                         # in another terminal; WIDTH=390 for phone width
node scripts/smoke-reload.cjs                        # reloads mid-pitch: draft, sketch and submitted pitch survive (WIDTH=1280 for desktop)
node scripts/smoke-resume.cjs                        # home page mid-game: "still in room" banner, back to game, leave (WIDTH=1280 for desktop)
node scripts/screenshots.cjs                         # regenerates the README screenshots in docs/
```

## API Surface

Primary game endpoints:

- `GET /api/health`
- `GET /api/rules`
- `POST /api/rooms`
- `POST /api/rooms/join`
- `POST /api/rooms/leave`
- `GET /api/room/:code`
- `GET /api/room/:code/game`
- `POST /api/room/:code/advance`
- `POST /api/room/:code/select-ask`
- `POST /api/room/:code/pitch`
- `GET /api/room/:code/pitches`
- `POST /api/room/:code/judge`
- `POST /api/room/:code/challenge`
- `POST /api/room/:code/advance-round`
- `POST /api/room/:code/tiebreaker-ranking`
- `POST /api/tts`
- `POST /api/room/:code/generate-pitch`

Socket events:

- Client emit:
  - `room:join`
  - `room:leave`
- Server emit:
  - `room:state`
  - `room:error`

## Deployment

Recommended production split:
- Backend/API on Render
- Frontend on Vercel

### Deploy Backend To Render

Create a Render Web Service:

- Root directory: `api`
- Build command: `npm install && npm run build`
- Start command: `npm run start`

Set Render environment variables:

- `DEAPI_KEY`
- `GROQ_API_KEY`
- `CORS_ORIGIN=https://your-frontend.vercel.app`

Render provides `PORT` automatically.

### Deploy Frontend To Vercel

Create/import Vercel project:

- Root directory: `web`
- Build command: `npm run build`
- Output directory: `dist`

Set Vercel environment variable:

- `VITE_API_BASE_URL=https://your-render-service.onrender.com`

Redeploy after env changes.

## Operational Notes

- Data persistence: none (ephemeral runtime state)
- Cleanup: empty/inactive rooms are automatically removed after TTL
- Capacity: room capacity is currently fixed at `14`
- Security:
  - Never commit real API keys
  - Keep secrets in Render/Vercel environment settings
