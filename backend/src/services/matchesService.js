const demoMatches = [
  {
    id: "demo",
    status: "live",
    format: "T20",
    homeTeam: "India",
    awayTeam: "Australia",
    homeScore: 145,
    homeWickets: 3,
    homeOvers: "17.2",
    awayScore: 184,
    awayWickets: 6,
    awayOvers: "20.0",
    currentInnings: 2,
    venue: "Melbourne Cricket Ground",
  },
];

export function getDemoMatches() {
  return demoMatches;
}

export function getDemoMatchById(matchId) {
  return demoMatches.find((match) => match.id === matchId) ?? null;
}
