const PRIORITY = {
  moderation: 0,
  ask: 1,
  commentary: 2,
};

export class GeminiCommentarySupersededError extends Error {
  constructor() {
    super("Pending Gemini commentary was superseded by a newer delivery");
    this.name = "GeminiCommentarySupersededError";
  }
}

export function createGeminiRequestQueue({
  rpmLimit = 4,
  windowMs = 60_000,
  now = Date.now,
  schedule = setTimeout,
} = {}) {
  if (!Number.isSafeInteger(rpmLimit) || rpmLimit < 1) {
    throw new RangeError("Gemini RPM limit must be a positive safe integer");
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new RangeError("Gemini request window must be a positive safe integer");
  }

  const requestStarts = [];
  const pending = [];
  let active = false;
  let timer = null;
  let sequence = 0;

  function pump() {
    if (active || timer || pending.length === 0) return;

    const currentTime = now();
    while (requestStarts.length && currentTime - requestStarts[0] >= windowMs) {
      requestStarts.shift();
    }

    if (requestStarts.length >= rpmLimit) {
      timer = schedule(() => {
        timer = null;
        pump();
      }, Math.max(1, requestStarts[0] + windowMs - currentTime));
      return;
    }

    pending.sort((a, b) => PRIORITY[a.priority] - PRIORITY[b.priority] || a.sequence - b.sequence);
    const request = pending.shift();
    if (request.waitTimer) clearTimeout(request.waitTimer);
    requestStarts.push(currentTime);
    active = true;

    Promise.resolve()
      .then(request.operation)
      .then(request.resolve, request.reject)
      .finally(() => {
        active = false;
        pump();
      });
  }

  function enqueue(operation, priority, { maxWaitMs } = {}) {
    if (typeof operation !== "function") {
      throw new TypeError("Gemini request operation must be a function");
    }
    if (!Object.hasOwn(PRIORITY, priority)) {
      throw new TypeError(`Unknown Gemini request priority: ${priority}`);
    }
    if (maxWaitMs !== undefined && (!Number.isSafeInteger(maxWaitMs) || maxWaitMs < 1)) {
      throw new RangeError("Gemini queue wait must be a positive safe integer");
    }

    if (priority === "commentary") {
      const pendingCommentaryIndex = pending.findIndex((request) => request.priority === "commentary");
      if (pendingCommentaryIndex !== -1) {
        const [superseded] = pending.splice(pendingCommentaryIndex, 1);
        if (superseded.waitTimer) clearTimeout(superseded.waitTimer);
        superseded.reject(new GeminiCommentarySupersededError());
      }
    }

    const promise = new Promise((resolve, reject) => {
      const request = { operation, priority, sequence: sequence++, resolve, reject, waitTimer: null };
      pending.push(request);
      if (maxWaitMs !== undefined) {
        request.waitTimer = schedule(() => {
          const index = pending.indexOf(request);
          if (index === -1) return;
          pending.splice(index, 1);
          request.reject(new Error("Gemini request queue wait timed out"));
          pump();
        }, maxWaitMs);
      }
    });
    pump();
    return promise;
  }

  return { enqueue };
}
