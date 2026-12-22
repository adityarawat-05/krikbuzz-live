import test from "node:test";
import assert from "node:assert/strict";
import {
  createAiService,
  factualBallCommentary,
  generateBallCommentaryWithSource,
  generateBallCommentary,
  moderateChat,
  answerGroundedQuestion,
} from "../src/services/aiService.js";
import { createGeminiRequestQueue } from "../src/services/geminiRequestQueue.js";
import { simulateOneDelivery, getMatchBallsAfter } from "../src/services/ballSimulatorService.js";

test("Gemini provider responses preserve commentary, moderation, and Ask the Match", async () => {
  const requestOptions = [];
  const requestedPrompts = [];
  const responses = [
    "  A crisp drive races to the boundary.  ",
    "APPROVE",
    "The model must not control a database-grounded answer.",
  ];
  const service = createAiService({
    env: {
      GEMINI_API_KEY: "test-key",
      GEMINI_MODEL: "gemini-3.8-flash",
    },
    createModel: (options) => {
      requestOptions.push(options);
      return {
        generateContent: async (prompt) => {
          requestedPrompts.push(prompt);
          return { text: responses.shift() };
        },
      };
    },
  });
  const delivery = {
    runs: 4,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "four",
  };

  assert.equal(await service.generateBallCommentary(delivery), "A crisp drive races to the boundary.");
  assert.deepEqual(await service.moderateChat("Great cover drive!"), { approved: true });
  assert.equal(await service.answerGroundedQuestion("What is the score?", {
      matchId: "demo",
      score: 145,
      wickets: 3,
      answer: "The verified database score is 145/3 in 17.2 overs.",
    }), "The verified database score is 145/3 in 17.2 overs.");
  for (let attempt = 0; attempt < 10 && requestOptions.length < 3; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(requestOptions.map(({ model, timeoutMs }) => ({ model, timeoutMs })), [
    { model: "gemini-3.8-flash", timeoutMs: 12_000 },
    { model: "gemini-3.8-flash", timeoutMs: 1_500 },
    { model: "gemini-3.8-flash", timeoutMs: 12_000 },
  ]);
  assert.match(requestedPrompts[0], /"eventType":"four"/);
});

test("duplicate ball commentary calls share one queued provider request", async () => {
  let releaseResponse;
  let providerCalls = 0;
  const responseGate = new Promise((resolve) => {
    releaseResponse = resolve;
  });
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key" },
    createModel: () => ({
      generateContent: async () => {
        providerCalls += 1;
        await responseGate;
        return { text: "One shared commentary." };
      },
    }),
  });
  const delivery = {
    matchId: "demo",
    seq: 9001,
    runs: 1,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "single",
  };

  const first = service.generateBallCommentary(delivery);
  const duplicate = service.generateBallCommentary({ ...delivery });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(providerCalls, 1);

  releaseResponse();
  assert.deepEqual(await Promise.all([first, duplicate]), [
    "One shared commentary.",
    "One shared commentary.",
  ]);
  assert.equal(await service.generateBallCommentary({ ...delivery }), "One shared commentary.");
  assert.equal(providerCalls, 1);
});

test("newer commentary replaces an older queued request and uses factual fallback", async () => {
  const requestQueue = createGeminiRequestQueue({ rpmLimit: 10 });
  let releaseActiveRequest;
  let activeRequestStarted;
  const activeRequestReady = new Promise((resolve) => {
    activeRequestStarted = resolve;
  });
  const activeRequestGate = new Promise((resolve) => {
    releaseActiveRequest = resolve;
  });
  const providerCalls = [];
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key" },
    requestQueue,
    createModel: () => ({
      generateContent: async (prompt) => {
        providerCalls.push(prompt);
        return { text: "Generated commentary." };
      },
    }),
  });
  const activeRequest = requestQueue.enqueue(async () => {
    activeRequestStarted();
    await activeRequestGate;
  }, "moderation");
  await activeRequestReady;

  const oldBall = {
    matchId: "demo",
    seq: 9100,
    runs: 1,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "single",
  };
  const newBall = { ...oldBall, seq: 9101, runs: 4, eventType: "four" };
  const oldCommentary = service.generateBallCommentary(oldBall);
  const newCommentary = service.generateBallCommentary(newBall);
  releaseActiveRequest();

  assert.equal(await oldCommentary, factualBallCommentary(oldBall));
  assert.equal(await newCommentary, "Generated commentary.");
  await activeRequest;
  assert.equal(providerCalls.length, 1);
  assert.match(providerCalls[0], /"eventType":"four"/);
});

test("Gemini timeout returns fallback commentary", async () => {
  const service = createAiService({
    env: {
      GEMINI_API_KEY: "test-key",
      GEMINI_TIMEOUT_MS: "500",
    },
    createModel: () => ({ generateContent: () => new Promise(() => {}) }),
  });
  const delivery = {
    runs: 1,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "single",
  };

  assert.equal(await service.generateBallCommentary(delivery), factualBallCommentary(delivery));
});

