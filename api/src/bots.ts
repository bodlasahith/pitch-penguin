import type { FastifyInstance } from "fastify";
import { GROQ_MODEL } from "./groq.js";

// Solo mode: server-side bot players.
//
// Bots never touch game state directly. Each bot action goes through the same
// HTTP endpoints a browser uses (via `server.inject`), so they're held to the
// same rules and validation as human players. A tick loop looks at every room
// that has bots and schedules at most one of each action per round/phase.

type BotPlayer = {
  name: string;
  isHost: boolean;
  mascot?: string;
  joinedAt: string;
  isBot?: boolean;
};

type BotRoom = {
  code: string;
  status: string;
  players: BotPlayer[];
  lastActiveAt: number;
};

type BotPitch = {
  id: string;
  player: string;
  title: string;
  summary: string;
  usedMustHaves: string[];
  isValid?: boolean;
  isDisqualified?: boolean;
  aiGenerated?: boolean;
};

type BotGameState = {
  phase: string;
  penguin: string;
  penguinQueue: string[];
  round: number;
  timerStarted: boolean;
  askOptions: string[];
  selectedAsk: string | null;
  pitchEndsAt: number | null;
  pitchTimerSeconds: number;
  mustHavesByPlayer: Record<string, string[]>;
  surpriseByPlayer: Record<string, string | null>;
  pitchStatusByPlayer: Record<string, string>;
  playersReady: Set<string>;
  viewedPitchIds: Set<string>;
  disqualifiedPlayers: Set<string>;
  playerScores: Record<string, number>;
  finalRoundPlayers: string[];
  finalRoundRankings: Record<string, string[]>;
  lastRoundWinner: unknown;
  botDifficulty: BotDifficulty;
};

export type BotDifficulty = "easy" | "normal" | "sharp";
export const BOT_DIFFICULTIES: BotDifficulty[] = ["easy", "normal", "sharp"];

// What difficulty changes. Bots don't read pitch text, so challenges run on a
// tuned hunch: a chance to call out a pitch that really used the AI helper, and
// a smaller chance to wrongly accuse a hand-written one (which disqualifies the bot).
type BotProfile = {
  cardsUsed: { round: [number, number]; final: [number, number] }; // min/max must-have cards
  aiHelperChance: number; // pays $0.50 and risks a challenge; bot text is AI-written either way
  judgeNoise: number; // randomness added when a bot judges (higher = closer to random)
  challengeIfAi: number;
  challengeIfHuman: number;
};

const BOT_PROFILES: Record<BotDifficulty, BotProfile> = {
  easy: {
    cardsUsed: { round: [1, 1], final: [1, 2] },
    aiHelperChance: 0.4,
    judgeNoise: 6,
    challengeIfAi: 0.1,
    challengeIfHuman: 0.05,
  },
  normal: {
    cardsUsed: { round: [1, 2], final: [2, 3] },
    aiHelperChance: 0.3,
    judgeNoise: 2.5,
    challengeIfAi: 0.35,
    challengeIfHuman: 0.06,
  },
  sharp: {
    cardsUsed: { round: [2, 3], final: [3, 3] },
    aiHelperChance: 0.15,
    judgeNoise: 0.75,
    challengeIfAi: 0.6,
    challengeIfHuman: 0.04,
  },
};

const profileFor = (gameState: BotGameState) =>
  BOT_PROFILES[gameState.botDifficulty] ?? BOT_PROFILES.normal;

export type BotDeps = {
  server: FastifyInstance;
  rooms: Map<string, BotRoom>;
  roomGameStates: Map<string, BotGameState>;
  roomPitches: Map<string, BotPitch[]>;
  maxPlayers: number;
  voices: string[];
  // Method syntax keeps these bivariant, so index.ts can pass its richer types.
  getAvailableMascots(room: BotRoom): string[];
  isFinalRoundEligiblePitch(pitch?: BotPitch | null): boolean;
  emitRoomSnapshot(code: string): void;
};

