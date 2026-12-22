
const express = require("express");
const dotenv = require("dotenv");
const pdfParse = require("pdf-parse");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(express.static("public"));

// ================= CONFIG =================

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-2.5-flash";

const GROQ_CHAT_MODEL =
  process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b";

const GROQ_VISION_MODEL =
  "qwen/qwen3.8-27b";

// ================= HELPERS =================

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    error: message
  });
}

function extractBase64(value) {
  if (typeof value !== "string") return "";

  return value.replace(
    /^data:[^;]+;base64,/i,
    ""
  );
}

function isImageData(value) {
  return (
    typeof value === "string" &&
    /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(value)
  );
}

async function readJson(response) {
  const text = await response.text();

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      "API कडून JSON उत्तर मिळाले नाही: " +
      text.slice(0, 300)
    );
  }
}

async function downloadImageAsDataUrl(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Generated image download failed.");
  }

  const contentType =
    response.headers.get("content-type") || "image/png";

  if (!contentType.startsWith("image/")) {
    throw new Error("API ने image file दिली नाही.");
  }

  const buffer = Buffer.from(
    await response.arrayBuffer()
  );

  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

async function normalizeImage(result) {
  if (typeof result !== "string" || !result) {
    throw new Error("Image result मिळाली नाही.");
  }

  if (result.startsWith("data:image/")) {
    return result;
  }

  if (/^https?:\/\//i.test(result)) {
    return await downloadImageAsDataUrl(result);
  }

  return `data:image/png;base64,${result}`;
}

// ================= GEMINI =================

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

  parts.push({ text: prompt });

  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 4096
      }
    })
  });

  const data = await readJson(response);

  if (!response.ok) {
    throw new Error(
      data?.error?.message || "Gemini API failed"
    );
  }

  const answer =
    data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("\n")
      .trim();

  if (!answer) {
    throw new Error("Gemini ने उत्तर दिले नाही.");
  }

  return answer;
}

// ================= GROQ CHAT =================

async function askGroq(message) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY missing");
  }

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        messages: [
          {
            role: "system",
            content:
              "You are PRANAY AI. Give accurate and helpful answers. Reply in the same language as the user."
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

  const data = await readJson(response);

  if (!response.ok) {
    throw new Error(
      data?.error?.message || "Groq API failed"
    );
  }

  const answer =
    data?.choices?.[0]?.message?.content;

  if (!answer) {
    throw new Error("Groq ने उत्तर दिले नाही.");
  }

  return answer;
}

// ================= HEALTH =================

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "PRANAY AI is running",
    time: new Date().toISOString()
  });
});

// ================= CHAT =================

app.post("/api/chat", async (req, res) => {
  try {
    const message = req.body?.message;

    if (
      typeof message !== "string" ||
      !message.trim()
    ) {
      return sendError(res, 400, "कृपया प्रश्न लिहा.");
    }

    try {
      const answer = await askGemini(message);

      console.log("Chat answered by Gemini");

      return res.json({
        success: true,
        text: answer,
        provider: "Gemini"
      });

    } catch (error) {
      console.log("Gemini Chat Error:", error.message);
    }

    try {
      const answer = await askGroq(message);

      console.log("Chat answered by Groq");

      return res.json({
        success: true,
        text: answer,
        provider: "Groq"
      });

    } catch (error) {
      console.error("Groq Chat Error:", error.message);

      return sendError(
        res,
        503,
        "सध्या AI सेवा उपलब्ध नाही. API quota किंवा billing तपासा."
      );
    }

  } catch (error) {
    console.error("Chat Error:", error);

    return sendError(res, 500, "Chat मध्ये समस्या आली.");
  }
});

// ================= PDF READER =================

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
      return sendError(res, 400, "PDF योग्य नाही.");
    }

    // Gemini PDF
    try {
      const answer = await askGemini(
        `खालील PDF वाचून प्रश्नाचे उत्तर द्या. वापरकर्त्याच्या भाषेत उत्तर द्या.\n\nप्रश्न: ${question}`,
        {
          mimeType: "application/pdf",
          data: base64
        }
      );

      console.log("PDF answered by Gemini");

      return res.json({
        success: true,
        text: answer,
        provider: "Gemini"
      });

    } catch (error) {
      console.log("Gemini PDF Error:", error.message);
    }

    // Groq PDF fallback
    try {
      const buffer = Buffer.from(base64, "base64");
      const parsed = await pdfParse(buffer);
      const pdfText = parsed.text?.trim();

      if (!pdfText) {
        return sendError(
          res,
          422,
          "PDF मधून मजकूर वाचता आला नाही. PDF स्कॅन केलेली असू शकते."
        );
      }

      const answer = await askGroq(
        `PDF मधील मजकूर:\n${pdfText.slice(0, 50000)}\n\nप्रश्न: ${question}\n\nPDF च्या आधारे उत्तर द्या.`
      );

      console.log("PDF answered by Groq");

      return res.json({
        success: true,
        text: answer,
        provider: "Groq"
      });

    } catch (error) {
      console.error("PDF Fallback Error:", error.message);

      return sendError(
        res,
        500,
        "PDF वाचताना समस्या आली."
      );
    }

  } catch (error) {
    console.error("PDF Error:", error);

    return sendError(res, 500, "PDF प्रक्रिया अयशस्वी.");
  }
});

