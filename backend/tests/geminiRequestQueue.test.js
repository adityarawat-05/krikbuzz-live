import test from "node:test";
import assert from "node:assert/strict";
import { createGeminiRequestQueue, GeminiCommentarySupersededError } from "../src/services/geminiRequestQueue.js";

test("Gemini request queue enforces a rolling RPM limit", async () => {
  const queue = createGeminiRequestQueue({ rpmLimit: 2, windowMs: 100 });
  const started = [];
  const begin = Date.now();
  const requests = Array.from({ length: 3 }, (_, index) => queue.enqueue(() => {
    started.push({ index, at: Date.now() });
  }, "ask"));

  await Promise.all(requests);

  assert.deepEqual(started.map(({ index }) => index), [0, 1, 2]);
  assert.ok(started[2].at - started[0].at >= 90);
  assert.ok(Date.now() - begin >= 90);
});

test("Gemini request queue prioritizes chat and Ask and replaces stale commentary", async () => {
  const queue = createGeminiRequestQueue({ rpmLimit: 10 });
  const order = [];
  let releaseActiveRequest;
  let activeRequestStarted;
  const activeRequestReady = new Promise((resolve) => {
    activeRequestStarted = resolve;
  });
  const activeRequestGate = new Promise((resolve) => {
    releaseActiveRequest = resolve;
  });

  const activeRequest = queue.enqueue(async () => {
    order.push("active");
    activeRequestStarted();
    await activeRequestGate;
  }, "ask");
  await activeRequestReady;

  const staleCommentary = queue.enqueue(() => order.push("stale commentary"), "commentary");
  const moderation = queue.enqueue(() => order.push("moderation"), "moderation");
  const ask = queue.enqueue(() => order.push("ask"), "ask");
  const latestCommentary = queue.enqueue(() => order.push("latest commentary"), "commentary");
  releaseActiveRequest();

  const staleError = await staleCommentary.catch((error) => error);
  await Promise.all([activeRequest, moderation, ask, latestCommentary]);

  assert.ok(staleError instanceof GeminiCommentarySupersededError);
  assert.deepEqual(order, ["active", "moderation", "ask", "latest commentary"]);
});

test("queued Gemini work can expire without running after its caller falls back", async () => {
  const queue = createGeminiRequestQueue({ rpmLimit: 10 });
  let releaseActiveRequest;
  let activeRequestStarted;
  const activeRequestReady = new Promise((resolve) => {
    activeRequestStarted = resolve;
  });
  const activeRequestGate = new Promise((resolve) => {
    releaseActiveRequest = resolve;
  });
  const activeRequest = queue.enqueue(async () => {
    activeRequestStarted();
    await activeRequestGate;
  }, "ask");
  await activeRequestReady;

  let expiredOperationRan = false;
  const expiredRequest = queue.enqueue(() => {
    expiredOperationRan = true;
  }, "moderation", { maxWaitMs: 20 });
  await assert.rejects(expiredRequest, /queue wait timed out/);
  releaseActiveRequest();
  await activeRequest;
  assert.equal(expiredOperationRan, false);
});
