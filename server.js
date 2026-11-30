
require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "change-this-token";

// Gemini models: primary and backup
const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash"
];

const MAX_ATTEMPTS = 2;
const RETRY_DELAY = 1500;

// Wait before retrying
function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Main website
app.get("/", (_req, res) => {
  res.sendFile(
    path.join(__dirname, "index_with_ai_assistant.html")
  );
});

// CloneAI AI chat endpoint
app.post("/api/chat", async (req, res) => {
  const message = req.body?.message;

  if (
    !message ||
    typeof message !== "string" ||
    !message.trim()
  ) {
    return res.status(400).json({
      error: "Please enter a message before sending."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "Gemini API key is missing. Please add GEMINI_API_KEY to Render environment variables."
    });
  }

  let lastError = "";
  let lastStatus = 0;

  // Try primary model, then backup model
  for (const model of GEMINI_MODELS) {

    console.log(`Trying Gemini model: ${model}`);

    for (
      let attempt = 1;
      attempt <= MAX_ATTEMPTS;
      attempt++
    ) {
      try {
        console.log(
          `${model}: attempt ${attempt} of ${MAX_ATTEMPTS}`
        );

        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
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
          lastError =
            data.error?.message ||
            `Gemini returned HTTP ${response.status}.`;

          console.error(
            `${model} error:`,
            lastError
          );

          const temporaryError =
            response.status === 408 ||
            response.status === 429 ||
            response.status >= 500;

          if (
            temporaryError &&
            attempt < MAX_ATTEMPTS
          ) {
            await wait(RETRY_DELAY * attempt);
            continue;
          }

          // Try the backup model
          break;
        }

        const reply = data.candidates?.[0]?.content?.parts
          ?.map(part => part.text || "")
          .join("")
          .trim();

        if (!reply) {
          lastError =
            "Gemini returned an empty response.";
          lastStatus = 502;
          break;
        }

        console.log(
          `CloneAI response successful using ${model}`
        );

        return res.json({
          reply,
          model
        });

      } catch (error) {
        lastError =
          error.message || "Network connection failed.";

        lastStatus = 0;

        console.error(
          `${model} attempt ${attempt} failed:`,
          lastError
        );

        if (attempt < MAX_ATTEMPTS) {
          await wait(RETRY_DELAY * attempt);
        }
      }
    }
  }

  console.error(
    "All Gemini models failed:",
    lastError
  );

  let friendlyError;

  if (lastStatus === 429) {
    friendlyError =
      "CloneAI is temporarily receiving too many requests. Both AI models were tried. Please wait a minute and try again.";

  } else if (
    lastStatus === 408 ||
    lastStatus >= 500
  ) {
    friendlyError =
      "The AI service is temporarily unavailable. CloneAI tried its primary and backup models. Please try again shortly.";

  } else if (lastStatus >= 400) {
    friendlyError =
      "The AI service rejected the request. Please check your API key, model access and Google AI Studio settings.";

  } else {
    friendlyError =
      "CloneAI could not connect to the AI service after several attempts. Please check the server connection and try again.";
  }

  return res.status(502).json({
    error: friendlyError,
    details: lastError
  });
});

// Facebook webhook verification
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    token === VERIFY_TOKEN
  ) {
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
  res.json({
    ok: true,
    service: "CloneAI"
  });
});

// Start server
app.listen(PORT, () => {
  console.log(
    `CloneAI server running on port ${PORT}`
  );
});