const BOT_NAMES = [
  "Botley",
  "Robo Rita",
  "Chip",
  "Pixel Pete",
  "Gizmo",
  "Unit 404",
  "Sprocket",
  "Data Dana",
  "Widget",
  "Bleep",
  "Cog",
  "Turbo Tina",
  "Byte",
];

const TITLE_PREFIXES = [
  "Quantum",
  "Artisanal",
  "AI-Powered",
  "Decentralized",
  "Subscription",
  "Gamified",
  "Premium",
  "Hyperlocal",
  "Smart",
  "Eco-Friendly",
];
const TITLE_NOUNS = [
  "Vibes",
  "Socks",
  "Toasters",
  "Ducks",
  "Naps",
  "Snacks",
  "Penguins",
  "Spoons",
  "Pillows",
  "Gadgets",
];
const CLOSERS = [
  "We're raising a pre-seed round of exactly one fish. Fund the future.",
  "Our only competitor is doing nothing, and doing nothing is losing.",
  "Early users describe it as 'technically a product.' Invest now.",
  "This is the future, and the future has a waitlist.",
];

const pick = <T>(items: T[]): T | undefined => items[Math.floor(Math.random() * items.length)];
const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);
const shuffled = <T>(items: T[]) => {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

// Cards read like "Must include a mini smoothie blender. 🥤" or "Must be
// mounted on a wall."; turn them into clauses like "it has a mini smoothie
// blender" / "it's mounted on a wall" for the template pitch.
const stripCard = (card: string) =>
  card
    .replace(/[^\x20-\x7E]+/g, "")
    .trim()
    .replace(/\.$/, "");
const CARD_VERBS: Array<[RegExp, string]> = [
  [/^Must (?:include|have|come with|feature)\s+/i, "it has "],
  [/^Must be\s+/i, "it's "],
  [/^Must involve\s+/i, "it involves "],
  [/^Must use\s+/i, "it uses "],
];
const clauseFromCard = (card: string) => {
  const text = stripCard(card);
  for (const [pattern, lead] of CARD_VERBS) {
    if (pattern.test(text)) {
      return text.replace(pattern, lead);
    }
  }
  return `it handles "${text}"`;
};

const templatePitch = (ask: string, usedMustHaves: string[], twist: string | null) => {
  const title = `${pick(TITLE_PREFIXES)} ${pick(TITLE_NOUNS)}`;
  const clauses = usedMustHaves.map(clauseFromCard);
  const featureText =
    clauses.length > 1
      ? `${clauses.slice(0, -1).join(", ")}, and ${clauses[clauses.length - 1]}`
      : (clauses[0] ?? "it runs on pure confidence");
  const lines = [
    `${stripCard(ask)}. Not anymore.`,
    `Meet ${title}: ${featureText}.`,
  ];
  if (twist) {
    lines.push(`And about that twist (${stripCard(twist).toLowerCase()}): handled.`);
  }
  lines.push(pick(CLOSERS) ?? "");
  return { title, summary: lines.join(" ") };
};

const groqPitch = async (ask: string, usedMustHaves: string[], twist: string | null) => {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return null;
  }
  const prompt = `You are a contestant in a silly startup pitch party game.
Problem: "${ask}"
Your pitch must clearly use these constraints: ${usedMustHaves.join("; ")}
${twist ? `It must also satisfy this twist: "${twist}"` : ""}
Reply with JSON only: {"title": "<2-4 word product name>", "pitch": "<3-5 punchy sentences, read aloud, plain text, no markdown>"}`;
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.9,
        reasoning_effort: "low",
        max_tokens: 600,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as {
      title?: string;
      pitch?: string;
    };
    const title = parsed.title?.trim();
    const summary = parsed.pitch?.trim();
    return title && summary ? { title: title.slice(0, 60), summary } : null;
  } catch {
    return null;
  }
};

