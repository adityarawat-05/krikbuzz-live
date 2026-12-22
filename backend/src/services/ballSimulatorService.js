import { EventEmitter } from "node:events";
import { getDemoMatchById } from "./matchesService.js";

const DEMO_MATCH_ID = "demo";
const DELIVERY_INTERVAL_MS = 3000;
const MAX_LEGAL_DELIVERIES = 120;

const outcomes = [
  {
    probability: 0.28,
    eventType: "dot",
    runs: 0,
    wickets: 0,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "No run. The batter defends the delivery.",
  },
  {
    probability: 0.31,
    eventType: "single",
    runs: 1,
    wickets: 0,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "A quick single taken.",
  },
  {
    probability: 0.12,
    eventType: "two",
    runs: 2,
    wickets: 0,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "They come back for two runs.",
  },
  {
    probability: 0.02,
    eventType: "three",
    runs: 3,
    wickets: 0,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "Excellent running between the wickets for three.",
  },
  {
    probability: 0.12,
    eventType: "four",
    runs: 4,
    wickets: 0,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "Four runs! Driven away to the boundary.",
  },
  {
    probability: 0.06,
    eventType: "six",
    runs: 6,
    wickets: 0,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "Six! The ball sails over the boundary.",
  },
  {
    probability: 0.05,
    eventType: "wicket",
    runs: 0,
    wickets: 1,
    extras: { wides: 0, noBalls: 0 },
    isLegalDelivery: true,
    commentary: "Wicket! The batter is dismissed.",
  },
  {
    probability: 0.03,
    eventType: "wide",
    runs: 0,
    wickets: 0,
    extras: { wides: 1, noBalls: 0 },
    isLegalDelivery: false,
    commentary: "Wide ball. One extra run and the delivery does not count.",
  },
  {
    probability: 0.01,
    eventType: "no-ball",
    runs: 0,
    wickets: 0,
    extras: { wides: 0, noBalls: 1 },
    isLegalDelivery: false,
    commentary: "No-ball. One extra run and the delivery does not count.",
  },
];

let simulatorInterval = null;
let legalDeliveries = null;
let nextSequence = 1;
const ballHistory = [];
export const ballSimulatorEvents = new EventEmitter();

function getLegalDeliveryCount(overs) {
  const [completedOversText, ballsText = "0"] = overs.split(".");
  const completedOvers = Number(completedOversText);
  const ballsInCurrentOver = Number(ballsText);

  if (
    !Number.isInteger(completedOvers) ||
    !Number.isInteger(ballsInCurrentOver) ||
    ballsInCurrentOver < 0 ||
    ballsInCurrentOver > 5
  ) {
    throw new Error(`Invalid overs value for the demo match: ${overs}`);
  }

  return completedOvers * 6 + ballsInCurrentOver;
}

function chooseOutcome() {
  const randomValue = Math.random();
  let accumulatedProbability = 0;

  for (const outcome of outcomes) {
    accumulatedProbability += outcome.probability;
    if (randomValue < accumulatedProbability) {
      return {
        eventType: outcome.eventType,
        runs: outcome.runs,
        wickets: outcome.wickets,
        extras: { ...outcome.extras },
        isLegalDelivery: outcome.isLegalDelivery,
        commentary: outcome.commentary,
      };
    }
  }

  throw new Error("Could not choose a delivery outcome");
}

function updateOvers(match) {
  const completedOvers = Math.floor(legalDeliveries / 6);
  const ballsInCurrentOver = legalDeliveries % 6;
  match.homeOvers = `${completedOvers}.${ballsInCurrentOver}`;
}

function simulateDelivery() {
  const match = getDemoMatchById(DEMO_MATCH_ID);
  if (!match || match.status !== "live") {
    stopBallSimulator();
    return;
  }

  // Match overs use score notation: after 17.2, the next delivery is over 17, ball 3.
  const over = Math.floor(legalDeliveries / 6);
  const ball = (legalDeliveries % 6) + 1;
  const outcome = chooseOutcome();
  const delivery = {
    matchId: match.id,
    seq: nextSequence,
    innings: match.currentInnings,
    over,
    ball,
    runs: outcome.runs,
    wickets: outcome.wickets,
    extras: outcome.extras,
    isLegalDelivery: outcome.isLegalDelivery,
    eventType: outcome.eventType,
    commentary: outcome.commentary,
    createdAt: new Date().toISOString(),
  };

  nextSequence += 1;
  ballHistory.push(delivery);

  match.homeScore += delivery.runs + delivery.extras.wides + delivery.extras.noBalls;
  match.homeWickets += delivery.wickets;

  if (delivery.isLegalDelivery) {
    legalDeliveries += 1;
    updateOvers(match);
  }

  const targetReached = match.homeScore > match.awayScore;
  const inningsEnded =
    match.homeWickets >= 10 || legalDeliveries >= MAX_LEGAL_DELIVERIES;

  if (targetReached || inningsEnded) {
    match.status = "completed";
    stopBallSimulator();
  }

  ballSimulatorEvents.emit("ball", delivery);
}

export function startBallSimulator() {
  if (simulatorInterval) {
    return;
  }

  const match = getDemoMatchById(DEMO_MATCH_ID);
  if (!match) {
    throw new Error(`Cannot start simulator: match "${DEMO_MATCH_ID}" was not found`);
  }
  if (match.status !== "live") {
    return;
  }

  if (legalDeliveries === null) {
    legalDeliveries = getLegalDeliveryCount(match.homeOvers);
  }

  simulatorInterval = setInterval(() => {
    try {
      simulateDelivery();
    } catch (error) {
      console.error("Ball simulator stopped after an error:", error);
      stopBallSimulator();
    }
  }, DELIVERY_INTERVAL_MS);
}

export function stopBallSimulator() {
  if (simulatorInterval) {
    clearInterval(simulatorInterval);
    simulatorInterval = null;
  }
}

export function getMatchBallsAfter(matchId, since = 0) {
  return ballHistory.filter(
    (delivery) => delivery.matchId === matchId && delivery.seq > since,
  );
}
