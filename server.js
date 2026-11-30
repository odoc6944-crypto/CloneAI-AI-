
require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "change-this-token";

const GEMINI_MODEL = "gemini-3.8-flash";
const MAX_ATTEMPTS = 3;

// Wait before retrying
function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Main website
app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index_with_ai_assistant.html"));
});

// CloneAI Gemini AI chat endpoint
app.post("/api/chat", async (req, res) => {
  try {
    const message = req.body.message;

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        error: "Please enter a message before sending."
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "CloneAI setup problem: Gemini API key is missing from Render. Please add GEMINI_API_KEY in your environment variables."
      });
    }

    let lastError = "";
    let lastStatus = 0;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        console.log(`Gemini request attempt ${attempt} of ${MAX_ATTEMPTS}`);

        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{
                  text: "You are CloneAI, a helpful, intelligent and friendly AI assistant. Give clear, useful answers."
                }]
              },
              contents: [{
                role: "user",
                parts: [{
                  text: message.trim()
                }]
              }],
              generationConfig: {
                maxOutputTokens: 1000,
                temperature: 0.7
              }
            })
          }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          lastStatus = response.status;
          lastError = data.error?.message || `Gemini returned HTTP ${response.status}.`;

          console.error("Gemini API error:", lastError);

          const temporaryError =
            response.status === 408 ||
            response.status === 429 ||
            response.status >= 500;

          if (temporaryError && attempt < MAX_ATTEMPTS) {
            await wait(attempt * 1500);
            continue;
          }

          break;
        }

        const reply = data.candidates?.[0]?.content?.parts
          ?.map(part => part.text || "")
          .join("")
          .trim();

        if (!reply) {
          lastError = "Gemini responded but did not provide a text answer.";
          lastStatus = 502;
          break;
        }

        console.log("Gemini response received successfully.");
        return res.json({ reply });

      } catch (error) {
        lastError = error.message || "Network connection failed.";

        console.error(`Attempt ${attempt} failed:`, lastError);

        if (attempt < MAX_ATTEMPTS) {
          await wait(attempt * 1500);
        }
      }
    }

    console.error("All Gemini attempts failed:", lastError);

    let friendlyError;

    if (lastStatus === 429) {
      friendlyError =
        "CloneAI is temporarily receiving too many requests from the AI service. Please wait a minute and try again.";
    } else if (lastStatus >= 500 || lastStatus === 408) {
      friendlyError =
        "The AI service is temporarily unavailable or overloaded. CloneAI tried 3 times but could not get a response. Please try again shortly.";
    } else if (lastStatus >= 400) {
      friendlyError =
        "The AI service rejected the request. Please check your Gemini API key, model access, and API settings.";
    } else {
      friendlyError =
        "CloneAI could not connect to the AI service after 3 attempts. Please check your internet connection and try again.";
    }

    return res.status(502).json({
      error: friendlyError,
      details: lastError
    });

  } catch (error) {
    console.error("Chat error:", error.message);

    return res.status(500).json({
      error: "CloneAI encountered an unexpected server problem. Please try again."
    });
  }
});

// Facebook webhook verification
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

// Facebook webhook events
app.post("/webhook", (req, res) => {
  console.log("Webhook event received");
  res.sendStatus(200);
});

// Health check
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Start server
app.listen(PORT, () => {
  console.log(`CloneAI server running on port ${PORT}`);
});
