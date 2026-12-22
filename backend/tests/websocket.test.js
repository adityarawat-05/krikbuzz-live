import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";

const apiBase = process.env.API_BASE_URL || "http://localhost:5001";
const base = process.env.WS_BASE_URL || "ws://localhost:5001/ws?matchId=demo";

function connect(since = 0) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base}&since=${since}`);
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

function waitForBall(socket, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a ball event"));
    }, timeoutMs);
    function cleanup() {
      clearTimeout(timer);
      socket.off("message", onMessage);
    }

    function onMessage(raw) {
      const message = JSON.parse(raw.toString());
      if (message.type !== "ball") return;
      cleanup();
      resolve({ message, receivedAt: process.hrtime.bigint() });
    }
    socket.on("message", onMessage);
  });
}

function waitForBallAfter(socket, baseline, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error(`Timed out waiting for live ball after sequence ${baseline}`));
    }, timeoutMs);
    function onMessage(raw) {
      const message = JSON.parse(raw.toString());
      if (message.type !== "ball" || message.data.seq <= baseline) return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve({ message, receivedAt: process.hrtime.bigint() });
    }
    socket.on("message", onMessage);
  });
}

test("50 simultaneous clients receive ordered ball fan-out", async () => {
  const history = await fetch(`${apiBase}/api/matches/demo/balls?since=0`).then((response) => response.json());
  const baseline = history.balls.at(-1)?.seq ?? 0;
  const sockets = await Promise.all(
    Array.from({ length: 50 }, () => connect(baseline)),
  );
  const start = process.hrtime.bigint();
  const deliveries = await Promise.all(
    sockets.map((socket) => waitForBallAfter(socket, baseline)),
  );
  const maxLatencyMs = deliveries.reduce((maximum, delivery) => {
    const latency = Number(delivery.receivedAt - start) / 1_000_000;
    return Math.max(maximum, latency);
  }, 0);

  const sequences = deliveries.map(({ message }) => message.data.seq);
  assert.ok(sequences.every((sequence) => Number.isSafeInteger(sequence)));
  assert.ok(sequences.every((sequence) => sequence > baseline));
  const liveDelivery = deliveries[0].message.data;
  assert.equal(typeof liveDelivery.commentary, "string");
  assert.equal(typeof liveDelivery.commentaryGenerated, "boolean");
  const storedDelivery = await fetch(
    `${apiBase}/api/matches/demo/balls?since=${liveDelivery.seq - 1}`,
  ).then((response) => response.json());
  const persistedLiveDelivery = storedDelivery.balls.find((ball) => ball.seq === liveDelivery.seq);
  assert.ok(persistedLiveDelivery);
  assert.equal(typeof persistedLiveDelivery.commentary, "string");
  assert.equal(typeof persistedLiveDelivery.commentaryGenerated, "boolean");
  assert.ok(maxLatencyMs < 5000, `maximum measured latency was ${maxLatencyMs.toFixed(2)}ms`);
  for (const socket of sockets) socket.close();
});

test("reconnecting client receives replay and continues with live events", async () => {
  const initial = await connect();
  const initialDelivery = await waitForBall(initial);
  const latestSequence = initialDelivery.message.data.seq;
  initial.close();

  await new Promise((resolve) => setTimeout(resolve, 6500));

  const reconnected = await connect(latestSequence);
  const replayDeliveries = [];
  const replayDone = new Promise((resolve) => {
    const seen = new Set();
    function onMessage(raw) {
      const message = JSON.parse(raw.toString());
      if (message.type !== "ball") return;
      if (seen.has(message.data.seq)) return;
      seen.add(message.data.seq);
      replayDeliveries.push(message.data.seq);
      if (message.data.seq > latestSequence + 1) {
        reconnected.off("message", onMessage);
        resolve();
      }
    }
    reconnected.on("message", onMessage);
  });

  await replayDone;
  const allSequences = [...replayDeliveries].sort((a, b) => a - b);
  assert.deepEqual(replayDeliveries, allSequences);
  assert.ok(replayDeliveries.every((sequence) => sequence > latestSequence));
  reconnected.close();
});
