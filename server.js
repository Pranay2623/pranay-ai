
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const app = express();

app.use(express.json({ limit: "10mb" }));
app.use(express.static("public"));

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = "gemini-3.5-flash-lite";

// HEALTH CHECK
app.get("/api/health", (req, res) => {
  res.json({ status: "PRANAY AI is running" });
});

// CHAT
app.post("/api/chat", async (req, res) => {
  try {
    const message = req.body.message;

    if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message रिकामा आहे." });
    }

    if (!API_KEY) {
      return res.status(500).json({ error: "Gemini API Key सेट केलेली नाही." });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: message }] }]
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Chat API Error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "Chat Error"
      });
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("") || "उत्तर मिळाले नाही.";

    res.json({ text: answer });

  } catch (error) {
    console.error("Chat Error:", error);
    res.status(500).json({ error: "Chat सेवा उपलब्ध नाही." });
  }
});

// FREE IMAGE GENERATION - POLLINATIONS CLASSIC
app.post("/api/image", async (req, res) => {
  try {
    const prompt = req.body.prompt;

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({
        error: "Image prompt लिहा."
      });
    }

    if (prompt.length > 1500) {
      return res.status(400).json({
        error: "Prompt खूप मोठा आहे. कृपया छोटा Prompt लिहा."
      });
    }

    const imageUrl =
      "https://image.pollinations.ai/prompt/" +
      encodeURIComponent(prompt) +
      "?width=768&height=768";

    const response = await fetch(imageUrl);

    if (!response.ok) {
      console.error("Pollinations Error:", response.status);

      return res.status(502).json({
        error: "Image तयार झाली नाही. थोड्या वेळाने पुन्हा प्रयत्न करा."
      });
    }

    const contentType = response.headers.get("content-type") || "";

    if (!contentType.startsWith("image/")) {
      return res.status(502).json({
        error: "Image सेवा सध्या उपलब्ध नाही."
      });
    }

    const imageBuffer = Buffer.from(await response.arrayBuffer());

    res.json({
      image: `data:${contentType};base64,${imageBuffer.toString("base64")}`
    });

  } catch (error) {
    console.error("Image Error:", error);

    res.status(500).json({
      error: "Image तयार करताना समस्या आली. पुन्हा प्रयत्न करा."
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

    if (!API_KEY) {
      return res.status(500).json({
        error: "Gemini API Key सेट केलेली नाही."
      });
    }

    if (!pdf.startsWith("data:application/pdf;base64,")) {
      return res.status(400).json({
        error: "योग्य PDF फाईल निवडा."
      });
    }

    const base64 = pdf.replace(
      /^data:application\/pdf;base64,/,
      ""
    );

    if (base64.length > 8 * 1024 * 1024) {
      return res.status(413).json({
        error: "PDF खूप मोठा आहे."
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              {
                inlineData: {
                  mimeType: "application/pdf",
                  data: base64
                }
              },
              { text: question }
            ]
          }]
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("PDF API Error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "PDF वाचता आला नाही."
      });
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("") || "PDF मधून उत्तर मिळाले नाही.";

    res.json({ text: answer });

  } catch (error) {
    console.error("PDF Error:", error);

    res.status(500).json({
      error: "PDF वाचताना समस्या आली."
    });
  }
});

// SERVER START
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`PRANAY AI running on ${PORT}`);
});
