import 'dotenv/config';
import cors from "cors";
import "dotenv/config";
import express from "express";
import matchesRouter from "./routes/matchesRoutes.js";
import authRouter from "./routes/authRoutes.js";
import { prisma } from "./services/prismaService.js";
import {
  startBallSimulator,
  stopBallSimulator,
} from "./services/ballSimulatorService.js";
import {
  attachWebSocketHub,
  closeWebSocketHub,
} from "./websocket/webSocketHub.js";

const app = express();
const PORT = process.env.PORT || 5001;

app.use(
  cors({
    origin: (origin, callback) => {
      const configuredOrigins = (process.env.FRONTEND_URLS || process.env.FRONTEND_URL || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const localOrigins = ["http://localhost:5173", "http://127.0.0.1:5173"];
      const allowedOrigins = new Set([...localOrigins, ...configuredOrigins]);
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Origin is not allowed by CORS"));
      }
    },
  }),
);
app.use(express.json());
app.use("/api/matches", matchesRouter);
app.use("/api/auth", authRouter);

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.use((error, _request, response, _next) => {
  console.error("Unhandled API error:", error);
  if (response.headersSent) return;
  return response.status(error.status || 500).json({
    success: false,
    message: error.status ? error.message : "Internal server error",
  });
});

const server = app.listen(PORT, () => {
  startBallSimulator();
  console.log(`Server running on http://localhost:${PORT}`);
});

attachWebSocketHub(server);

let isShuttingDown = false;

function shutDownServer() {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  stopBallSimulator();
  closeWebSocketHub();
  server.close(async (error) => {
    if (error) {
      console.error("Failed to close the server cleanly:", error);
      process.exitCode = 1;
    }
    await prisma.$disconnect().catch((disconnectError) => {
      console.error("Failed to disconnect Prisma:", disconnectError);
      process.exitCode = 1;
    });
  });
}

process.once("SIGINT", shutDownServer);
process.once("SIGTERM", shutDownServer);

export default app;
