import type { UserRole } from "./models.js";

declare global {
  namespace Express {
    interface Request {
      /** Populated by verifyToken() after the JWT has been verified. */
      user?: {
        id: string;
        email: string;
        name: string;
        role: UserRole;
      };
    }
  }
}

export {};
