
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
  "gemini-3.5-flash-lite"
];

const APP_NAME = "Chat Pro";

// Serve website files
app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "online",
    app: APP_NAME
  });
});

// Convert uploaded image or PDF
function convertFile(file) {
  if (!file || typeof file.data !== "string") {
    throw new Error("Invalid attachment.");
  }

  const match = file.data.match(
    /^data:([^;]+);base64,([\s\S]+)$/
  );

  if (!match) {
    throw new Error("Invalid attachment format.");
  }

  const mimeType = match[1];
  const data = match[2];

  const allowed = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf"
  ];

  if (!allowed.includes(mimeType)) {
    throw new Error("Unsupported attachment: " + mimeType);
  }

  return {
    inlineData: {
      mimeType,
      data
    }
  };
}

// Extract Gemini response
function extractReply(result) {
  const parts =
    result?.candidates?.[0]?.content?.parts || [];

  return parts
    .filter(part => typeof part.text === "string")
    .map(part => part.text)
    .join("\n")
    .trim();
}

// Main Chat Pro chat API
app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY is missing in Render Environment."
      });
    }

    const message =
      typeof req.body.message === "string"
        ? req.body.message.trim()
        : "";

    const history = Array.isArray(req.body.history)
      ? req.body.history.slice(-20)
      : [];

    const memory =
      typeof req.body.memory === "string"
        ? req.body.memory.slice(0, 5000)
        : "";

    const files = Array.isArray(req.body.files)
      ? req.body.files.slice(0, 3)
      : [];

    if (!message && files.length === 0) {
      return res.status(400).json({
        error: "Please enter a message."
      });
    }

    // Prepare conversation history
    const contents = [];

    for (const item of history) {
      if (!item || typeof item.text !== "string") {
        continue;
      }

      const role =
        item.role === "assistant" ? "model" : "user";

      contents.push({
        role,
        parts: [
          {
            text: item.text.slice(0, 12000)
          }
        ]
      });
    }

    // Current message
    const currentParts = [
      {
        text: message ||
          "Please examine the attached file and describe it."
      }
    ];

    // Add uploaded attachments
    for (const file of files) {
      currentParts.push(convertFile(file));
    }

    contents.push({
      role: "user",
      parts: currentParts
    });

    // Chat Pro AI identity instructions
    const systemText =
      "You are Chat Pro, an intelligent, helpful and friendly AI assistant. " +
      "Your name is Chat Pro. " +
      "If someone asks who you are, what your name is, or who created this assistant, " +
      "identify yourself as Chat Pro. " +
      "Never introduce yourself as CloneAI. " +
      "Do not call yourself CloneAI, even if older conversation history contains that name. " +
      "Answer questions clearly and accurately. " +
      "Understand conversation context and remember useful information " +
      "provided in the conversation. " +
      "Analyze images and PDF attachments when provided. " +
      "Never pretend to have performed actions you have not performed." +
      (memory ? "\nUseful conversation memory:\n" + memory : "");

    let lastError = "";

    // Try available Gemini models
    for (const model of MODELS) {
      try {
        const response = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/" +
          model +
          ":generateContent",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": GEMINI_API_KEY
            },
            body: JSON.stringify({
              systemInstruction: {
                parts: [
                  {
                    text: systemText
                  }
                ]
              },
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
          lastError =
            result?.error?.message ||
            "Gemini request failed.";

          console.error(
            "Gemini model error:",
            model,
            response.status,
            lastError
          );

          continue;
        }

        const reply = extractReply(result);

        if (!reply) {
          lastError = "Gemini returned an empty response.";
          continue;
        }

        console.log("Chat Pro replied using:", model);

        return res.json({
          success: true,
          reply,
          model
        });

      } catch (error) {
        lastError = error.message;
        console.error("Gemini connection error:", error.message);
      }
    }

    return res.status(502).json({
      error: lastError ||
        "All Gemini models failed. Check your API key."
    });

  } catch (error) {
    console.error("Chat Pro server error:", error);

    return res.status(500).json({
      error: error.message ||
        "Something went wrong on the server."
    });
  }
});

// Start server
app.listen(PORT, () => {
  console.log("Chat Pro running on port " + PORT);
});
