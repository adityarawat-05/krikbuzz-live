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

  if (!matchId) {
    throw new Error("matchId is required");
  }

  if (!/^\d+$/.test(sinceValue)) {
    throw new Error("since must be a non-negative integer");
  }

  const since = Number(sinceValue);
  if (!Number.isSafeInteger(since)) {
    throw new Error("since must be a non-negative integer");
  }

  return { matchId, since };
}

function addSubscriber(subscriber) {
  const subscribers = subscribersByMatch.get(subscriber.matchId) ?? new Set();
  subscribers.add(subscriber);
  subscribersByMatch.set(subscriber.matchId, subscribers);
}

function removeSubscriber(subscriber) {
  const subscribers = subscribersByMatch.get(subscriber.matchId);
  if (!subscribers) {
    return;
  }

  subscribers.delete(subscriber);
  if (subscribers.size === 0) {
    subscribersByMatch.delete(subscriber.matchId);
  }
}

function sendBall(subscriber, delivery) {
  if (
    delivery.seq <= subscriber.lastSequence ||
    subscriber.socket.readyState !== WebSocket.OPEN
  ) {
    return;
  }

  try {
    subscriber.socket.send(
      JSON.stringify({ type: "ball", data: delivery }),
      (error) => {
        if (error) {
          console.error("Failed to send a ball event:", error);
          subscriber.socket.terminate();
        }
      },
    );
    subscriber.lastSequence = delivery.seq;
  } catch (error) {
    console.error("Failed to send a ball event:", error);
    subscriber.socket.terminate();
  }
}

function broadcastBall(delivery) {
  const subscribers = subscribersByMatch.get(delivery.matchId);
  if (!subscribers) {
    return;
  }

  for (const subscriber of subscribers) {
    sendBall(subscriber, delivery);
  }
}

function handleClientMessage(socket, message, isBinary) {
  if (isBinary) {
    socket.close(1003, "Binary messages are not supported");
    return;
  }

  try {
    JSON.parse(message.toString());
  } catch {
    socket.close(1007, "Malformed JSON message");
    return;
  }

  socket.close(1008, "Client messages are not supported");
}

function handleConnection(socket, request) {
  socket.on("error", (error) => {
    console.error("WebSocket client error:", error);
    socket.terminate();
  });
  socket.on("message", (message, isBinary) => {
    handleClientMessage(socket, message, isBinary);
  });

  let subscription;
  try {
    subscription = getSubscription(request.url);
  } catch (error) {
    socket.close(1008, error.message);
    return;
  }

  if (!getDemoMatchById(subscription.matchId)) {
    socket.close(1008, "Unknown match ID");
    return;
  }

  const subscriber = {
    socket,
    matchId: subscription.matchId,
    lastSequence: subscription.since,
  };

  socket.isAlive = true;
  socket.on("pong", () => {
    socket.isAlive = true;
  });
  socket.on("close", () => {
    removeSubscriber(subscriber);
  });

  addSubscriber(subscriber);

  for (const delivery of getMatchBallsAfter(subscriber.matchId, subscription.since)) {
    sendBall(subscriber, delivery);
  }
}

function cleanUpHubResources() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }

  ballSimulatorEvents.off("ball", broadcastBall);
  subscribersByMatch.clear();
}

export function attachWebSocketHub(server) {
  if (webSocketServer) {
    throw new Error("The WebSocket hub is already attached");
  }

  webSocketServer = new WebSocketServer({ server, path: "/ws" });
  webSocketServer.on("connection", handleConnection);
  webSocketServer.on("error", (error) => {
    console.error("WebSocket server error:", error);
  });
  webSocketServer.on("close", cleanUpHubResources);

  ballSimulatorEvents.on("ball", broadcastBall);

  heartbeatInterval = setInterval(() => {
    for (const socket of webSocketServer.clients) {
      if (socket.readyState !== WebSocket.OPEN) {
        continue;
      }

      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }

      socket.isAlive = false;
      try {
        socket.ping();
      } catch (error) {
        console.error("Failed to ping a WebSocket client:", error);
        socket.terminate();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatInterval.unref();
}

export function closeWebSocketHub() {
  if (!webSocketServer || isHubClosed) {
    return;
  }

  isHubClosed = true;
  cleanUpHubResources();

  for (const socket of webSocketServer.clients) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.close(1001, "Server shutting down");
    } else {
      socket.terminate();
    }
  }

  webSocketServer.close();
}
