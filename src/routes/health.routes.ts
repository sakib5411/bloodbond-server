import { Router } from "express";
import { configProblems, env } from "../config/env.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({
    success: true,
    status: configProblems.length ? "misconfigured" : "ok",
    message: "🩸 BloodBond API is alive and kicking",
    problems: configProblems,
    clientUrl: env.clientUrl,
    betterAuthUrl: env.betterAuthUrl,
    uptime: Math.round(process.uptime()),
    time: new Date().toISOString(),
  });
});
