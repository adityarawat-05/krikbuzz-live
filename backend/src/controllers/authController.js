import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../services/prismaService.js";
import { getJwtSecret } from "../middleware/authMiddleware.js";

const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(72),
  name: z.string().trim().min(1).max(100).optional(),
});

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, name: user.name },
    getJwtSecret(),
    { expiresIn: "7d" },
  );
}

export async function signup(request, response) {
  const parsed = credentialsSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ success: false, message: "Invalid signup data", errors: parsed.error.flatten() });
  }
  const { email, password, name } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) return response.status(409).json({ success: false, message: "Email already registered" });
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email: normalizedEmail, passwordHash, name: name || normalizedEmail.split("@")[0], role: "FAN" },
  });
  return response.status(201).json({ token: signToken(user), user: publicUser(user) });
}

export async function login(request, response) {
  const parsed = credentialsSchema.pick({ email: true, password: true }).safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ success: false, message: "Invalid login data" });
  }
  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return response.status(401).json({ success: false, message: "Invalid email or password" });
  }
  return response.json({ token: signToken(user), user: publicUser(user) });
}
