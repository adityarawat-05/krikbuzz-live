import { prisma } from "./prismaService.js";
import bcrypt from "bcryptjs";

export async function ensureDemoMatch() {
  const match = await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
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
  });
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      await prisma.user.create({
        data: {
          email,
          name: "Krikbuzz Admin",
          role: "ADMIN",
          passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12),
        },
      });
    } else if (existing.role !== "ADMIN") {
      await prisma.user.update({ where: { id: existing.id }, data: { role: "ADMIN" } });
    }
  }
  return match;
}

export async function getDemoMatches() {
  await ensureDemoMatch();
  return prisma.match.findMany({ orderBy: { createdAt: "asc" } });
}

export async function getDemoMatchById(matchId) {
  await ensureDemoMatch();
  return prisma.match.findUnique({ where: { id: matchId } });
}
