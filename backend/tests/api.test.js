import test from "node:test";
import assert from "node:assert/strict";

const base = process.env.API_BASE_URL || "http://localhost:5001";

async function request(path, options = {}) {
  const response = await fetch(base + path, options);
  const body = await response.json();
  return { response, body };
}

test("health contract", async () => {
  const { response, body } = await request("/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(body, { status: "ok" });
});

test("signup, login, protected chat, and balls contract", async () => {
  const email = `test-${Date.now()}@example.com`;
  const signup = await request("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123", name: "Test Fan" }),
  });
  assert.equal(signup.response.status, 201);
  assert.equal(signup.body.user.role, "FAN");
  assert.equal("passwordHash" in signup.body.user, false);

  const login = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123" }),
  });
  assert.equal(login.response.status, 200);

  const balls = await request("/api/matches/demo/balls?since=0");
  assert.equal(balls.response.status, 200);
  assert.ok(Array.isArray(balls.body.balls));

  const ask = await request("/api/matches/demo/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "What is the current score?" }),
  });
  assert.equal(ask.response.status, 200);
  assert.equal(typeof ask.body.answer, "string");

  const chat = await request("/api/matches/demo/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.body.token}`,
    },
    body: JSON.stringify({ text: "What a brilliant shot!" }),
  });
  assert.equal(chat.response.status, 201);
});

test("duplicate signup and invalid credentials", async () => {
  const email = `duplicate-${Date.now()}@example.com`;
  const signupOptions = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123", name: "Duplicate Fan" }),
  };
  const first = await request("/api/auth/signup", signupOptions);
  assert.equal(first.response.status, 201);
  const duplicate = await request("/api/auth/signup", signupOptions);
  assert.equal(duplicate.response.status, 409);

  const badLogin = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "wrong-password" }),
  });
  assert.equal(badLogin.response.status, 401);
});

test("fan cannot access admin simulation and predictions validate contracts", async () => {
  const email = `role-${Date.now()}@example.com`;
  const signup = await request("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123", name: "Role Fan" }),
  });
  const token = signup.body.token;

  const unauthorized = await request("/api/matches/demo/simulate", {
    method: "POST",
  });
  assert.equal(unauthorized.response.status, 401);

  const fanForbidden = await request("/api/matches/demo/simulate", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(fanForbidden.response.status, 403);

  const invalidPrediction = await request("/api/matches/demo/predictions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: 1, over: 1, bucket: "5-10" }),
  });
  assert.equal(invalidPrediction.response.status, 400);

  const leaderboard = await request("/api/matches/demo/leaderboard");
  assert.equal(leaderboard.response.status, 200);
  assert.ok(Array.isArray(leaderboard.body.leaderboard));
});

test("chat moderation, rate limiting, and ask grounding contracts", async () => {
  const email = `chat-${Date.now()}@example.com`;
  const signup = await request("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123", name: "Chat Fan" }),
  });
  const token = signup.body.token;

  const moderated = await request("/api/matches/demo/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "You are a stupid idiot" }),
  });
  assert.equal(moderated.response.status, 422);

  for (let index = 0; index < 5; index += 1) {
    const chat = await request("/api/matches/demo/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: `Live match update ${index}` }),
    });
    assert.equal(chat.response.status, 201);
  }
  const limited = await request("/api/matches/demo/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "One more message" }),
  });
  assert.equal(limited.response.status, 429);

  const currentMatches = await request("/api/matches");
  const currentMatch = currentMatches.body.matches.find((match) => match.id === "demo");
  const score = await request("/api/matches/demo/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "What is the current score?" }),
  });
  assert.equal(score.response.status, 200);
  assert.equal(
    score.body.answer,
    `The verified database score is ${currentMatch.homeScore}/${currentMatch.homeWickets} in ${currentMatch.homeOvers} overs.`,
  );

  const unsupported = await request("/api/matches/demo/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "How many sixes were hit?" }),
  });
  assert.equal(unsupported.response.status, 200);
  assert.match(unsupported.body.answer, /database does not contain enough information/i);
});

test("prediction duplicate and late-lock contracts", async () => {
  const email = `prediction-${Date.now()}@example.com`;
  const signup = await request("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123", name: "Prediction Fan" }),
  });
  const token = signup.body.token;
  const matches = await request("/api/matches");
  const match = matches.body.matches.find((item) => item.id === "demo");
  const [completed] = String(match.homeOvers).split(".");
  const nextOver = Number(completed) + 1;

  const prediction = await request("/api/matches/demo/predictions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: match.currentInnings, over: nextOver, bucket: "6-10" }),
  });
  assert.equal(prediction.response.status, 201);

  const duplicate = await request("/api/matches/demo/predictions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: match.currentInnings, over: nextOver, bucket: "11+" }),
  });
  assert.equal(duplicate.response.status, 409);

  const late = await request("/api/matches/demo/predictions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: match.currentInnings, over: 1, bucket: "0-5" }),
  });
  assert.equal(late.response.status, 423);

  const balls = await request("/api/matches/demo/balls?since=0");
  assert.equal(balls.response.status, 200);
  if (balls.body.balls.length > 0) {
    const last = balls.body.balls[balls.body.balls.length - 1];
    assert.ok(last.seq > 0);
  }
});
