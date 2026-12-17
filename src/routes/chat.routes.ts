import { Router } from "express";
import { answerQuestion } from "../lib/chat.js";
import { validateBody } from "../middleware/validate.js";
import { chatSchema } from "../validators/misc.schema.js";

export const chatRouter = Router();

/** Public: anyone can learn about blood donation before signing up. */
chatRouter.post("/", validateBody(chatSchema), async (req, res) => {
  const answer = await answerQuestion(req.body.message as string);
  res.json({ success: true, data: { answer } });
});
