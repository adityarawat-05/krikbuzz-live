import jwt from "jsonwebtoken";

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }
  return secret;
}

export function authenticate(request, response, next) {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return response.status(401).json({ success: false, message: "Authentication required" });
  }

  try {
    const token = authorization.slice("Bearer ".length);
    request.user = jwt.verify(token, getJwtSecret());
    return next();
  } catch {
    return response.status(401).json({ success: false, message: "Invalid or expired token" });
  }
}

export function requireAdmin(request, response, next) {
  if (request.user?.role !== "ADMIN") {
    return response.status(403).json({ success: false, message: "Admin access required" });
  }
  return next();
}
