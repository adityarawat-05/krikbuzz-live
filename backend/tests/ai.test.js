import test from "node:test";
import assert from "node:assert/strict";
import {
  factualBallCommentary,
  generateBallCommentary,
  moderateChat,
  answerGroundedQuestion,
} from "../src/services/aiService.js";
import { simulateOneDelivery, getMatchBallsAfter } from "../src/services/ballSimulatorService.js";

test("ball commentary fallback uses only the delivery fields", async () => {
  const delivery = {
    runs: 4,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "four",
  };
  delete process.env.GEMINI_API_KEY;
  assert.equal(await generateBallCommentary(delivery), factualBallCommentary(delivery));
  assert.match(factualBallCommentary(delivery), /Four runs/);
});

test("chat moderation has a documented local safety fallback", async () => {
  delete process.env.GEMINI_API_KEY;
  const blocked = await moderateChat("You are a stupid idiot");
  assert.equal(blocked.approved, false);
  const allowed = await moderateChat("Great cover drive!");
  assert.equal(allowed.approved, true);
});

test("Ask the Match uses database grounding when the provider is unavailable", async () => {
  delete process.env.GEMINI_API_KEY;
  const answer = await answerGroundedQuestion(
    "What is the current score?",
    {
      matchId: "demo",
      score: 145,
      wickets: 3,
      overs: "17.2",
      answer: "The verified database score is 145/3 in 17.2 overs.",
    },
  );
  assert.equal(answer, "The verified database score is 145/3 in 17.2 overs.");
});

test("AI timeout fallback does not block live delivery persistence", async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalTimeout = process.env.GEMINI_TIMEOUT_MS;
  process.env.GEMINI_API_KEY = "invalid-test-key";
  process.env.GEMINI_TIMEOUT_MS = "500";
  try {
    const started = Date.now();
    const delivery = await simulateOneDelivery();
    const elapsed = Date.now() - started;
    assert.equal(typeof delivery.seq, "number");
    assert.ok(elapsed < 3000, `delivery was blocked for ${elapsed}ms`);
    const stored = await getMatchBallsAfter("demo", delivery.seq - 1);
    assert.ok(stored.some((ball) => ball.seq === delivery.seq));

    const commentary = await generateBallCommentary(delivery);
    assert.ok(typeof commentary === "string" && commentary.length > 0);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalTimeout === undefined) delete process.env.GEMINI_TIMEOUT_MS;
    else process.env.GEMINI_TIMEOUT_MS = originalTimeout;
  }
});
