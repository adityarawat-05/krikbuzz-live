import { EventEmitter } from "node:events";
import { prisma } from "./prismaService.js";
import { ensureDemoMatch } from "./matchesService.js";
import { generateBallCommentaryWithSource, factualBallCommentary } from "./aiService.js";

const DEMO_MATCH_ID = "demo";
const DELIVERY_INTERVAL_MS = 3000;
const MAX_LEGAL_DELIVERIES = 120;

const outcomes = [
  [0.28, "dot", 0, 0, 0, 0, true],
  [0.31, "single", 1, 0, 0, 0, true],
  [0.12, "two", 2, 0, 0, 0, true],
  [0.02, "three", 3, 0, 0, 0, true],
  [0.12, "four", 4, 0, 0, 0, true],
  [0.06, "six", 6, 0, 0, 0, true],
  [0.05, "wicket", 0, 1, 0, 0, true],
  [0.03, "wide", 0, 0, 1, 0, false],
  [0.01, "no-ball", 0, 0, 0, 1, false],
];

let simulatorInterval = null;
export const ballSimulatorEvents = new EventEmitter();

export function getPredictionBucket(runs) {
  if (!Number.isInteger(runs) || runs < 0) {
    throw new Error("Runs must be a non-negative integer");
  }
  return runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+";
}

export function getPredictionPoints(predictionBucket, actualBucket) {
  if (predictionBucket === actualBucket) return 10;
  if (
    (predictionBucket === "0-5" && actualBucket === "6-10") ||
    (predictionBucket === "6-10" && (actualBucket === "0-5" || actualBucket === "11+")) ||
    (predictionBucket === "11+" && actualBucket === "6-10")
  ) return 3;
  return 0;
}

function chooseOutcome() {
  const value = Math.random();
  let total = 0;
  for (const [probability, eventType, runs, wickets, wides, noBalls, isLegalDelivery] of outcomes) {
    total += probability;
    if (value < total) {
      return { eventType, runs, wickets, extrasWides: wides, extrasNoBalls: noBalls, isLegalDelivery };
    }
  }
  return { eventType: "dot", runs: 0, wickets: 0, extrasWides: 0, extrasNoBalls: 0, isLegalDelivery: true };
}

function parseOvers(value) {
  const [completed = "0", balls = "0"] = String(value).split(".");
  return { completed: Number(completed), balls: Number(balls) };
}

async function scoreFinishedOver(tx, matchId, innings, over) {
  const balls = await tx.ball.findMany({
    where: { matchId, innings, over },
  });
  const runs = balls.reduce(
    (total, ball) => total + ball.runs + ball.extrasWides + ball.extrasNoBalls,
    0,
  );
  const bucket = getPredictionBucket(runs);
  const predictions = await tx.prediction.findMany({
    where: { matchId, innings, over, scored: false },
  });
  for (const prediction of predictions) {
    const points = getPredictionPoints(prediction.bucket, bucket);
    await tx.prediction.update({
      where: { id: prediction.id },
      data: { points, scored: true },
    });
  }
}

