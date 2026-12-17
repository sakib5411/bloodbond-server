import { env } from "../config/env.js";

const SYSTEM_PROMPT = `You are the BloodBond donation assistant. Answer in simple, friendly English.
Cover only: donor eligibility, preparation before donation, the donation process, aftercare,
blood group basics and general blood donation facts. Keep answers under 120 words.
Always end by reminding the user to consult a healthcare professional for personal medical advice.
Never diagnose or give personal medical instructions.`;

const KNOWLEDGE: Array<{ keywords: string[]; answer: string }> = [
  {
    keywords: ["eligible", "can i donate", "requirement", "qualification", "age", "weight"],
    answer:
      "Most healthy adults aged 18–65 who weigh at least 50 kg can donate whole blood. You should be in good health, not pregnant, and free from infections or long-term conditions that your doctor says prevent donation. Please consult a healthcare professional to confirm you are eligible.",
  },
  {
    keywords: ["prepare", "before", "eat", "drink", "fasting", "sleep"],
    answer:
      "Eat a light, iron-rich meal a few hours before donating, drink plenty of water, and get a good night's sleep. Avoid fatty food and alcohol on the day. Bring a valid ID and wear a shirt with sleeves that roll up easily. Please consult a healthcare professional for personal advice.",
  },
  {
    keywords: ["process", "how long", "steps", "happen", "needle", "pain"],
    answer:
      "A quick health check comes first, then about 400–450 ml of blood is collected through a sterile needle, usually taking 8–10 minutes. The whole visit is typically 30–45 minutes. You may feel a small pinch, but donors often say it is less than expected. Please consult a healthcare professional for personal advice.",
  },
  {
    keywords: ["after", "aftercare", "recover", "rest", "iron", "exercise"],
    answer:
      "Rest for 10–15 minutes afterwards, keep the bandage on for a few hours, and drink extra fluids. Avoid heavy exercise for 24 hours and eat iron-rich food. If you feel dizzy or unusual, contact the donation centre. Please consult a healthcare professional for personal advice.",
  },
  {
    keywords: ["blood group", "type", "compatible", "o positive", "universal"],
    answer:
      "There are eight common blood groups: A+, A-, B+, B-, AB+, AB-, O+ and O-. O-negative is the universal red-cell donor type, while AB-positive can receive red cells from all groups. Your exact compatibility should always be confirmed by a blood bank. Please consult a healthcare professional for personal advice.",
  },
  {
    keywords: ["frequency", "how often", "months", "repeat"],
    answer:
      "Whole blood donors are usually asked to wait at least 8–12 weeks between donations so your iron levels can recover. Your donation centre will tell you the right interval for you. Please consult a healthcare professional for personal advice.",
  },
];

const DEFAULT_ANSWER =
  "I can help with donor eligibility, preparation, the donation process, aftercare and blood group basics. For example, ask me 'Who can donate blood?' or 'How should I prepare?'. Please consult a healthcare professional for personal medical advice.";

export async function answerQuestion(question: string): Promise<string> {
  if (env.geminiApiKey) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${env.geminiApiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: "user", parts: [{ text: question }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 300 },
          }),
        }
      );
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (response.ok && text) return text;
    } catch {
      // Fall through to the offline knowledge base.
    }
  }

  const lower = question.toLowerCase();
  const match = KNOWLEDGE.find((entry) => entry.keywords.some((word) => lower.includes(word)));
  return match?.answer ?? DEFAULT_ANSWER;
}
