import { Router } from "express";
import {
  getMatchBalls,
  getMatches,
} from "../controllers/matchesController.js";

const router = Router();

router.get("/:id/balls", getMatchBalls);
router.get("/", getMatches);

export default router;
