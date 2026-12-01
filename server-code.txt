require("dotenv").config();

const express = require("express");
const path = require("path");

const app = express();
app.disable("x-powered-by");

app.use(express.json({ limit: "20mb" }));

const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-2.5-flash"
];

// Serve the HTML file from the repository root.
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index_with_ai_assistant.html"));
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "online",
    app: "CloneAI"
  });
});

// Convert browser data URL into Gemini inline image/PDF data.
function convertFile(file) {
  if (!file || typeof file.data !== "string") {
    throw new Error("Invalid attachment.");
  }

  const match = file.data.match(/^data:([^;]+);base64,([\s\S]+)$/);

  if (!match) {
    throw new Error("Invalid attachment format.");
  }

  const mimeType = match[1];
  const data = match[2];

  if (!["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"].includes(mimeType)) {
    throw new Error("Unsupported attachment type: " + mimeType);
  }

  return {
    inlineData: {
      mimeType,
      data
    }
  };
}

function extractReply(result) {
  const parts = result?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter(part => typeof part.text === "string")
    .map(part => part.text)
    .join("\n")
    .trim();
}

// Main CloneAI chat endpoint
app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Gemini API key is missing. Add GEMINI_API_KEY to your environment variables."
      });
    }

    const message = typeof req.body.message === "string"
      ? req.body.message.trim()
      : "";

    const history = Array.isArray(req.body.history)
      ? req.body.history.slice(-20)
      : [];

    const memory = typeof req.body.memory === "string"
      ? req.body.memory.slice(0, 5000)
      : "";

    const files = Array.isArray(req.body.files)
      ? req.body.files.slice(0, 3)
      : [];

    if (!message && files.length === 0) {
      return res.status(400).json({ error: "Please enter a message." });
    }

    const parts = [];

    if (memory) {
      parts.push({
        text: "Useful saved information about this conversation:\n" + memory
      });
    }

    parts.push({
      text: "You are CloneAI, a helpful, intelligent, friendly AI assistant. Give clear, accurate and useful answers. Do not pretend to have performed actions you have not performed."
    });

    const contents = [];

    for (const item of history) {
      if (!item || typeof item.text !== "string") continue;

      const role = item.role === "assistant" ? "model" : "user";

      contents.push({
        role,
        parts: [{ text: item.text.slice(0, 12000) }]
      });
    }

    const currentParts = [{ text: message || "Please examine the attached file and describe it." }];

    for (const file of files) {
      currentParts.push(convertFile(file));
    }

    contents.push({
      role: "user",
      parts: [...parts, ...currentParts]
    });

    let lastError = null;

    for (const model of MODELS) {
      try {
        const response = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/" +
          model + ":generateContent",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": GEMINI_API_KEY
            },
            body: JSON.stringify({
              contents,
              generationConfig: {
                temperature: 0.7,
                maxOutputTokens: 4096
              }
            })
          }
        );

        const result = await response.json();

        if (!response.ok) {
          lastError = result?.error?.message || "Gemini request failed.";
          continue;
        }

        const reply = extractReply(result);

        if (!reply) {
          lastError = "Gemini returned an empty response.";
          continue;
        }

        return res.json({
          reply,
          model
        });

      } catch (error) {
        lastError = error.message;
      }
    }

    return res.status(502).json({
      error: lastError || "All Gemini models failed. Check your API key and model access."
    });

  } catch (error) {
    console.error("CloneAI error:", error);

    return res.status(500).json({
      error: error.message || "Something went wrong on the server."
    });
  }
});

app.listen(PORT, () => {
  console.log("CloneAI server running on port " + PORT);
});