test("Gemini HTTP 429 falls back to stored-delivery facts", async () => {
  const delivery = {
    matchId: "demo",
    seq: 5,
    runs: 0,
    wickets: 1,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "wicket",
  };
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key" },
    createModel: () => ({
      generateContent: async () => {
        throw Object.assign(new Error("quota exceeded"), { status: 429 });
      },
    }),
  });

  assert.deepEqual(await service.generateBallCommentaryWithSource(delivery), {
    commentary: "Wicket recorded; 0 batter runs and 0 extra runs recorded, with 1 wicket.",
    source: "fallback",
  });
});

test("invalid Gemini credentials preserve fallback behavior", async () => {
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key" },
    createModel: () => ({
      generateContent: async () => {
        throw Object.assign(new Error("forbidden"), { status: 403 });
      },
    }),
  });
  const delivery = {
    runs: 0,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "dot",
  };

  assert.equal(await service.generateBallCommentary(delivery), factualBallCommentary(delivery));
});

test("Gemini quota errors are logged without exposing the API key", async () => {
  const apiKey = "test-secret-key";
  const service = createAiService({
    env: { GEMINI_API_KEY: apiKey },
    createModel: () => ({
      generateContent: async () => {
        throw Object.assign(new Error(`${apiKey} quota exceeded`), { status: 429 });
      },
    }),
  });
  const delivery = {
    runs: 0,
    wickets: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    isLegalDelivery: true,
    eventType: "dot",
  };
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(" "));

  try {
    assert.equal(await service.generateBallCommentary(delivery), factualBallCommentary(delivery));
  } finally {
    console.error = originalError;
  }

  assert.match(logged.join(" "), /quota\/rate-limit response.*HTTP 429/);
  assert.doesNotMatch(logged.join(" "), new RegExp(apiKey));
});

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
  assert.match(factualBallCommentary(delivery), /4 batter runs/);
});

test("factual commentary describes stored extras and does not invent a fixed extra", () => {
  assert.equal(
    factualBallCommentary({
      runs: 0,
      wickets: 0,
      extrasWides: 2,
      extrasNoBalls: 0,
      eventType: "wide",
    }),
    "Wide delivery; 0 batter runs and 2 extra runs recorded.",
  );
});

test("chat moderation has a documented local safety fallback", async () => {
  delete process.env.GEMINI_API_KEY;
  const blocked = await moderateChat("You are a stupid idiot");
  assert.equal(blocked.approved, false);
  const allowed = await moderateChat("Great cover drive!");
  assert.equal(allowed.approved, true);
});

test("chat moderation uses the local fallback after Gemini returns HTTP 429", async () => {
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key" },
    createModel: () => ({
      generateContent: async () => {
        throw Object.assign(new Error("quota exceeded"), { status: 429 });
      },
    }),
  });
  assert.equal((await service.moderateChat("You are a fucking idiot")).approved, false);
  assert.equal((await service.moderateChat("Great cover drive!")).approved, true);
});

test("chat moderation falls back promptly when Gemini times out", async () => {
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key", GEMINI_TIMEOUT_MS: "500" },
    createModel: () => ({ generateContent: () => new Promise(() => {}) }),
  });
  const started = Date.now();
  assert.equal((await service.moderateChat("Great cover drive!")).approved, true);
  assert.ok(Date.now() - started < 1000);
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

test("Ask the Match never returns unverified Gemini output and answers immediately", async () => {
  let releaseProvider;
  const providerGate = new Promise((resolve) => {
    releaseProvider = resolve;
  });
  const service = createAiService({
    env: { GEMINI_API_KEY: "test-key" },
    createModel: () => ({ generateContent: () => providerGate }),
  });
  const started = Date.now();
  const answer = await service.answerGroundedQuestion("What is the score?", {
    matchId: "demo",
    score: 145,
    answer: "The verified database score is 145/3 in 17.2 overs.",
  });

  assert.equal(answer, "The verified database score is 145/3 in 17.2 overs.");
  assert.ok(Date.now() - started < 100);
  releaseProvider({ text: "Invented score: 900/0." });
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
    const storedDelivery = stored.find((ball) => ball.seq === delivery.seq);
    assert.ok(storedDelivery);
    assert.equal(
      storedDelivery.commentary,
      factualBallCommentary({
        ...storedDelivery,
        extrasWides: storedDelivery.extras.wides,
        extrasNoBalls: storedDelivery.extras.noBalls,
      }),
    );

    const commentary = await generateBallCommentary(delivery);
    assert.ok(typeof commentary === "string" && commentary.length > 0);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalTimeout === undefined) delete process.env.GEMINI_TIMEOUT_MS;
    else process.env.GEMINI_TIMEOUT_MS = originalTimeout;
  }
});
