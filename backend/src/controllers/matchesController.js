import { z } from "zod";
import { prisma } from "../services/prismaService.js";
import { getDemoMatchById, getDemoMatches } from "../services/matchesService.js";
import { getMatchBallsAfter, simulateOneDelivery } from "../services/ballSimulatorService.js";
import { moderateChat, answerGroundedQuestion } from "../services/aiService.js";
import { broadcastChat } from "../websocket/webSocketHub.js";

export async function getMatches(_request, response) {
  const matches = await getDemoMatches();
  return response.json({ success: true, matches });
}

export async function getMatchBalls(request, response) {
  const match = await getDemoMatchById(request.params.id);
  if (!match) return response.status(404).json({ success: false, message: "Match not found" });
  if (!/^\d+$/.test(request.query.since ?? "0")) {
    return response.status(400).json({ success: false, message: "The since query parameter must be a non-negative integer" });
  }
  const since = Number(request.query.since ?? "0");
  if (!Number.isSafeInteger(since)) {
    return response.status(400).json({ success: false, message: "The since query parameter must be a non-negative integer" });
  }
  const balls = await getMatchBallsAfter(match.id, since);
  return response.json({ balls });
}

export async function submitPrediction(request, response) {
  const match = await getDemoMatchById(request.params.id);
  if (!match) return response.status(404).json({ success: false, message: "Match not found" });
  const parsed = z.object({
    innings: z.number().int().positive(),
    over: z.number().int().nonnegative(),
    bucket: z.enum(["0-5", "6-10", "11+"]),
  }).safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid prediction", errors: parsed.error.flatten() });

  if (parsed.data.innings !== match.currentInnings) {
    return response.status(400).json({ success: false, message: "The prediction innings is not the current innings" });
  }
  const [completed, balls] = String(match.homeOvers).split(".");
  const nextOver = Number(completed) + 1;
  if (parsed.data.over !== nextOver) {
    return response.status(423).json({ success: false, message: "Predictions are locked once that over starts" });
  }

  try {
    const prediction = await prisma.prediction.create({
      data: {
        matchId: match.id,
        userId: request.user.sub,
        innings: parsed.data.innings,
        over: parsed.data.over,
        bucket: parsed.data.bucket,
      },
    });
    return response.status(201).json({ success: true, prediction });
  } catch (error) {
    if (error?.code === "P2002") return response.status(409).json({ success: false, message: "Prediction already submitted" });
    throw error;
  }
}

