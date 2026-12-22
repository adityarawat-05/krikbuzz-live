import { GoogleGenAI } from "@google/genai";
import {
  createGeminiRequestQueue,
  GeminiCommentarySupersededError,
} from "./geminiRequestQueue.js";

const DEFAULT_AI_TIMEOUT_MS = 12_000;
const MAX_AI_TIMEOUT_MS = 30_000;
const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const DEFAULT_GEMINI_RPM_LIMIT = 4;
const MAX_CACHED_COMMENTARIES = 512;
const GEMINI_QUEUE_WAIT_MS = 1_000;
const GEMINI_MODERATION_TIMEOUT_MS = 1_500;
const INSUFFICIENT_MATCH_DATA = "The database does not contain enough information to answer that question.";
const LOCAL_ABUSIVE_LANGUAGE = /\b(?:abuse|asshole|bastard|bitch(?:es)?|die|fuck(?:ed|ing|s)?|hate|idiot|kill|moron|retard(?:ed)?|shit(?:ty)?|stupid|terrorist)\b/i;

function getAiTimeoutMs(env) {
  const configured = Number(env.GEMINI_TIMEOUT_MS);
  if (!Number.isFinite(configured) || configured < 500) return DEFAULT_AI_TIMEOUT_MS;
  return Math.min(configured, MAX_AI_TIMEOUT_MS);
}

function getGeminiRpmLimit(env) {
  const configured = Number(env.GEMINI_RPM_LIMIT);
  return Number.isSafeInteger(configured) && configured > 0
    ? configured
    : DEFAULT_GEMINI_RPM_LIMIT;
}

async function withAiTimeout(operation, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      operation(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini request timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function logAiFallback(feature, error) {
  const quota = error?.status === 429 ? " quota/rate-limit response" : "";
  const status = Number.isInteger(error?.status) ? ` (HTTP ${error.status})` : "";
  const code = typeof error?.code === "string" && /^[A-Z0-9_]+$/i.test(error.code)
    ? ` (${error.code})`
    : "";
  console.error(`Gemini ${feature} fallback used${quota}${status}${code}`);
}

function createGeminiModel({ apiKey, model, timeoutMs }) {
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: { attempts: 1 },
    },
  });
  return {
    generateContent: (contents) => client.models.generateContent({ model, contents }),
  };
}

export function factualBallCommentary(ball) {
  const extras = Number(ball.extrasWides || 0) + Number(ball.extrasNoBalls || 0);
  const runs = Number(ball.runs || 0);
  const wickets = Number(ball.wickets || 0);
  const details = `${runs} batter run${runs === 1 ? "" : "s"} and ${extras} extra run${extras === 1 ? "" : "s"} recorded`;
  if (wickets > 0) return `Wicket recorded; ${details}, with ${wickets} wicket${wickets === 1 ? "" : "s"}.`;
  if (ball.eventType === "wide") return `Wide delivery; ${details}.`;
  if (ball.eventType === "no-ball") return `No-ball delivery; ${details}.`;
  if (runs === 0 && extras === 0) return "Dot ball; no runs or wickets recorded.";
  return `${details}.`;
}

