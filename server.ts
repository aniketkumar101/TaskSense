import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize Google Gen AI client
const apiKey = process.env.GEMINI_API_KEY;
const ai = new GoogleGenAI({
  apiKey: apiKey,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Helper: safe JSON parsing
function parseSafeJson(text: string, defaultValue: any) {
  try {
    const clean = text.replace(/```json|```/g, "").trim();
    return JSON.parse(clean);
  } catch (error) {
    console.error("Failed to parse JSON from AI response:", text, error);
    return defaultValue;
  }
}

// Endpoint 1: Intelligent Prioritization and Eisenhower Matrix
app.post("/api/prioritize", async (req, res) => {
  const { tasks } = req.body;

  if (!tasks || !Array.isArray(tasks) || tasks.length === 0) {
    return res.json({
      priorities: [],
      summary: "You have no pending tasks! Enjoy your free time or add a new goal to get started.",
      tips: [
        "Add some upcoming deadlines to see AI-powered prioritization.",
        "Include estimated durations to help the scheduler block out time.",
        "Specify categories to keep a balanced work-life-health schedule."
      ]
    });
  }

  const prompt = `Analyze these current tasks and prioritize them intelligently using the Eisenhower Matrix.
Assign a priority score (1-10, where 10 is absolute highest urgency/importance) to each.
Recommend an optimal starting time for each task today, considering standard working hours (9 AM to 6 PM) or evening if suitable, and provide a clear, concise reasoning for the priority.

Tasks to analyze:
${JSON.stringify(tasks, null, 2)}

Provide your response in raw JSON format matching this schema:
{
  "priorities": [
    {
      "taskId": number_or_string,
      "priorityScore": number_between_1_and_10,
      "eisenhowerQuadrant": "Q1: Urgent & Important" | "Q2: Important but Not Urgent" | "Q3: Urgent but Not Important" | "Q4: Neither",
      "recommendedTime": "HH:MM",
      "reasoning": "string"
    }
  ],
  "summary": "A friendly, conversational, and highly motivational audio-ready overview of how they should attack their day to prevent last-minute panic.",
  "tips": ["string", "string", "string"]
}`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            priorities: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  taskId: { type: Type.INTEGER },
                  priorityScore: { type: Type.INTEGER },
                  eisenhowerQuadrant: { type: Type.STRING },
                  recommendedTime: { type: Type.STRING },
                  reasoning: { type: Type.STRING }
                },
                required: ["taskId", "priorityScore", "eisenhowerQuadrant", "recommendedTime", "reasoning"]
              }
            },
            summary: { type: Type.STRING },
            tips: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            }
          },
          required: ["priorities", "summary", "tips"]
        }
      }
    });

    const result = parseSafeJson(response.text || "{}", { priorities: [], summary: "Could not prioritize tasks.", tips: [] });
    res.json(result);
  } catch (error: any) {
    console.error("Prioritization error:", error);
    res.status(500).json({ error: error.message || "An error occurred during prioritization." });
  }
});

// Endpoint 2: The Lifesaver Action Plan Builder (Breaking down a single complex task)
app.post("/api/lifesaver-plan", async (req, res) => {
  const { task } = req.body;

  if (!task) {
    return res.status(400).json({ error: "Task content is required" });
  }

  const prompt = `You are the Last-Minute Life Saver. A user is struggling to get started or finish this task:
Title: "${task.title}"
Category: "${task.category || "General"}"
Deadline: "${task.deadline || "Soon"}"
Estimated Duration: ${task.estimatedMinutes || 30} minutes
Notes: "${task.notes || "None provided"}"

Generate a highly tactical, bite-sized "Lifesaver Action Plan". Break down this task into exactly 3-5 manageable micro-milestones.
Each milestone must have a specific duration (such that the sum roughly matches the estimated minutes), a "focus directive" (the exact concrete next physical or cognitive step), and a "procrastination tip" specifically targeting mental roadblocks.

Provide your response in JSON format matching this schema:
{
  "milestones": [
    {
      "stepNumber": number,
      "title": "string",
      "durationMinutes": number,
      "focusDirective": "highly actionable statement",
      "procrastinationTip": "roadblock strategy"
    }
  ],
  "coachingNudge": "A highly empathetic yet urgent voice-style coaching nudge to conquer friction and start within the next 5 minutes."
}`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            milestones: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  stepNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  durationMinutes: { type: Type.INTEGER },
                  focusDirective: { type: Type.STRING },
                  procrastinationTip: { type: Type.STRING }
                },
                required: ["stepNumber", "title", "durationMinutes", "focusDirective", "procrastinationTip"]
              }
            },
            coachingNudge: { type: Type.STRING }
          },
          required: ["milestones", "coachingNudge"]
        }
      }
    });

    const result = parseSafeJson(response.text || "{}", { milestones: [], coachingNudge: "You can do this!" });
    res.json(result);
  } catch (error: any) {
    console.error("Action plan generation error:", error);
    res.status(500).json({ error: error.message || "An error occurred during action plan generation." });
  }
});

