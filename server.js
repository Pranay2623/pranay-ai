
const express = require("express");
const dotenv = require("dotenv");
const pdfParse = require("pdf-parse");

dotenv.config();

const app = express();

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

// ---------------- CONFIGURATION ----------------

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-2.5-flash";

const GROQ_CHAT_MODEL =
  process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b";

const GROQ_VISION_MODEL =
  "qwen/qwen3.8-27b";

// ---------------- COMMON HELPERS ----------------

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    error: message
  });
}

function extractGeminiText(data) {
  return (
    data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("\n")
      .trim() || ""
  );
}

function extractBase64(data) {
  if (typeof data !== "string") return "";

  return data.replace(
    /^data:[^;]+;base64,/,
    ""
  );
}

function isImageData(data) {
  return (
    typeof data === "string" &&
    /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(data)
  );
}

// ---------------- GEMINI AI ----------------

async function askGemini(prompt, file = null) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY missing");
  }

  const parts = [];

  if (file) {
    parts.push({
      inline_data: {
        mime_type: file.mimeType,
        data: file.data
      }
    });
  }

  parts.push({
    text: prompt
  });

  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [
        {
          parts
        }
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 4096
      }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message || "Gemini API failed"
    );
  }

  const answer = extractGeminiText(data);

  if (!answer) {
    throw new Error("Gemini returned an empty answer");
  }

  return answer;
}

// ---------------- GROQ AI ----------------

async function askGroq(message) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY missing");
  }

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        messages: [
          {
            role: "system",
            content:
              "You are PRANAY AI. Give helpful, accurate answers. Reply in the same language as the user."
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
      data?.error?.message || "Groq API failed"
    );
  }

  const answer =
    data?.choices?.[0]?.message?.content;

  if (!answer) {
    throw new Error("Groq returned an empty answer");
  }

  return answer;
}

// ---------------- HEALTH CHECK ----------------

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "PRANAY AI is running",
    time: new Date().toISOString()
  });
});

// ---------------- CHAT API ----------------

app.post("/api/chat", async (req, res) => {
  try {
    const message = req.body?.message;

    if (
      typeof message !== "string" ||
      !message.trim()
    ) {
      return sendError(
        res,
        400,
        "कृपया तुमचा प्रश्न लिहा."
      );
    }

    try {
      const answer = await askGemini(message);

      console.log("Chat answered by: Gemini");

      return res.json({
        success: true,
        text: answer,
        provider: "Gemini"
      });

    } catch (geminiError) {
      console.log(
        "Gemini Chat Error:",
        geminiError.message
      );
    }

    try {
      const answer = await askGroq(message);

      console.log("Chat answered by: Groq");

      return res.json({
        success: true,
        text: answer,
        provider: "Groq"
      });

    } catch (groqError) {
      console.error(
        "Groq Chat Error:",
        groqError.message
      );

      return sendError(
        res,
        503,
        "सध्या AI सेवा उपलब्ध नाही. API quota किंवा billing तपासा."
      );
    }

  } catch (error) {
    console.error("Chat Server Error:", error);

    return sendError(
      res,
      500,
      "Chat मध्ये समस्या आली."
    );
  }
});

// ---------------- PDF READER API ----------------

app.post("/api/pdf", async (req, res) => {
  try {
    const { pdf, question } = req.body || {};

    if (
      typeof pdf !== "string" ||
      !pdf ||
      typeof question !== "string" ||
      !question.trim()
    ) {
      return sendError(
        res,
        400,
        "PDF आणि प्रश्न आवश्यक आहेत."
      );
    }

    const base64 = extractBase64(pdf);

    if (!base64) {
      return sendError(
        res,
        400,
        "PDF फाइल योग्य स्वरूपात नाही."
      );
    }

    // First try Gemini PDF understanding
    try {
      const answer = await askGemini(
        `खालील PDF वाचून वापरकर्त्याच्या प्रश्नाचे उत्तर मराठीत किंवा वापरकर्त्याच्या भाषेत द्या.\n\nप्रश्न: ${question}`,
        {
          mimeType: "application/pdf",
          data: base64
        }
      );

      console.log("PDF answered by: Gemini");

      return res.json({
        success: true,
        text: answer,
        provider: "Gemini"
      });

    } catch (geminiError) {
      console.log(
        "Gemini PDF Error:",
        geminiError.message
      );
    }

    // Fallback: extract PDF text and ask Groq
    try {
      const buffer = Buffer.from(base64, "base64");

      const parsed = await pdfParse(buffer);

      const pdfText = parsed.text?.trim();

      if (!pdfText) {
        return sendError(
          res,
          422,
          "या PDF मधून मजकूर वाचता आला नाही. PDF स्कॅन केलेली असू शकते."
        );
      }

      const answer = await askGroq(
        `खाली PDF मधील मजकूर दिला आहे.\n\nPDF मधील मजकूर:\n${pdfText.slice(0, 50000)}\n\nवापरकर्त्याचा प्रश्न: ${question}\n\nPDF च्या आधारे उत्तर द्या.`
      );

      console.log("PDF answered by: Groq");

      return res.json({
        success: true,
        text: answer,
        provider: "Groq"
      });

    } catch (groqError) {
      console.error(
        "PDF Fallback Error:",
        groqError.message
      );

      return sendError(
        res,
        500,
        "PDF वाचताना समस्या आली."
      );
    }

  } catch (error) {
    console.error("PDF Server Error:", error);

    return sendError(
      res,
      500,
      "PDF प्रक्रिया करता आली नाही."
    );
  }
});