export const registerBots = (deps: BotDeps) => {
  const { server, rooms, roomGameStates, roomPitches } = deps;

  const post = async (url: string, payload: Record<string, unknown>) => {
    const response = await server.inject({ method: "POST", url, payload });
    try {
      return response.json() as { ok?: boolean; message?: string };
    } catch {
      return { ok: false };
    }
  };

  // room code -> action keys already scheduled, so each tick is idempotent.
  const scheduled = new Map<string, Set<string>>();
  const once = (code: string, key: string, delayMs: number, action: () => unknown) => {
    let keys = scheduled.get(code);
    if (!keys) {
      keys = new Set();
      scheduled.set(code, keys);
    }
    if (keys.has(key)) {
      return;
    }
    keys.add(key);
    setTimeout(() => {
      Promise.resolve()
        .then(action)
        .catch((err) => server.log.error(err, `[bots] ${code} ${key} failed`));
    }, delayMs);
  };

  const submitBotPitch = async (
    room: BotRoom,
    gameState: BotGameState,
    botName: string,
    phase: "pitch" | "final-round",
  ) => {
    const round = gameState.round;
    const profile = profileFor(gameState);
    const cards = gameState.mustHavesByPlayer[botName] ?? [];
    const [min, max] = phase === "final-round" ? profile.cardsUsed.final : profile.cardsUsed.round;
    const count = Math.min(cards.length, min + Math.floor(Math.random() * (max - min + 1)));
    const usedMustHaves = shuffled(cards).slice(0, count);
    const twist = gameState.surpriseByPlayer[botName] ?? null;
    const ask = gameState.selectedAsk ?? "Something is mildly inconvenient. Fix it.";
    const written =
      (await groqPitch(ask, usedMustHaves, twist)) ?? templatePitch(ask, usedMustHaves, twist);

    if (
      room.status !== phase ||
      gameState.round !== round ||
      gameState.pitchStatusByPlayer[botName] === "ready"
    ) {
      return;
    }

    // Bots "secretly use the AI helper" sometimes, paying the same $50 a human
    // would, so challenging a bot is a real gamble.
    let aiGenerated = false;
    if (
      phase === "pitch" &&
      (gameState.playerScores[botName] ?? 0) >= 0.5 &&
      Math.random() < profile.aiHelperChance
    ) {
      gameState.playerScores[botName] -= 0.5;
      aiGenerated = true;
    }

    await post(`/api/room/${room.code}/pitch`, {
      playerName: botName,
      title: written.title,
      summary: written.summary,
      voice: pick(deps.voices) ?? "Neon Announcer",
      usedMustHaves,
      status: "ready",
      aiGenerated,
    });
  };

  const pitchDelay = (gameState: BotGameState) => {
    const timerMs = gameState.pitchTimerSeconds * 1000;
    return Math.max(2000, Math.min(randomBetween(12_000, 30_000), timerMs - 8000));
  };

  // Give humans time to read (or hear) each pitch and challenge it.
  const viewDelay = (pitch: BotPitch) => Math.min(25_000, 5000 + pitch.summary.length * 60);

  const pitchScore = (pitch: BotPitch, gameState: BotGameState) =>
    1 + (pitch.usedMustHaves?.length ?? 0) + Math.random() * profileFor(gameState).judgeNoise;

  const driveRoom = (room: BotRoom, gameState: BotGameState, bots: BotPlayer[]) => {
    const code = room.code;
    const base = `/api/room/${code}`;
    const phase = room.status;
    const round = gameState.round;
    const isBot = (name: string) => bots.some((bot) => bot.name === name);
    const stillIn = (expectedPhase: string) =>
      room.status === expectedPhase && gameState.round === round;

    // Bots are always ready, so timers start as soon as the humans are.
    if (phase === "deal" || phase === "pitch" || phase === "final-round") {
      bots.forEach((bot) => {
        if (!gameState.playersReady.has(bot.name)) {
          once(code, `${round}:${phase}:ready:${bot.name}`, 600, () =>
            post(`${base}/player-ready`, { playerName: bot.name }),
          );
        }
      });
    }

    if (phase === "deal" && gameState.timerStarted && !gameState.selectedAsk && isBot(gameState.penguin)) {
      once(code, `${round}:ask`, randomBetween(2500, 5000), async () => {
        const ask = pick(gameState.askOptions);
        if (!stillIn("deal") || gameState.selectedAsk || !ask) {
          return;
        }
        await post(`${base}/select-ask`, { ask, playerName: gameState.penguin });
      });
    }

    if (phase === "pitch" && gameState.timerStarted) {
      bots.forEach((bot) => {
        if (bot.name === gameState.penguin || gameState.pitchStatusByPlayer[bot.name] === "ready") {
          return;
        }
        once(code, `${round}:pitch:${bot.name}`, pitchDelay(gameState), () =>
          submitBotPitch(room, gameState, bot.name, "pitch"),
        );
      });
    }

    if (phase === "reveal" && isBot(gameState.penguin)) {
      const pitches = roomPitches.get(code) ?? [];
      const next = pitches.find((pitch) => !gameState.viewedPitchIds.has(pitch.id));
      if (next) {
        once(code, `${round}:view:${next.id}`, viewDelay(next), async () => {
          if (!stillIn("reveal")) {
            return;
          }
          await post(`${base}/pitch-viewed`, { pitchId: next.id, viewer: gameState.penguin });
        });
      } else {
        once(code, `${round}:judge`, randomBetween(5000, 8000), async () => {
          if (!stillIn("reveal")) {
            return;
          }
          const contenders = (roomPitches.get(code) ?? []).filter(
            (pitch) =>
              pitch.isValid !== false &&
              !pitch.isDisqualified &&
              !gameState.disqualifiedPlayers.has(pitch.player),
          );
          const winner = contenders
            .map((pitch) => ({ pitch, score: pitchScore(pitch, gameState) }))
            .sort((a, b) => b.score - a.score)[0]?.pitch;
          if (winner) {
            await post(`${base}/judge`, {
              winnerPitchId: winner.id,
              playerName: gameState.penguin,
            });
            return;
          }
          // Nothing valid to fund: end the round with no winner.
          gameState.lastRoundWinner = null;
          room.status = "results";
          gameState.phase = "results";
          deps.emitRoomSnapshot(code);
        });
      }
    }

    // Challenges: once the Penguin has viewed a pitch, each eligible bot decides
    // once whether to call it AI-written. At most one challenge per bot per round.
    if (phase === "reveal") {
      const pitches = roomPitches.get(code) ?? [];
      const profile = profileFor(gameState);
      bots.forEach((bot) => {
        const ownPitch = pitches.find((pitch) => pitch.player === bot.name);
        if (
          bot.name === gameState.penguin ||
          !ownPitch ||
          ownPitch.isValid === false ||
          ownPitch.isDisqualified ||
          gameState.disqualifiedPlayers.has(bot.name)
        ) {
          return;
        }
        pitches.forEach((target) => {
          if (target.player === bot.name || !gameState.viewedPitchIds.has(target.id)) {
            return;
          }
          once(code, `${round}:challenge:${bot.name}:${target.id}`, randomBetween(2000, 5000), async () => {
            const alreadyChallenged = scheduled.get(code)?.has(`${round}:challenged:${bot.name}`);
            if (
              alreadyChallenged ||
              !stillIn("reveal") ||
              target.isValid === false ||
              target.isDisqualified ||
              gameState.disqualifiedPlayers.has(bot.name) ||
              gameState.disqualifiedPlayers.has(target.player)
            ) {
              return;
            }
            const chance = target.aiGenerated ? profile.challengeIfAi : profile.challengeIfHuman;
            if (Math.random() >= chance) {
              return;
            }
            scheduled.get(code)?.add(`${round}:challenged:${bot.name}`);
            await post(`${base}/challenge`, { accuser: bot.name, pitchId: target.id, usedAI: true });
          });
        });
      });
    }

    if (phase === "final-round") {
      const finalists = gameState.finalRoundPlayers;
      if (gameState.timerStarted && gameState.pitchEndsAt) {
        bots.forEach((bot) => {
          if (!finalists.includes(bot.name) || gameState.pitchStatusByPlayer[bot.name] === "ready") {
            return;
          }
          once(code, `final:pitch:${bot.name}`, pitchDelay(gameState), () =>
            submitBotPitch(room, gameState, bot.name, "final-round"),
          );
        });
      }

      const pitchesLocked =
        finalists.length > 0 &&
        !gameState.pitchEndsAt &&
        finalists.every((name) => gameState.pitchStatusByPlayer[name] === "ready");
      if (pitchesLocked) {
        const eligible = (roomPitches.get(code) ?? []).filter(
          (pitch) => finalists.includes(pitch.player) && deps.isFinalRoundEligiblePitch(pitch),
        );
        if (eligible.length >= 2) {
          bots.forEach((bot) => {
            if (finalists.includes(bot.name) || gameState.finalRoundRankings[bot.name]) {
              return;
            }
            once(code, `final:rank:${bot.name}`, randomBetween(8000, 15_000), async () => {
              if (room.status !== "final-round") {
                return;
              }
              const rankedPitchIds = eligible
                .map((pitch) => ({ id: pitch.id, score: pitchScore(pitch, gameState) }))
                .sort((a, b) => b.score - a.score)
                .map((entry) => entry.id);
              await post(`${base}/tiebreaker-ranking`, { playerName: bot.name, rankedPitchIds });
            });
          });
        }
      }
    }
  };

  setInterval(() => {
    for (const code of scheduled.keys()) {
      if (!rooms.has(code)) {
        scheduled.delete(code);
      }
    }
    for (const room of rooms.values()) {
      const bots = room.players.filter((player) => player.isBot);
      const gameState = roomGameStates.get(room.code);
      if (bots.length === 0 || !gameState) {
        continue;
      }
      driveRoom(room, gameState, bots);
    }
  }, 1500);

  server.post("/api/room/:code/bots", async (request) => {
    const { code } = request.params as { code: string };
    const body = request.body as {
      playerName?: string;
      action?: "add" | "remove" | "difficulty";
      botName?: string;
      difficulty?: string;
    };
    const room = rooms.get(code.toUpperCase());
    if (!room) {
      return { ok: false, message: "Room not found" };
    }
    const host = room.players.find((player) => player.isHost);
    const playerName = body.playerName?.trim().toLowerCase() ?? "";
    if (!host || host.name.toLowerCase() !== playerName) {
      return { ok: false, message: "Only the host can change bots" };
    }
    if (room.status !== "lobby") {
      return { ok: false, message: "Bots can only be changed in the lobby" };
    }
    const gameState = roomGameStates.get(room.code);
    if (!gameState) {
      return { ok: false, message: "Room not ready" };
    }

    if (body.action === "difficulty") {
      const difficulty = BOT_DIFFICULTIES.find((level) => level === body.difficulty);
      if (!difficulty) {
        return { ok: false, message: `Difficulty must be one of: ${BOT_DIFFICULTIES.join(", ")}` };
      }
      gameState.botDifficulty = difficulty;
      room.lastActiveAt = Date.now();
      deps.emitRoomSnapshot(room.code);
      return { ok: true, botDifficulty: difficulty };
    }

    if (body.action === "remove") {
      const index = room.players.findIndex(
        (player) => player.isBot && player.name === body.botName,
      );
      if (index === -1) {
        return { ok: false, message: "Bot not found" };
      }
      const [removed] = room.players.splice(index, 1);
      delete gameState.pitchStatusByPlayer[removed.name];
      delete gameState.playerScores[removed.name];
    } else {
      if (room.players.length >= deps.maxPlayers) {
        return { ok: false, message: "Room is full" };
      }
      const taken = new Set(room.players.map((player) => player.name.toLowerCase()));
      const name = BOT_NAMES.find((candidate) => !taken.has(candidate.toLowerCase()));
      const mascot = pick(deps.getAvailableMascots(room));
      if (!name || !mascot) {
        return { ok: false, message: "No more bots available" };
      }
      room.players.push({
        name,
        isHost: false,
        mascot,
        joinedAt: new Date().toISOString(),
        isBot: true,
      });
      gameState.pitchStatusByPlayer[name] = "pending";
      gameState.playerScores[name] = 0;
    }

    gameState.penguinQueue = room.players.map((player) => player.name);
    room.lastActiveAt = Date.now();
    deps.emitRoomSnapshot(room.code);
    return { ok: true, room };
  });
};