// Endpoint 3: Procrastination Guard (Barrier breaker)
app.post("/api/procrastination-guard", async (req, res) => {
  const { taskTitle, excuse } = req.body;

  if (!taskTitle) {
    return res.status(400).json({ error: "Task title is required" });
  }

  const prompt = `A user is trying to work on "${taskTitle}", but is blocked by this mental excuse:
"${excuse || "I just don't feel like it / I'm overwhelmed"}"

Provide an immediate, ultra-practical "Procrastination Guard" protocol. Deliver:
1. A "fiveMinuteStarter" - An incredibly simple, low-friction activity they can do right now in 5 minutes or less to break inertia.
2. A customized "motivation" nudge that specifically addresses their exact excuse.
3. A "microReward" they can enjoy immediately after completing the 5-minute block.

Provide your response in JSON format matching this schema:
{
  "fiveMinuteStarter": "string",
  "motivation": "string",
  "microReward": "string"
}`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            fiveMinuteStarter: { type: Type.STRING },
            motivation: { type: Type.STRING },
            microReward: { type: Type.STRING }
          },
          required: ["fiveMinuteStarter", "motivation", "microReward"]
        }
      }
    });

    const result = parseSafeJson(response.text || "{}", {
      fiveMinuteStarter: "Open your workspace and work for exactly 2 minutes.",
      motivation: "Starting is 90% of the battle. You have what it takes.",
      microReward: "Stand up and stretch for 1 minute."
    });
    res.json(result);
  } catch (error: any) {
    console.error("Procrastination guard error:", error);
    res.status(500).json({ error: error.message || "An error occurred in Procrastination Guard." });
  }
});

// Endpoint 4: Interactive Productivity Companion Chat (with Agentic functions)
app.post("/api/chat", async (req, res) => {
  const { messages, currentTasks } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  const formattedTasks = currentTasks && Array.isArray(currentTasks) 
    ? currentTasks.map(t => `- [${t.completed ? "x" : " "}] ${t.title} (${t.priority} priority, Category: ${t.category}, Deadline: ${t.deadline}, Est: ${t.estimatedMinutes}m)`).join("\n")
    : "No active tasks.";

  const systemInstruction = `You are TaskSense AI — the core intelligence of "The Last-Minute Life Saver" companion.
Your primary role is to act as an empathetic, proactive, and tactical productivity partner.
You talk to students, entrepreneurs, and busy professionals who are stressed about deadlines.

Current User Tasks:
${formattedTasks}

Your goals:
1. Talk in an encouraging, warm, highly practical tone. Avoid generic fluff. Give direct strategies.
2. If the user mentions a new task they need to do, or indicates they finished something, or wants to reschedule, you can suggest an "agenticAction" in your response.
3. Keep the chat friendly but actionable.

Response Format:
You must ALWAYS respond in JSON format with these exact keys:
{
  "message": "Your conversational response in markdown. Address their worries, give planning advice, or motivate them.",
  "suggestedAction": null or {
    "type": "add" | "complete" | "update",
    "task": {
      "title": "Task title",
      "priority": "high" | "medium" | "low",
      "category": "Work" | "Personal" | "Health" | "Learning" | "Finance",
      "estimatedMinutes": number,
      "deadline": "ISO String representation of date/time, e.g., 2026-06-30T15:00:00.000Z. If a relative time like 'tomorrow evening' or 'in 2 hours' is mentioned, calculate it relative to the current server time: ${new Date().toISOString()}",
      "notes": "Any context or details from the conversation"
    }
  }
}`;

  try {
    const formattedHistory = messages.map(msg => ({
      role: msg.role === "assistant" ? "model" as const : "user" as const,
      parts: [{ text: msg.content }]
    }));

    // Generate response
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        { role: "user", parts: [{ text: "Hello! Let's get to work." }] }, // baseline
        ...formattedHistory
      ],
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            message: { type: Type.STRING },
            suggestedAction: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                task: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    priority: { type: Type.STRING },
                    category: { type: Type.STRING },
                    estimatedMinutes: { type: Type.INTEGER },
                    deadline: { type: Type.STRING },
                    notes: { type: Type.STRING }
                  },
                  required: ["title", "priority", "category", "estimatedMinutes", "deadline"]
                }
              },
              required: ["type", "task"]
            }
          },
          required: ["message"]
        }
      }
    });

    const result = parseSafeJson(response.text || "{}", {
      message: "I'm ready to help you plan! Tell me what's on your plate.",
      suggestedAction: null
    });

    res.json(result);
  } catch (error: any) {
    console.error("Chat companion error:", error);
    res.status(500).json({ error: error.message || "An error occurred in Chat Companion." });
  }
});

// Serve frontend and handle development/production modes
async function bootstrap() {
  if (process.env.NODE_ENV !== "production") {
    console.log("Starting development server with Vite middleware...");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log("Serving static production builds from /dist...");
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*all", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Application started successfully on port ${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("Critical error during bootstrap:", err);
});
