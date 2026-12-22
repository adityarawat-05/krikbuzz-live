import { GoogleGenerativeAI } from "@google/generative-ai";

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
    const result = await model.generateContent(
      `Write one factual cricket commentary sentence from only this data: ${JSON.stringify({
        runs: ball.runs,
        wickets: ball.wickets,
        extras: { wides: ball.extrasWides, noBalls: ball.extrasNoBalls },
        isLegalDelivery: ball.isLegalDelivery,
        eventType: ball.eventType,
      })}. Do not invent players, teams, scores, or statistics.`,
    );
    const text = result.response.text().trim();
    return text || factualBallCommentary(ball);
  } catch {
    return factualBallCommentary(ball);
  }
}

export async function moderateChat(text) {
  const blocked = /\b(abuse|idiot|hate|kill|stupid|terrorist)\b/i;
  if (blocked.test(text)) return { approved: false, reason: "Rejected by moderation" };

  const model = getModel();
  if (!model) return { approved: true };
  try {
    const result = await model.generateContent(
      `Moderate this fan chat. Return only "APPROVE" or "BLOCK". Block threats, hate, harassment, sexual abuse, or spam: ${JSON.stringify(text)}`,
    );
    const decision = result.response.text().trim().toUpperCase();
    return decision.startsWith("BLOCK")
      ? { approved: false, reason: "Rejected by moderation" }
      : { approved: true };
  } catch {
    return { approved: true };
  }
}

export async function answerGroundedQuestion(question, context) {
  const model = getModel();
  if (!model) {
    return context.answer || "The database does not contain enough information to answer that question.";
  }
  try {
    const prompt = `Use only the verified database facts below. Never invent statistics or names. If the facts do not answer the question, explicitly say the database does not contain that information.\nFacts: ${JSON.stringify(context)}\nQuestion: ${question}`;
    const result = await model.generateContent(prompt);
    return result.response.text().trim();
  } catch {
    return context.answer || "The database does not contain enough information to answer that question.";
  }
}
