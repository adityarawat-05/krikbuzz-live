import { GoogleGenerativeAI } from "@google/generative-ai";

const DEFAULT_AI_TIMEOUT_MS = 4000;

function getAiTimeoutMs() {
  const configured = Number(process.env.GEMINI_TIMEOUT_MS);
  if (!Number.isFinite(configured) || configured < 500) return DEFAULT_AI_TIMEOUT_MS;
  return Math.min(configured, 15_000);
}

async function withAiTimeout(operation) {
  let timer;
  try {
    return await Promise.race([
      operation(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini request timed out")), getAiTimeoutMs());
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function logAiFallback(feature, error) {
  const detail = error instanceof Error ? error.message : String(error);
  console.error(`Gemini ${feature} fallback used: ${detail}`);
}

function getModel() {
  if (!process.env.GEMINI_API_KEY) return null;
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  return client.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-1.5-flash" });
}

export function factualBallCommentary(ball) {
  const extras = Number(ball.extrasWides || 0) + Number(ball.extrasNoBalls || 0);
  if (ball.eventType === "wicket") return `Wicket on this delivery. ${ball.runs} runs, ${ball.wickets} wicket.`;
  if (ball.eventType === "four") return `Four runs scored on the delivery.`;
  if (ball.eventType === "six") return `Six runs scored on the delivery.`;
  if (ball.eventType === "wide") return `Wide ball; 1 wide extra added.`;
  if (ball.eventType === "no-ball") return `No-ball; 1 no-ball extra added.`;
  if (ball.eventType === "dot") return `Dot ball; no runs or wickets.`;
  if (extras > 0) return `Extra of ${extras} run${extras === 1 ? "" : "s"} recorded.`;
  return `${ball.runs} run${ball.runs === 1 ? "" : "s"} scored on the delivery.`;
}

export async function generateBallCommentary(ball) {
  const model = getModel();
  if (!model) return factualBallCommentary(ball);
  try {
    const result = await withAiTimeout(() => model.generateContent(
      `Write one factual cricket commentary sentence from only this data: ${JSON.stringify({
        runs: ball.runs,
        wickets: ball.wickets,
        extras: { wides: ball.extrasWides, noBalls: ball.extrasNoBalls },
        isLegalDelivery: ball.isLegalDelivery,
        eventType: ball.eventType,
      })}. Do not invent players, teams, scores, or statistics.`,
    ));
    const text = result.response.text().trim();
    return text || factualBallCommentary(ball);
  } catch (error) {
    logAiFallback("ball commentary", error);
    return factualBallCommentary(ball);
  }
}

export async function moderateChat(text) {
  const model = getModel();
  const blockedByLocalSafetyFilter = /\b(abuse|idiot|hate|kill|stupid|terrorist)\b/i.test(text);
  if (!model) {
    return blockedByLocalSafetyFilter
      ? { approved: false, reason: "Rejected by local moderation fallback" }
      : { approved: true };
  }
  try {
    const result = await withAiTimeout(() => model.generateContent(
      `Moderate this fan chat message. Return exactly "APPROVE" or "BLOCK". Block threats, hate, harassment, sexual abuse, impersonation of an official account, or spam. Message: ${JSON.stringify(text)}`,
    ));
    const decision = result.response.text().trim().toUpperCase();
    return decision.startsWith("BLOCK")
      ? { approved: false, reason: "Rejected by moderation" }
      : { approved: true };
  } catch (error) {
    logAiFallback("chat moderation", error);
    return blockedByLocalSafetyFilter
      ? { approved: false, reason: "Rejected by local moderation fallback" }
      : { approved: true };
  }
}

export async function answerGroundedQuestion(question, context) {
  const model = getModel();
  if (!model) {
    return context.answer || "The database does not contain enough information to answer that question.";
  }
  try {
    const prompt = `Answer only from the verified database facts for match "${context.matchId}". Never invent statistics, player names, teams, or match events. Refuse questions about another match or unsupported facts. If the facts do not answer the question, say the database does not contain that information.\nFacts: ${JSON.stringify(context)}\nQuestion: ${question}`;
    const result = await withAiTimeout(() => model.generateContent(prompt));
    const answer = result.response.text().trim();
    return answer || "The database does not contain enough information to answer that question.";
  } catch (error) {
    logAiFallback("Ask the Match", error);
    return context.answer || "The database does not contain enough information to answer that question.";
  }
}
