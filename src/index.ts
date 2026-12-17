import "./types/express.js";
import { createApp } from "./app.js";
import { closeDatabase } from "./config/db.js";
import { env } from "./config/env.js";

const app = createApp();

/** Vercel zero-config Express: the default export must be the Express app. */
export default app;

/** Local development / production Node entry point. */
async function main(): Promise<void> {
  const server = app.listen(env.port, () => {
    console.log(`🚀 BloodBond API listening on http://localhost:${env.port}`);
  });

  const shutdown = (signal: string): void => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    server.close(() => {
      void closeDatabase().then(() => process.exit(0));
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

if (!process.env.VERCEL) {
  main().catch((error) => {
    console.error("❌ Failed to start the server:", error);
    process.exit(1);
  });
}
