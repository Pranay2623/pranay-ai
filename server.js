
const express = require("express");
const dotenv = require("dotenv");
const { GoogleGenerativeAI } = require("@google/generative-ai");

dotenv.config();

const app = express();

app.use(express.json({ limit: "10mb" }));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

// Gemini AI
const genAI = new GoogleGenerativeAI(
  process.env.GEMINI_API_KEY
);

// Health Check
app.get("/api/health", (req, res) => {
  res.json({ status: "PRANAY AI is running" });
});

// CHAT API
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        error: "प्रश्न लिहा."
      });
    }

    const model = genAI.getGenerativeModel({
      model: "gemini-3.5-flash-lite"
    });

    const result = await model.generateContent(message);
    const text = result.response.text();

    res.json({ text });

  } catch (error) {
    console.error("Chat Error:", error.message);

    res.status(500).json({
      error: "उत्तर मिळाले नाही. पुन्हा प्रयत्न करा."
    });
  }
});

// IMAGE GENERATION - CLOUDFLARE FLUX
app.post("/api/image", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({
        error: "Image prompt आवश्यक आहे."
      });
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;

    if (!accountId || !apiToken) {
      return res.status(500).json({
        error: "Cloudflare configuration missing."
      });
    }

    const url =
      `https://api.cloudflare.com/client/v4/accounts/${accountId}` +
      `/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt: prompt.trim(),
        steps: 8
      })
    });

    const contentType = response.headers.get("content-type") || "";

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Cloudflare Error:", errorText);

      return res.status(502).json({
        error: "Image तयार करता आली नाही. Cloudflare API तपासा."
      });
    }

    let imageBase64;

    // Direct image response
    if (contentType.startsWith("image/")) {
      const imageBuffer = Buffer.from(
        await response.arrayBuffer()
      );

      imageBase64 = imageBuffer.toString("base64");

    } else {
      // JSON response containing base64 image
      const data = await response.json();

      if (!data.success || !data.result || !data.result.image) {
        console.error("Invalid image response:", data);

        return res.status(502).json({
          error: "Cloudflare कडून image मिळाली नाही."
        });
      }

      imageBase64 = data.result.image;
    }

    const image = `data:image/jpeg;base64,${imageBase64}`;

    res.json({ image });

  } catch (error) {
    console.error("Image Error:", error.message);

    res.status(500).json({
      error: "Image तयार करताना समस्या आली."
    });
  }
});

// PDF READER
app.post("/api/pdf", async (req, res) => {
  try {
    const { pdf, question } = req.body;

    if (!pdf || !question || !question.trim()) {
      return res.status(400).json({
        error: "PDF आणि प्रश्न आवश्यक आहेत."
      });
    }

    const base64 = pdf.replace(
      /^data:application\/pdf;base64,/,
      ""
    );

    if (base64.length > 8 * 1024 * 1024) {
      return res.status(413).json({
        error: "PDF खूप मोठी आहे. कृपया लहान PDF वापरा."
      });
    }

    const model = genAI.getGenerativeModel({
      model: "gemini-3.5-flash-lite"
    });

    const result = await model.generateContent([
      {
        text: question.trim()
      },
      {
        inlineData: {
          mimeType: "application/pdf",
          data: base64
        }
      }
    ]);

    const text = result.response.text();

    res.json({ text });

  } catch (error) {
    console.error("PDF Error:", error.message);

    res.status(500).json({
      error: "PDF वाचता आली नाही. पुन्हा प्रयत्न करा."
    });
  }
});

// START SERVER
app.listen(PORT, () => {
  console.log(`PRANAY AI running on port ${PORT}`);
});