// ---------------- PHOTO UNDERSTANDING API ----------------

app.post("/api/vision", async (req, res) => {
  try {
    const { image, question } = req.body || {};

    if (!isImageData(image)) {
      return sendError(
        res,
        400,
        "कृपया योग्य फोटो अपलोड करा."
      );
    }

    if (!process.env.GROQ_API_KEY) {
      return sendError(
        res,
        503,
        "GROQ_API_KEY उपलब्ध नाही. Render Environment तपासा."
      );
    }

    const userQuestion =
      typeof question === "string" && question.trim()
        ? question.trim()
        : "या फोटोमध्ये काय दिसत आहे ते सविस्तर समजावून सांगा.";

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: GROQ_VISION_MODEL,
          messages: [
            {
              role: "system",
              content:
                "You are PRANAY AI. Carefully analyze the uploaded image and answer the user's question. Reply in the same language as the user."
            },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: userQuestion
                },
                {
                  type: "image_url",
                  image_url: {
                    url: image
                  }
                }
              ]
            }
          ],
          temperature: 0.5,
          max_completion_tokens: 2048
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error(
        "Groq Vision API Error:",
        data
      );

      return sendError(
        res,
        response.status,
        data?.error?.message ||
          "फोटो समजून घेता आला नाही."
      );
    }

    const answer =
      data?.choices?.[0]?.message?.content;

    if (!answer) {
      return sendError(
        res,
        502,
        "फोटोचे उत्तर मिळाले नाही."
      );
    }

    console.log("Photo answered by: Groq Vision");

    return res.json({
      success: true,
      text: answer,
      provider: "Groq Vision"
    });

  } catch (error) {
    console.error("Vision Server Error:", error);

    return sendError(
      res,
      500,
      error.message || "Photo upload मध्ये समस्या आली."
    );
  }
});

// ---------------- IMAGE GENERATION API ----------------

app.post("/api/image", async (req, res) => {
  try {
    const { prompt } = req.body || {};

    if (
      typeof prompt !== "string" ||
      !prompt.trim()
    ) {
      return sendError(
        res,
        400,
        "Image तयार करण्यासाठी वर्णन लिहा."
      );
    }

    const accountId =
      process.env.CLOUDFLARE_ACCOUNT_ID;

    const token =
      process.env.CLOUDFLARE_API_TOKEN;

    if (!accountId || !token) {
      return sendError(
        res,
        503,
        "Cloudflare API सेट केलेली नाही."
      );
    }

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          prompt: prompt.trim(),
          steps: 8
        })
      }
    );

    const contentType =
      response.headers.get("content-type") || "";

    if (!response.ok) {
      const errorText = await response.text();

      console.error(
        "Cloudflare Image Error:",
        errorText
      );

      return sendError(
        res,
        response.status,
        "Image तयार करता आली नाही. Cloudflare API तपासा."
      );
    }

    // Cloudflare may return image bytes
    if (contentType.includes("image/")) {
      const buffer = Buffer.from(
        await response.arrayBuffer()
      );

      const imageBase64 =
        buffer.toString("base64");

      return res.json({
        success: true,
        image: `data:${contentType};base64,${imageBase64}`
      });
    }

    // Or it may return JSON with a base64 image
    const data = await response.json();

    const imageData =
      data?.result?.image ||
      data?.result?.data?.[0] ||
      data?.image;

    if (!imageData) {
      console.error(
        "Cloudflare Image Response:",
        data
      );

      return sendError(
        res,
        502,
        "Cloudflare कडून Image मिळाली नाही."
      );
    }

    const finalImage =
      imageData.startsWith("data:")
        ? imageData
        : `data:image/png;base64,${imageData}`;

    console.log("Image generated successfully");

    return res.json({
      success: true,
      image: finalImage
    });

  } catch (error) {
    console.error("Image Server Error:", error);

    return sendError(
      res,
      500,
      "Image तयार करताना समस्या आली."
    );
  }
});

// ---------------- IMAGE EDIT API ----------------

// Image editing is not configured in this server yet.
// Return JSON instead of an HTML/XML error.

app.post("/api/edit-image", (req, res) => {
  return sendError(
    res,
    501,
    "Image Editing सेवा अजून जोडलेली नाही."
  );
});

// ---------------- UNKNOWN API ROUTES ----------------

app.use("/api", (req, res) => {
  return sendError(
    res,
    404,
    "ही API route उपलब्ध नाही: " + req.path
  );
});

// ---------------- GENERAL ERROR HANDLER ----------------

app.use((err, req, res, next) => {
  console.error("Server Error:", err.message);

  if (res.headersSent) {
    return next(err);
  }

  return sendError(
    res,
    500,
    "Server मध्ये समस्या आली."
  );
});

// ---------------- START SERVER ----------------

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `PRANAY AI running on port ${PORT}`
  );
});
