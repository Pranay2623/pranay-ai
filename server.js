
const express = require("express");
const dotenv = require("dotenv");
const pdfParse = require("pdf-parse");

dotenv.config();

const app = express();

app.use(express.json({ limit: "25mb" }));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

const GEMINI_KEY = process.env.GEMINI_API_KEY;
const GROQ_KEY = process.env.GROQ_API_KEY;
const CF_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const CF_ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

const GROQ_MODEL =
  "openai/gpt-oss-120b";

// ------------------------------
// GEMINI CHAT
// ------------------------------

async function geminiChat(message) {
  if (!GEMINI_KEY) throw new Error("Gemini API key missing");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: message }]
        }]
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "Gemini API failed"
    );
  }

  const answer = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!answer) throw new Error("Gemini returned empty answer");

  return answer;
}

// ------------------------------
// GROQ BACKUP CHAT
// ------------------------------

async function groqChat(message) {
  if (!GROQ_KEY) throw new Error("Groq API key missing");

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          {
            role: "system",
            content:
              "You are PRANAY AI, a helpful multilingual assistant. Reply in the language used by the user. Be accurate, clear and helpful."
          },
          {
            role: "user",
            content: message
          }
        ],
        temperature: 0.7,
        max_tokens: 4096
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "Groq API failed"
    );
  }

  const answer = data.choices?.[0]?.message?.content;

  if (!answer) throw new Error("Groq returned empty answer");

  return answer;
}

// ------------------------------
// PDF GEMINI
// ------------------------------

async function geminiPDF(base64, question) {
  if (!GEMINI_KEY) throw new Error("Gemini API key missing");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [
            {
              inline_data: {
                mime_type: "application/pdf",
                data: base64
              }
            },
            {
              text: question
            }
          ]
        }]
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "Gemini PDF failed"
    );
  }

  const answer = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!answer) throw new Error("Gemini PDF returned empty answer");

  return answer;
}

// ------------------------------
// GROQ BACKUP PDF
// ------------------------------

async function groqPDF(base64, question) {
  if (!GROQ_KEY) throw new Error("Groq API key missing");

  const buffer = Buffer.from(base64, "base64");
  const parsed = await pdfParse(buffer);
  const pdfText = parsed.text?.trim();

  if (!pdfText) {
    throw new Error(
      "PDF madhun text extract zala nahi. Scanned PDF sathi OCR avashyak aahe."
    );
  }

  const limitedText = pdfText.slice(0, 60000);

  return await groqChat(
    "खालील PDF मधील माहिती वाचा आणि वापरकर्त्याच्या प्रश्नाचे उत्तर फक्त त्या माहितीच्या आधारे द्या.\n\n" +
    "PDF CONTENT:\n" + limitedText +
    "\n\nUSER QUESTION:\n" + question
  );
}

// ------------------------------
// HEALTH CHECK
// ------------------------------

app.get("/api/health", (req, res) => {
  res.json({
    status: "PRANAY AI is running",
    chatBackup: Boolean(GROQ_KEY),
    imageService: Boolean(CF_TOKEN && CF_ACCOUNT)
  });
});

// ------------------------------
// CHAT ROUTE
// ------------------------------

app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        error: "Message required"
      });
    }

    let answer;
    let provider;

    try {
      answer = await geminiChat(message);
      provider = "Gemini";
    } catch (geminiError) {
      console.log("Gemini failed:", geminiError.message);
      console.log("Trying Groq backup...");

      try {
        answer = await groqChat(message);
        provider = "Groq Backup";
      } catch (groqError) {
        console.error("Groq failed:", groqError.message);

        return res.status(503).json({
          error:
            "दोन्ही AI सेवा सध्या उपलब्ध नाहीत. थोड्या वेळाने पुन्हा प्रयत्न करा."
        });
      }
    }

    console.log("Chat answered by:", provider);

    res.json({
      text: answer
    });

  } catch (error) {
    console.error("CHAT ERROR:", error);

    res.status(500).json({
      error: "उत्तर मिळवताना त्रुटी आली."
    });
  }
});

// ------------------------------
// IMAGE GENERATION - CLOUDFLARE
// ------------------------------

app.post("/api/image", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({
        error: "Image prompt required"
      });
    }

    if (!CF_TOKEN || !CF_ACCOUNT) {
      return res.status(500).json({
        error: "Cloudflare configuration missing"
      });
    }

    const url =
      `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${CF_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt: prompt,
        steps: 8
      })
    });

    const contentType =
      response.headers.get("content-type") || "";

    if (!response.ok) {
      const errorText = await response.text();
      console.error("CLOUDFLARE ERROR:", errorText);

      return res.status(502).json({
        error: "Image generation failed. Please try again."
      });
    }

    if (contentType.includes("image/")) {
      const imageBuffer = Buffer.from(
        await response.arrayBuffer()
      );

      return res.json({
        image:
          `data:${contentType};base64,${imageBuffer.toString("base64")}`
      });
    }

    const data = await response.json();

    if (data.result?.image) {
      return res.json({
        image: `data:image/png;base64,${data.result.image}`
      });
    }

    throw new Error("Image not found in Cloudflare response");

  } catch (error) {
    console.error("IMAGE ERROR:", error);

    res.status(500).json({
      error: "Image तयार करता आली नाही. पुन्हा प्रयत्न करा."
    });
  }
});

// ------------------------------
// PDF READER
// ------------------------------

app.post("/api/pdf", async (req, res) => {
  try {
    const { pdf, question } = req.body;

    if (!pdf || !question?.trim()) {
      return res.status(400).json({
        error: "PDF आणि प्रश्न आवश्यक आहेत."
      });
    }

    const base64 = pdf.replace(
      /^data:application\/pdf;base64,/,
      ""
    );

    let answer;
    let provider;

    try {
      answer = await geminiPDF(base64, question);
      provider = "Gemini";
    } catch (geminiError) {
      console.log("Gemini PDF failed:", geminiError.message);
      console.log("Trying Groq PDF backup...");

      try {
        answer = await groqPDF(base64, question);
        provider = "Groq Backup";
      } catch (groqError) {
        console.error("Groq PDF failed:", groqError.message);

        return res.status(503).json({
          error:
            "PDF वाचता आला नाही. PDF मध्ये selectable text आहे का ते तपासा."
        });
      }
    }

    console.log("PDF answered by:", provider);

    res.json({
      text: answer
    });

  } catch (error) {
    console.error("PDF ERROR:", error);

    res.status(500).json({
      error: "PDF प्रक्रिया करताना त्रुटी आली."
    });
  }
});

// ------------------------------
// START SERVER
// ------------------------------

app.listen(PORT, "0.0.0.0", () => {
  console.log(`PRANAY AI running on port ${PORT}`);
});
