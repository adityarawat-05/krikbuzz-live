import test from "node:test";
import assert from "node:assert/strict";

const base = "http://localhost:5001";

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
