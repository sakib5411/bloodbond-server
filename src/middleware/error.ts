import type { NextFunction, Request, Response } from "express";

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ success: false, message: "Endpoint not found" });
}

/** Converts thrown errors into the same { success, message } envelope as routes. */
export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return;

  if (error instanceof HttpError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }

  // Zod validation errors arrive as `ZodError` with a `issues` array.
  const issues = (error as { issues?: Array<{ message?: string }> })?.issues;
  if (Array.isArray(issues) && issues.length) {
    res.status(400).json({
      success: false,
      message: issues.map((issue) => issue.message ?? "Invalid value").join("; "),
    });
    return;
  }

  console.error("❌ Unhandled API error:", error);
  res.status(500).json({ success: false, message: "Something went wrong on the server" });
}