export async function getLeaderboard(request, response) {
  const match = await getDemoMatchById(request.params.id);
  if (!match) return response.status(404).json({ success: false, message: "Match not found" });
  const scored = await prisma.prediction.findMany({
    where: { matchId: match.id, scored: true },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  const totals = new Map();
  for (const prediction of scored) {
    const current = totals.get(prediction.userId) ?? { user: prediction.user, points: 0, correct: 0, adjacent: 0, incorrect: 0 };
    current.points += prediction.points ?? 0;
    if (prediction.points === 10) current.correct += 1;
    else if (prediction.points === 3) current.adjacent += 1;
    else current.incorrect += 1;
    totals.set(prediction.userId, current);
  }
  const ranked = [...totals.values()].sort((a, b) => b.points - a.points || a.user.name.localeCompare(b.user.name));
  return response.json({
    leaderboard: ranked.map((entry, index) => ({
      rank: index + 1,
      user: { id: entry.user.id, name: entry.user.name },
      totalPoints: entry.points,
      performance: { correct: entry.correct, adjacent: entry.adjacent, incorrect: entry.incorrect },
    })),
  });
}

export async function postChat(request, response) {
  const match = await getDemoMatchById(request.params.id);
  if (!match) return response.status(404).json({ success: false, message: "Match not found" });
  const parsed = z.object({ text: z.string().trim().min(1).max(500) }).safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Chat text is required and must be 500 characters or fewer" });

  const cutoff = new Date(Date.now() - 10_000);
  const recentCount = await prisma.chatMessage.count({
    where: { matchId: match.id, userId: request.user.sub, createdAt: { gte: cutoff } },
  });
  if (recentCount >= 5) return response.status(429).json({ success: false, message: "Rate limit exceeded: maximum 5 messages per 10 seconds" });

  const moderation = await moderateChat(parsed.data.text);
  if (!moderation.approved) return response.status(422).json({ success: false, message: moderation.reason });

  const message = await prisma.chatMessage.create({
    data: { matchId: match.id, userId: request.user.sub, text: parsed.data.text },
    include: { user: { select: { id: true, name: true } } },
  });
  const payload = {
    id: message.id,
    matchId: match.id,
    text: message.text,
    createdAt: message.createdAt.toISOString(),
    user: message.user,
  };
  broadcastChat(payload);
  return response.status(201).json({ success: true, message: payload });
}

export async function getChat(request, response) {
  const match = await getDemoMatchById(request.params.id);
  if (!match) return response.status(404).json({ success: false, message: "Match not found" });
  const messages = await prisma.chatMessage.findMany({
    where: { matchId: match.id },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return response.json({
    messages: messages.reverse().map((message) => ({
      id: message.id,
      matchId: message.matchId,
      text: message.text,
      createdAt: message.createdAt.toISOString(),
      user: message.user,
    })),
  });
}

export async function askMatch(request, response) {
  const match = await getDemoMatchById(request.params.id);
  if (!match) return response.status(404).json({ success: false, message: "Match not found" });
  const parsed = z.object({ question: z.string().trim().min(1).max(1000) }).safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Question is required" });

  const balls = await prisma.ball.findMany({
    where: { matchId: match.id },
    orderBy: { seq: "asc" },
  });
  const verifiedRuns = balls.reduce((sum, ball) => sum + ball.runs + ball.extrasWides + ball.extrasNoBalls, 0);
  const verifiedWickets = balls.reduce((sum, ball) => sum + ball.wickets, 0);
  const context = {
    matchId: match.id,
    teams: [match.homeTeam, match.awayTeam],
    format: match.format,
    innings: match.currentInnings,
    score: match.homeScore,
    wickets: match.homeWickets,
    overs: match.homeOvers,
    venue: match.venue,
    storedDeliveryCount: balls.length,
    storedRunSum: verifiedRuns,
    storedWicketSum: verifiedWickets,
    recentDeliveries: balls.slice(-10).map((ball) => ({
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ball: ball.ball,
      runs: ball.runs,
      wickets: ball.wickets,
      extras: { wides: ball.extrasWides, noBalls: ball.extrasNoBalls },
      eventType: ball.eventType,
      isLegalDelivery: ball.isLegalDelivery,
    })),
  };

  let verifiedAnswer = null;
  const question = parsed.data.question.toLowerCase();
  if (/\b(run rate|current rate)\b/.test(question)) {
    const overs = match.homeOvers;
    const [completed, ballsInOver = "0"] = overs.split(".");
    const oversPlayed = Number(completed) + Number(ballsInOver) / 6;
    if (oversPlayed > 0) {
      verifiedAnswer = `The verified database run rate is ${(match.homeScore / oversPlayed).toFixed(2)} runs per over.`;
    } else {
      verifiedAnswer = "The database does not contain enough overs data to calculate a run rate.";
    }
  } else if (/\b(score|runs?|how many runs)\b/.test(question)) {
    verifiedAnswer = `The verified database score is ${match.homeScore}/${match.homeWickets} in ${match.homeOvers} overs.`;
  } else if (/\b(previous|last|recent)\b.*\b(ball|delivery|deliveries)\b/.test(question) || /\blast (ball|delivery)\b/.test(question)) {
    if (balls.length === 0) {
      verifiedAnswer = "The database does not contain enough delivery data to answer that question.";
    } else {
      const previous = balls[balls.length - 1];
      verifiedAnswer = `The latest stored delivery is over ${previous.over}.${previous.ball}: ${previous.eventType}, ${previous.runs} run${previous.runs === 1 ? "" : "s"}, and ${previous.wickets} wicket${previous.wickets === 1 ? "" : "s"}.`;
    }
  } else if (/\bwicket(s)?\b/.test(question)) {
    verifiedAnswer = `The verified database record shows ${match.homeWickets} wicket${match.homeWickets === 1 ? "" : "s"} in the current innings.`;
  } else if (/\bover(s)?\b/.test(question)) {
    verifiedAnswer = `The verified database overs value is ${match.homeOvers}.`;
  } else if (/\bvenue|ground|where\b/.test(question)) {
    verifiedAnswer = `The verified database venue is ${match.venue}.`;
  } else if (balls.length === 0) {
    verifiedAnswer = "The database does not contain enough delivery data to answer that question.";
  }
  const answer = await answerGroundedQuestion(parsed.data.question, { ...context, answer: verifiedAnswer });
  return response.json({ answer });
}

export async function simulateMatch(request, response) {
  const delivery = await simulateOneDelivery();
  return response.json({ success: true, delivery });
}
