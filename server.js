
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(express.static("public"));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

// HEALTH CHECK
app.get("/api/health", (req, res) => {
  res.json({
    status: "PRANAY AI is running",
    chat: "Gemini",
    image: "Cloudflare FLUX"
  });
});

// GEMINI CHAT
app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY Render मध्ये सेट केलेली नाही."
      });
    }

    const message =
      req.body.message ||
      req.body.prompt ||
      req.body.question ||
      req.body.text;

    if (!message || !String(message).trim()) {
      return res.status(400).json({
        error: "कृपया प्रश्न लिहा."
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: String(message)
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 4096
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Gemini Chat Error:", data);

      return res.status(response.status).json({
        error:
          data.error?.message ||
          "Gemini कडून उत्तर मिळाले नाही."
      });
    }

    const reply =
      data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("") || "उत्तर मिळाले नाही.";

    res.json({
      reply,
      answer: reply
    });

  } catch (error) {
    console.error("Chat Error:", error);

    res.status(500).json({
      error: "Chat मध्ये त्रुटी आली."
    });
  }
});

// CLOUDFLARE FLUX IMAGE GENERATION
app.post("/api/image", async (req, res) => {
  try {
    if (!CLOUDFLARE_API_TOKEN || !CLOUDFLARE_ACCOUNT_ID) {
      return res.status(500).json({
        error: "Cloudflare Token किंवा Account ID Render मध्ये सेट केलेला नाही."
      });
    }

    const prompt =
      req.body.prompt ||
      req.body.message ||
      req.body.text;

    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({
        error: "Image साठी Prompt लिहा."
      });
    }

    const cloudflareURL =
      `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    const response = await fetch(cloudflareURL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt: String(prompt),
        steps: 8
      })
    });

    if (!response.ok) {
      const errorText = await response.text();

      console.error("Cloudflare Image Error:", errorText);

      return res.status(response.status).json({
        error: "Cloudflare Image Generation अयशस्वी झाले.",
        details: errorText
      });
    }

    const contentType =
      response.headers.get("content-type") || "";

    let imageData;

    // Cloudflare ने थेट image bytes दिल्यास
    if (contentType.startsWith("image/")) {
      const buffer = Buffer.from(await response.arrayBuffer());

      imageData =
        `data:${contentType};base64,${buffer.toString("base64")}`;
    } else {
      // Cloudflare ने JSON मध्ये image दिल्यास
      const data = await response.json();

      const base64Image = data.result?.image;

      if (!base64Image) {
        console.error("Invalid Cloudflare Response:", data);

        return res.status(500).json({
          error: "Cloudflare कडून Image मिळाली नाही."
        });
      }

      imageData = base64Image.startsWith("data:")
        ? base64Image
        : `data:image/png;base64,${base64Image}`;
    }

    res.json({
      success: true,
      image: imageData,
      message: "Image successfully generated."
    });

  } catch (error) {
    console.error("Image Error:", error);

    res.status(500).json({
      error: "Image तयार करताना त्रुटी आली."
    });
  }
});

// PDF READER
app.post("/api/pdf", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY Render मध्ये सेट केलेली नाही."
      });
    }

    const { pdf, question } = req.body;

    if (!pdf || !question || !String(question).trim()) {
      return res.status(400).json({
        error: "PDF आणि प्रश्न आवश्यक आहेत."
      });
    }

    const base64 = String(pdf).replace(
      /^data:application\/pdf;base64,/,
      ""
    );

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inline_data: {
                    mime_type: "application/pdf",
                    data: base64
                  }
                },
                {
                  text: String(question)
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 4096
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("PDF Gemini Error:", data);

      return res.status(response.status).json({
        error:
          data.error?.message ||
          "PDF वाचता आला नाही."
      });
    }

    const answer =
      data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("") || "PDF मधून उत्तर मिळाले नाही.";

    res.json({
      answer,
      reply: answer
    });

  } catch (error) {
    console.error("PDF Error:", error);

    res.status(500).json({
      error: "PDF वाचताना त्रुटी आली."
    });
  }
});

// SERVER START
app.listen(PORT, () => {
  console.log(`PRANAY AI running on port ${PORT}`);
});
