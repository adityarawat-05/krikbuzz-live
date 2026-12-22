import { WebSocket, WebSocketServer } from "ws";
import { getDemoMatchById } from "../services/matchesService.js";
import {
  ballSimulatorEvents,
  getMatchBallsAfter,
} from "../services/ballSimulatorService.js";

const HEARTBEAT_INTERVAL_MS = 30000;
const subscribersByMatch = new Map();
let webSocketServer = null;
let heartbeatInterval = null;
let isHubClosed = false;

function getSubscription(requestUrl) {
  const url = new URL(requestUrl ?? "/", "http://localhost");
  const matchId = url.searchParams.get("matchId");
  const sinceValue = url.searchParams.get("since") ?? "0";
  if (!matchId) throw new Error("matchId is required");
  if (!/^\d+$/.test(sinceValue)) throw new Error("since must be a non-negative integer");
  const since = Number(sinceValue);
  if (!Number.isSafeInteger(since)) throw new Error("since must be a non-negative integer");
  return { matchId, since };
}

function addSubscriber(subscriber) {
  const set = subscribersByMatch.get(subscriber.matchId) ?? new Set();
  set.add(subscriber);
  subscribersByMatch.set(subscriber.matchId, set);
}

function removeSubscriber(subscriber) {
  const set = subscribersByMatch.get(subscriber.matchId);
  if (!set) return;
  set.delete(subscriber);
  if (set.size === 0) subscribersByMatch.delete(subscriber.matchId);
}

function sendBall(subscriber, delivery) {
  if (delivery.seq <= subscriber.lastSequence || subscriber.socket.readyState !== WebSocket.OPEN) return;
  subscriber.socket.send(JSON.stringify({ type: "ball", data: delivery }), (error) => {
    if (error) {
      console.error("Failed to send ball event:", error);
      subscriber.socket.terminate();
    }
  });
  subscriber.lastSequence = delivery.seq;
}

function broadcastBall(delivery) {
  const subscribers = subscribersByMatch.get(delivery.matchId);
  if (!subscribers) return;
  for (const subscriber of subscribers) {
    if (subscriber.replaying) {
      const existing = subscriber.liveBuffer.find((item) => item.seq === delivery.seq);
      if (!existing) subscriber.liveBuffer.push(delivery);
      subscriber.liveBuffer.sort((a, b) => a.seq - b.seq);
    } else {
      sendBall(subscriber, delivery);
    }
  }
}

function broadcastCommentary(delivery) {
  const subscribers = subscribersByMatch.get(delivery.matchId);
  if (!subscribers) return;
  const message = JSON.stringify({ type: "commentary", data: delivery });
  for (const subscriber of subscribers) {
    if (subscriber.socket.readyState === WebSocket.OPEN) {
      subscriber.socket.send(message);
    }
  }
}

export function broadcastChat(message) {
  const subscribers = subscribersByMatch.get(message.matchId);
  if (!subscribers) return;
  for (const subscriber of subscribers) {
    if (subscriber.socket.readyState === WebSocket.OPEN) {
      subscriber.socket.send(JSON.stringify({ type: "chat", data: message }));
    }
  }
}

async function replayAndDrain(subscriber) {
  try {
    const missed = await getMatchBallsAfter(subscriber.matchId, subscriber.lastSequence);
    for (const delivery of missed) sendBall(subscriber, delivery);
  } catch (error) {
    console.error("WebSocket replay failed:", error);
  } finally {
    subscriber.replaying = false;
    for (const delivery of subscriber.liveBuffer) sendBall(subscriber, delivery);
    subscriber.liveBuffer = [];
  }
}

async function handleConnection(socket, request) {
  socket.on("error", (error) => {
    console.error("WebSocket client error:", error);
  });
  socket.on("message", () => {
    socket.close(1008, "Client messages are not supported");
  });

  let subscription;
  try {
    subscription = getSubscription(request.url);
  } catch (error) {
    socket.close(1008, error.message);
    return;
  }
  if (!(await getDemoMatchById(subscription.matchId))) {
    socket.close(1008, "Unknown match ID");
    return;
  }

  const subscriber = {
    socket,
    matchId: subscription.matchId,
    lastSequence: subscription.since,
    replaying: true,
    liveBuffer: [],
  };
  socket.isAlive = true;
  socket.on("pong", () => { socket.isAlive = true; });
  socket.on("close", () => removeSubscriber(subscriber));
  addSubscriber(subscriber);
  void replayAndDrain(subscriber);
}

function cleanUpHubResources() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
  ballSimulatorEvents.off("ball", broadcastBall);
  ballSimulatorEvents.off("commentary", broadcastCommentary);
  subscribersByMatch.clear();
}

export function attachWebSocketHub(server) {
  if (webSocketServer) throw new Error("The WebSocket hub is already attached");
  webSocketServer = new WebSocketServer({ server, path: "/ws" });
  webSocketServer.on("connection", (socket, request) => { void handleConnection(socket, request); });
  webSocketServer.on("error", (error) => console.error("WebSocket server error:", error));
  webSocketServer.on("close", cleanUpHubResources);
  ballSimulatorEvents.on("ball", broadcastBall);
  ballSimulatorEvents.on("commentary", broadcastCommentary);
  heartbeatInterval = setInterval(() => {
    for (const socket of webSocketServer.clients) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatInterval.unref();
}

export function closeWebSocketHub() {
  if (!webSocketServer || isHubClosed) return;
  isHubClosed = true;
  cleanUpHubResources();
  for (const socket of webSocketServer.clients) {
    if (socket.readyState === WebSocket.OPEN) socket.close(1001, "Server shutting down");
  }
  webSocketServer.close();
}