// ================= PHOTO UNDERSTANDING =================

app.post("/api/vision", async (req, res) => {
  try {
    const { image, question } = req.body || {};

    if (!isImageData(image)) {
      return sendError(res, 400, "योग्य फोटो अपलोड करा.");
    }

    if (!process.env.GROQ_API_KEY) {
      return sendError(res, 503, "GROQ_API_KEY उपलब्ध नाही.");
    }

    const userQuestion =
      typeof question === "string" && question.trim()
        ? question.trim()
        : "या फोटोमध्ये काय दिसते ते समजावून सांगा.";

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: GROQ_VISION_MODEL,
          messages: [
            {
              role: "system",
              content:
                "You are PRANAY AI. Analyze the uploaded image and answer accurately in the user's language."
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

    const data = await readJson(response);

    if (!response.ok) {
      console.error("Vision API Error:", data);

      return sendError(
        res,
        response.status,
        data?.error?.message || "फोटो समजून घेता आला नाही."
      );
    }

    const answer =
      data?.choices?.[0]?.message?.content;

    if (!answer) {
      return sendError(res, 502, "फोटोचे उत्तर मिळाले नाही.");
    }

    console.log("Photo answered by Groq Vision");

    return res.json({
      success: true,
      text: answer,
      provider: "Groq Vision"
    });

  } catch (error) {
    console.error("Vision Error:", error);

    return sendError(
      res,
      500,
      error.message || "Photo upload मध्ये समस्या आली."
    );
  }
});

// ================= IMAGE GENERATION =================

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
        "Image साठी वर्णन लिहा."
      );
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;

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
          Authorization: `Bearer ${token}`,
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

      console.error("Image API Error:", errorText);

      return sendError(
        res,
        response.status,
        "Image तयार करता आली नाही. Cloudflare API तपासा."
      );
    }

    if (contentType.includes("image/")) {
      const buffer = Buffer.from(
        await response.arrayBuffer()
      );

      return res.json({
        success: true,
        image:
          `data:${contentType};base64,${buffer.toString("base64")}`
      });
    }

    const data = await readJson(response);

    const result =
      data?.result?.image ||
      data?.result?.data?.[0] ||
      data?.image;

    if (!result) {
      console.error("Image response:", data);

      return sendError(res, 502, "Image मिळाली नाही.");
    }

    const finalImage = await normalizeImage(result);

    console.log("Image generated successfully");

    return res.json({
      success: true,
      image: finalImage
    });

  } catch (error) {
    console.error("Image Generation Error:", error);

    return sendError(res, 500, "Image तयार करताना समस्या आली.");
  }
});

// ================= IMAGE EDITING =================

app.post("/api/edit-image", async (req, res) => {
  try {
    const { image, prompt } = req.body || {};

    if (!isImageData(image)) {
      return sendError(
        res,
        400,
        "कृपया PNG, JPG किंवा WebP फोटो अपलोड करा."
      );
    }

    if (
      typeof prompt !== "string" ||
      !prompt.trim()
    ) {
      return sendError(
        res,
        400,
        "फोटो कसा Edit करायचा ते लिहा."
      );
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;

    if (!accountId || !token) {
      return sendError(
        res,
        503,
        "Cloudflare API सेट केलेली नाही."
      );
    }

    // Cloudflare GPT Image 2 image editing
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "openai/gpt-image-2",
          input: {
            prompt: prompt.trim(),
            images: [image],
            quality: "medium",
            output_format: "png"
          }
        })
      }
    );

    const data = await readJson(response);

    if (!response.ok || data?.success === false) {
      console.error("Cloudflare Edit Error:", data);

      const message =
        data?.errors?.[0]?.message ||
        data?.error?.message ||
        "Cloudflare Image Editing अयशस्वी झाले.";

      return sendError(
        res,
        response.status || 502,
        message
      );
    }

    const resultImage =
      data?.result?.image;

    if (!resultImage) {
      console.error("Edit response:", data);

      return sendError(
        res,
        502,
        "Edited Image मिळाली नाही."
      );
    }

    const finalImage =
      await normalizeImage(resultImage);

    console.log("Image edited successfully by GPT Image 2");

    return res.json({
      success: true,
      image: finalImage,
      text: "तुमचा फोटो यशस्वीपणे Edit झाला."
    });

  } catch (error) {
    console.error("Image Editing Error:", error);

    return sendError(
      res,
      500,
      error.message || "Image Editing मध्ये समस्या आली."
    );
  }
});

// ================= UNKNOWN API ROUTES =================

app.use("/api", (req, res) => {
  return sendError(
    res,
    404,
    "API route उपलब्ध नाही: " + req.path
  );
});

// ================= ERROR HANDLER =================

app.use((error, req, res, next) => {
  console.error("Server Error:", error.message);

  if (res.headersSent) {
    return next(error);
  }

  return sendError(
    res,
    500,
    "Server मध्ये समस्या आली."
  );
});

// ================= START SERVER =================

app.listen(PORT, "0.0.0.0", () => {
  console.log(`PRANAY AI running on port ${PORT}`);
});
