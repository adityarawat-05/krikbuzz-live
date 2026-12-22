import { Router } from "express";
import {
  getMatchBalls,
  getMatches,
  askMatch,
  getChat,
  getLeaderboard,
  postChat,
  simulateMatch,
  submitPrediction,
} from "../controllers/matchesController.js";
import { authenticate, requireAdmin } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/:id/balls", getMatchBalls);
router.get("/", getMatches);
router.post("/:id/predictions", authenticate, submitPrediction);
router.get("/:id/leaderboard", getLeaderboard);
router.post("/:id/chat", authenticate, postChat);
router.get("/:id/chat", getChat);
router.post("/:id/ask", askMatch);
router.post("/:id/simulate", authenticate, requireAdmin, simulateMatch);

export default router;