export function createAiService({
  env = process.env,
  createModel = createGeminiModel,
  requestQueue = createGeminiRequestQueue({ rpmLimit: getGeminiRpmLimit(env) }),
} = {}) {
  const commentaryRequests = new Map();
  const highestCommentarySequenceByMatch = new Map();

  function getModelConfig() {
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) return null;
    return {
      apiKey,
      model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      timeoutMs: getAiTimeoutMs(env),
    };
  }

  function requestGemini(provider, prompt, priority, timeoutMs = provider.timeoutMs) {
    return requestQueue.enqueue(() => {
      const model = createModel({ ...provider, timeoutMs });
      return withAiTimeout(() => model.generateContent(prompt), timeoutMs);
    }, priority, { maxWaitMs: GEMINI_QUEUE_WAIT_MS });
  }

  async function generateBallCommentaryOnce(ball, provider) {
    if (!provider) return { commentary: factualBallCommentary(ball), source: "fallback" };
    try {
      const prompt = `Write one factual cricket commentary sentence from only this data: ${JSON.stringify({
        runs: ball.runs,
        wickets: ball.wickets,
        extras: { wides: ball.extrasWides, noBalls: ball.extrasNoBalls },
        isLegalDelivery: ball.isLegalDelivery,
        eventType: ball.eventType,
      })}. Do not invent players, teams, scores, or statistics.`;
      const result = await requestGemini(provider, prompt, "commentary");
      const commentary = result.text?.trim();
      return commentary
        ? { commentary, source: "gemini" }
        : { commentary: factualBallCommentary(ball), source: "fallback" };
    } catch (error) {
      if (!(error instanceof GeminiCommentarySupersededError)) {
        logAiFallback("ball commentary", error);
      }
      return { commentary: factualBallCommentary(ball), source: "fallback" };
    }
  }

  function trimCommentaryCache() {
    if (commentaryRequests.size <= MAX_CACHED_COMMENTARIES) return;
    for (const [key, entry] of commentaryRequests) {
      if (entry.settled) commentaryRequests.delete(key);
      if (commentaryRequests.size <= MAX_CACHED_COMMENTARIES) break;
    }
  }

  function generateBallCommentaryWithSource(ball) {
    const provider = getModelConfig();
    if (!provider) {
      return Promise.resolve({ commentary: factualBallCommentary(ball), source: "fallback" });
    }

    const cacheKey = ball.matchId != null && Number.isSafeInteger(ball.seq)
      ? JSON.stringify([ball.matchId, ball.seq])
      : null;
    if (cacheKey && commentaryRequests.has(cacheKey)) {
      return commentaryRequests.get(cacheKey).promise;
    }
    if (cacheKey) {
      const matchKey = JSON.stringify(ball.matchId);
      const highestSequence = highestCommentarySequenceByMatch.get(matchKey);
      if (highestSequence !== undefined && ball.seq <= highestSequence) {
        return Promise.resolve({ commentary: factualBallCommentary(ball), source: "fallback" });
      }
      highestCommentarySequenceByMatch.set(matchKey, ball.seq);
    }

    const entry = { settled: false, promise: null };
    entry.promise = generateBallCommentaryOnce(ball, provider).finally(() => {
      entry.settled = true;
      trimCommentaryCache();
    });
    if (cacheKey) {
      commentaryRequests.set(cacheKey, entry);
      trimCommentaryCache();
    }
    return entry.promise;
  }

  function generateBallCommentary(ball) {
    return generateBallCommentaryWithSource(ball).then(({ commentary }) => commentary);
  }

  async function moderateChat(text) {
    const provider = getModelConfig();
    const blockedByLocalSafetyFilter = LOCAL_ABUSIVE_LANGUAGE.test(text);
    if (blockedByLocalSafetyFilter) {
      return { approved: false, reason: "Rejected by local moderation fallback" };
    }
    if (!provider) {
      return { approved: true };
    }
    try {
      const prompt = `Moderate this fan chat message. Return exactly "APPROVE" or "BLOCK". Block threats, hate, harassment, sexual abuse, impersonation of an official account, or spam. Message: ${JSON.stringify(text)}`;
      const result = await requestGemini(
        provider,
        prompt,
        "moderation",
        Math.min(provider.timeoutMs, GEMINI_MODERATION_TIMEOUT_MS),
      );
      const decision = result.text?.trim().toUpperCase() || "";
      if (decision === "BLOCK") return { approved: false, reason: "Rejected by moderation" };
      if (decision === "APPROVE") return { approved: true };
      return { approved: true };
    } catch (error) {
      logAiFallback("chat moderation", error);
      return { approved: true };
    }
  }

  function answerGroundedQuestion(question, context) {
    const provider = getModelConfig();
    if (provider) {
      const prompt = `Answer only from the verified database facts for match "${context.matchId}". Never invent statistics, player names, teams, or match events. Refuse questions about another match or unsupported facts. If the facts do not answer the question, say the database does not contain that information.\nFacts: ${JSON.stringify(context)}\nQuestion: ${question}`;
      void requestGemini(provider, prompt, "ask").catch((error) => {
        logAiFallback("Ask the Match", error);
      });
    }
    return Promise.resolve(context.answer || INSUFFICIENT_MATCH_DATA);
  }

  return {
    generateBallCommentary,
    generateBallCommentaryWithSource,
    moderateChat,
    answerGroundedQuestion,
  };
}

const aiService = createAiService();

export const generateBallCommentary = aiService.generateBallCommentary;
export const generateBallCommentaryWithSource = aiService.generateBallCommentaryWithSource;
export const moderateChat = aiService.moderateChat;
export const answerGroundedQuestion = aiService.answerGroundedQuestion;
