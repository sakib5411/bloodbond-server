// Vercel zero-config entry point: the default export must be the Express app.
import app from "../src/index.js";

// vercel.json rewrites every path to /api. Restore the real path from Vercel's
// header so Express routes (/api/health, /api/auth/*, /api/donations, ...)
// receive the URL the browser actually requested.
app.use((req, _res, next) => {
  const original = req.headers["x-vercel-original-url"];
  if (typeof original === "string") {
    try {
      const url = new URL(original);
      req.url = `${url.pathname}${url.search}`;
    } catch {
      // Ignore malformed headers and keep Vercel's path.
    }
  }
  next();
});

export default app;
