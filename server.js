
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(express.static("public"));

const API_KEY = process.env.GEMINI_API_KEY;

app.get("/api/health", (req, res) => {
  res.json({ status: "PRANAY AI is running" });
});

// TEXT CHAT
app.post("/api/chat", async (req, res) => {
  try {
    const message = req.body.message;

    if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message रिकामा आहे." });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`,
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
        error: data.error?.message || "Gemini Chat Error"
      });
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("") || "उत्तर मिळाले नाही.";

    res.json({ text: answer });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Chat सेवा सध्या उपलब्ध नाही." });
  }
});

// IMAGE GENERATION
app.post("/api/image", async (req, res) => {
  try {
    const prompt = req.body.prompt;

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({ error: "Image prompt लिहा." });
    }

    if (prompt.length > 2000) {
      return res.status(400).json({
        error: "Prompt 2000 अक्षरांपेक्षा कमी ठेवा."
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-image:generateContent?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseModalities: ["IMAGE"]
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Image API Error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "Image Generation Error"
      });
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find(p => p.inlineData?.data);

    if (!imagePart) {
      console.error("No image in response:", data);
      return res.status(500).json({
        error: "Image तयार झाली नाही. दुसरा Prompt वापरून पाहा."
      });
    }

    res.json({
      image: `data:${imagePart.inlineData.mimeType || "image/png"};base64,${imagePart.inlineData.data}`
    });

  } catch (error) {
    console.error("Image Error:", error);
    res.status(500).json({
      error: "Image सेवा सध्या उपलब्ध नाही."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`PRANAY AI running on ${PORT}`);
});
