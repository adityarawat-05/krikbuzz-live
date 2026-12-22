import {
  getDemoMatchById,
  getDemoMatches,
} from "../services/matchesService.js";
import { getMatchBallsAfter } from "../services/ballSimulatorService.js";

export function getMatches(_request, response) {
  try {
    const matches = getDemoMatches();

    return response.status(200).json({
      success: true,
      matches,
    });
  } catch (error) {
    console.error("Failed to retrieve matches:", error);

    return response.status(500).json({
      success: false,
      message: "Unable to retrieve matches",
    });
  }
}

export function getMatchBalls(request, response) {
  const match = getDemoMatchById(request.params.id);
  if (!match) {
    return response.status(404).json({
      success: false,
      message: "Match not found",
    });
  }

  const sinceValue = request.query.since ?? "0";
  if (typeof sinceValue !== "string" || !/^\d+$/.test(sinceValue)) {
    return response.status(400).json({
      success: false,
      message: "The since query parameter must be a non-negative integer",
    });
  }

  const since = Number(sinceValue);
  if (!Number.isSafeInteger(since)) {
    return response.status(400).json({
      success: false,
      message: "The since query parameter must be a non-negative integer",
    });
  }

  try {
    const balls = getMatchBallsAfter(match.id, since);

    return response.status(200).json({
      success: true,
      balls,
    });
  } catch (error) {
    console.error("Failed to retrieve match deliveries:", error);

    return response.status(500).json({
      success: false,
      message: "Unable to retrieve match deliveries",
    });
  }
}
