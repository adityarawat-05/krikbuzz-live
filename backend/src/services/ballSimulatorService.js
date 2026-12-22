import { EventEmitter } from "node:events";
import { prisma } from "./prismaService.js";
import { ensureDemoMatch } from "./matchesService.js";
import { generateBallCommentary, factualBallCommentary } from "./aiService.js";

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

async function scoreFinishedOver(matchId, innings, over) {
  const balls = await prisma.ball.findMany({
    where: { matchId, innings, over },
  });
  const runs = balls.reduce(
    (total, ball) => total + ball.runs + ball.extrasWides + ball.extrasNoBalls,
    0,
  );
  const bucket = runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+";
  const predictions = await prisma.prediction.findMany({
    where: { matchId, innings, over, scored: false },
  });
  for (const prediction of predictions) {
    let points = 0;
    if (prediction.bucket === bucket) points = 10;
    else if (
      (prediction.bucket === "0-5" && bucket === "6-10") ||
      (prediction.bucket === "6-10" && (bucket === "0-5" || bucket === "11+")) ||
      (prediction.bucket === "11+" && bucket === "6-10")
    ) points = 3;
    await prisma.prediction.update({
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

    const existingBalls = await tx.ball.count({ where: { matchId: DEMO_MATCH_ID } });
    const overs = parseOvers(match.homeOvers);
    let legalDeliveries = overs.completed * 6 + overs.balls;

    if (match.status === "completed" || legalDeliveries >= MAX_LEGAL_DELIVERIES) {
      match = await tx.match.update({
        where: { id: DEMO_MATCH_ID },
        data: {
          status: "live",
          homeScore: 0,
          homeWickets: 0,
          homeOvers: "0.0",
          currentInnings: match.currentInnings + 1,
        },
      });
      legalDeliveries = 0;
    }

    const outcome = chooseOutcome();
    const over = Math.floor(legalDeliveries / 6);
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
      await scoreFinishedOver(DEMO_MATCH_ID, match.currentInnings, over);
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
      createdAt: ballRecord.createdAt.toISOString(),
    };
    return { delivery, matchInnings: match.currentInnings };
  }).then(async (result) => {
    ballSimulatorEvents.emit("ball", result.delivery);
    void generateBallCommentary({
      ...result.delivery,
      extrasWides: result.delivery.extras.wides,
      extrasNoBalls: result.delivery.extras.noBalls,
    }).then(async (commentary) => {
      await prisma.ball.updateMany({
        where: { matchId: result.delivery.matchId, seq: result.delivery.seq, commentaryGenerated: false },
        data: { commentary, commentaryGenerated: true },
      });
      ballSimulatorEvents.emit("commentary", { ...result.delivery, commentary });
    }).catch((error) => console.error("AI commentary failed:", error));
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
