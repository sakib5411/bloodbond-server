import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { usersCollection } from "../db/collections.js";
import { USER_ROLES, type UserRole } from "../types/models.js";
import { HttpError } from "./error.js";

const jwks = createRemoteJWKSet(new URL(`${env.betterAuthUrl}/api/auth/jwks`));

function readBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

/**
 * Verifies the BetterAuth-issued JWT from the Authorization header, then reads
 * the freshest role/status from MongoDB so a blocked user loses access at once.
 */
export async function verifyToken(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = readBearerToken(req);
  if (!token) throw new HttpError(401, "Unauthorized: missing bearer token");

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: env.betterAuthUrl,
      audience: env.clientUrl,
    });
    if (!payload.sub || typeof payload.email !== "string") {
      throw new Error("Token is missing required claims");
    }

    const dbUser = await usersCollection().findOne({ email: payload.email });
    if (!dbUser) throw new HttpError(401, "Account no longer exists");
    if (dbUser.status === "blocked") {
      throw new HttpError(403, "Your account has been blocked by an administrator");
    }

    const role: UserRole = USER_ROLES.includes(dbUser.role) ? dbUser.role : "donor";
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : dbUser.name,
      role,
    };
    next();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(401, "Unauthorized: invalid or expired token");
  }
}

/** Allows only the given roles. Must run after verifyToken. */
export function verifyRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new HttpError(401, "Unauthorized");
    if (!roles.includes(req.user.role)) {
      throw new HttpError(403, "Forbidden: you do not have permission for this action");
    }
    next();
  };
}

export const verifyDonor = verifyRole("donor");
export const verifyVolunteer = verifyRole("volunteer");
export const verifyAdmin = verifyRole("admin");
export const verifyStaff = verifyRole("admin", "volunteer");
