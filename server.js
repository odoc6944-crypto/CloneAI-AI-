
require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "change-this-token";

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index_with_ai_assistant.html"));
});

// CloneAI AI chat endpoint
app.post("/api/chat", async (req, res) => {
  try {
    const message = req.body.message;

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        error: "Please enter a message."
      });
    }

    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "OpenAI API key is missing from Render."
      });
    }

    const response = await fetch(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            {
              role: "system",
              content: "You are CloneAI, a helpful and friendly AI assistant."
            },
            {
              role: "user",
              content: message
            }
          ],
          max_tokens: 500
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("OpenAI error:", data.error?.message);
      return res.status(502).json({
        error: data.error?.message || "OpenAI request failed."
      });
    }

    const reply = data.choices?.[0]?.message?.content;

    return res.json({
      reply: reply || "I could not generate a response."
    });

  } catch (error) {
    console.error("Chat error:", error.message);
    return res.status(500).json({
      error: "CloneAI could not process your message."
    });
  }
});

// Facebook webhook
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

app.post("/webhook", (req, res) => {
  console.log("Webhook event received");
  res.sendStatus(200);
});

// Health check
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