export async function simulateOneDelivery() {
  await ensureDemoMatch();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1))", DEMO_MATCH_ID);
    let match = await tx.match.findUnique({ where: { id: DEMO_MATCH_ID } });
    if (!match) throw new Error("Demo match not found");

    const overs = parseOvers(match.homeOvers);
    let legalDeliveries = overs.completed * 6 + overs.balls;

    if (match.status === "completed" || legalDeliveries >= MAX_LEGAL_DELIVERIES) {
      const nextInnings = match.currentInnings >= 2 ? 1 : match.currentInnings + 1;
      match = await tx.match.update({
        where: { id: DEMO_MATCH_ID },
        data: {
          status: "live",
          homeScore: 0,
          homeWickets: 0,
          homeOvers: "0.0",
          currentInnings: nextInnings,
        },
      });
      legalDeliveries = 0;
    }

    const outcome = chooseOutcome();
    const over = Math.floor(legalDeliveries / 6) + 1;
    const ball = (legalDeliveries % 6) + 1;
    const latest = await tx.ball.aggregate({
      where: { matchId: DEMO_MATCH_ID },
      _max: { seq: true },
    });
    const seq = (latest._max.seq ?? 0) + 1;
    const runsAdded = outcome.runs + outcome.extrasWides + outcome.extrasNoBalls;
    const nextLegalDeliveries = legalDeliveries + (outcome.isLegalDelivery ? 1 : 0);
    const nextCompletedOvers = Math.floor(nextLegalDeliveries / 6);
    const nextBalls = nextLegalDeliveries % 6;

    const ballRecord = await tx.ball.create({
      data: {
        matchId: DEMO_MATCH_ID,
        seq,
        innings: match.currentInnings,
        over,
        ball,
        runs: outcome.runs,
        wickets: outcome.wickets,
        extrasWides: outcome.extrasWides,
        extrasNoBalls: outcome.extrasNoBalls,
        isLegalDelivery: outcome.isLegalDelivery,
        eventType: outcome.eventType,
        commentary: factualBallCommentary({
          ...outcome,
          extrasWides: outcome.extrasWides,
          extrasNoBalls: outcome.extrasNoBalls,
        }),
      },
    });

    const totalWickets = match.homeWickets + outcome.wickets;
    await tx.match.update({
      where: { id: DEMO_MATCH_ID },
      data: {
        homeScore: match.homeScore + runsAdded,
        homeWickets: totalWickets,
        homeOvers: `${nextCompletedOvers}.${nextBalls}`,
        status:
          totalWickets >= 10 ||
          nextLegalDeliveries >= MAX_LEGAL_DELIVERIES ||
          match.homeScore + runsAdded > match.awayScore
            ? "completed"
            : "live",
      },
    });

    if (outcome.isLegalDelivery && nextBalls === 0) {
      await scoreFinishedOver(tx, DEMO_MATCH_ID, match.currentInnings, over);
    }

    const delivery = {
      matchId: ballRecord.matchId,
      seq: ballRecord.seq,
      innings: ballRecord.innings,
      over: ballRecord.over,
      ball: ballRecord.ball,
      runs: ballRecord.runs,
      wickets: ballRecord.wickets,
      extras: {
        wides: ballRecord.extrasWides,
        noBalls: ballRecord.extrasNoBalls,
      },
      isLegalDelivery: ballRecord.isLegalDelivery,
      eventType: ballRecord.eventType,
      commentary: ballRecord.commentary,
      commentaryGenerated: ballRecord.commentaryGenerated,
      createdAt: ballRecord.createdAt.toISOString(),
    };
    return { delivery, matchInnings: match.currentInnings };
  }).then(async (result) => {
    ballSimulatorEvents.emit("ball", result.delivery);
    void generateBallCommentaryWithSource({
      ...result.delivery,
      extrasWides: result.delivery.extras.wides,
      extrasNoBalls: result.delivery.extras.noBalls,
    }).then(async ({ commentary, source }) => {
      if (source !== "gemini") return;
      await prisma.ball.updateMany({
        where: { matchId: result.delivery.matchId, seq: result.delivery.seq, commentaryGenerated: false },
        data: { commentary, commentaryGenerated: true },
      });
      ballSimulatorEvents.emit("commentary", {
        ...result.delivery,
        commentary,
        commentaryGenerated: true,
      });
    }).catch(() => console.error("AI commentary could not be saved."));
    return result.delivery;
  });
}

export async function getMatchBallsAfter(matchId, since = 0) {
  const balls = await prisma.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: "asc" },
  });
  return balls.map((ball) => ({
    matchId: ball.matchId,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    runs: ball.runs,
    wickets: ball.wickets,
    extras: { wides: ball.extrasWides, noBalls: ball.extrasNoBalls },
    isLegalDelivery: ball.isLegalDelivery,
    eventType: ball.eventType,
    commentary: ball.commentary,
    commentaryGenerated: ball.commentaryGenerated,
    createdAt: ball.createdAt.toISOString(),
  }));
}

export function startBallSimulator() {
  if (simulatorInterval) return;
  simulatorInterval = setInterval(() => {
    simulateOneDelivery().catch((error) => {
      console.error("Ball simulator delivery failed; keeping simulator alive:", error);
    });
  }, DELIVERY_INTERVAL_MS);
  simulatorInterval.unref();
  void simulateOneDelivery().catch((error) => console.error("Initial delivery failed:", error));
}

export function stopBallSimulator() {
  if (simulatorInterval) {
    clearInterval(simulatorInterval);
    simulatorInterval = null;
  }
}
