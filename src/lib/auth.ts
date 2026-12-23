import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { jwt } from "better-auth/plugins";
import { getDb } from "../config/db.js";
import { env } from "../config/env.js";
import { HttpError } from "../middleware/error.js";

function createAuth() {
  return betterAuth({
    appName: "BloodBond",
    secret: env.betterAuthSecret,
    baseURL: env.betterAuthUrl,
    basePath: "/api/auth",
    trustedOrigins: [...env.clientUrls, env.betterAuthUrl],

    // BetterAuth owns users/sessions/accounts/verifications in MongoDB.
    database: mongodbAdapter(getDb(), { usePlural: true }),

    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "donor", input: false },
        status: { type: "string", required: false, defaultValue: "active", input: false },
        bloodGroup: { type: "string", required: false, defaultValue: "O+", input: true },
        district: { type: "string", required: false, defaultValue: "", input: true },
        upazila: { type: "string", required: false, defaultValue: "", input: true },
      },
    },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      autoSignIn: true,
    },

    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },

    advanced: {
      defaultCookieAttributes: {
        sameSite: env.isProduction ? "none" : "lax",
        secure: env.isProduction,
      },
    },

    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // Self-registration can never create an admin or volunteer.
            return {
              data: {
                ...user,
                role: "donor",
                status: "active",
                bloodGroup: (user as Record<string, unknown>).bloodGroup ?? "O+",
                district: (user as Record<string, unknown>).district ?? "",
                upazila: (user as Record<string, unknown>).upazila ?? "",
              },
            };
          },
        },
      },
    },

    plugins: [
      jwt({
        jwt: {
          issuer: env.betterAuthUrl,
          audience: env.clientUrl,
          expirationTime: "7d",
          definePayload: ({ user }) => ({
            email: user.email,
            name: user.name,
            role: (user as Record<string, unknown>).role ?? "donor",
          }),
        },
      }),
    ],
  });
}

let instance: ReturnType<typeof createAuth> | null = null;

/** Lazy: created after the DB-ready middleware has connected MongoDB. */
export function getAuth(): ReturnType<typeof createAuth> {
  if (!env.betterAuthSecret) {
    throw new HttpError(503, "BETTER_AUTH_SECRET is not configured on the server");
  }
  if (!instance) instance = createAuth();
  return instance;
}
