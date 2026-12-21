
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
app.use(express.json({ limit: "20mb" }));
app.use(express.static("public"));

const API_KEY = process.env.GEMINI_API_KEY;
const IMAGE_MODEL = "gemini-3.1-flash-lite-image";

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
      return res.status(response.status).json({
        error: data.error?.message || "Gemini Chat Error"
      });
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("") || "उत्तर मिळाले नाही.";

    res.json({ text: answer });

  } catch (error) {
    console.error("Chat Error:", error);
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
      `https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:generateContent?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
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
      return res.status(500).json({
        error: "Image तयार झाली नाही. दुसरा Prompt वापरा."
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

// AI IMAGE EDITING
app.post("/api/edit-image", async (req, res) => {
  try {
    const { image, prompt } = req.body;

    if (!image || !prompt?.trim()) {
      return res.status(400).json({
        error: "फोटो आणि बदलाची सूचना आवश्यक आहे."
      });
    }

    if (prompt.length > 3000) {
      return res.status(400).json({
        error: "सूचना 3000 अक्षरांपेक्षा कमी ठेवा."
      });
    }

    const match = image.match(
      /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i
    );

    if (!match) {
      return res.status(400).json({
        error: "JPG, PNG किंवा WEBP फोटो अपलोड करा."
      });
    }

    const mimeType = match[1].toLowerCase().replace("jpg", "jpeg");
    const base64Data = match[2];

    if (base64Data.length > 14 * 1024 * 1024) {
      return res.status(413).json({
        error: "फोटो खूप मोठा आहे. छोटा फोटो अपलोड करा."
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:generateContent?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Data
                }
              },
              {
                text: `Edit the uploaded image according to this instruction: ${prompt}. Preserve the original person's identity, face, pose and all details not requested to change. Make the requested changes naturally and return the edited image.`
              }
            ]
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Image Edit API Error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "Image Editing Error"
      });
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find(
      p => p.inlineData?.data || p.inline_data?.data
    );

    if (!imagePart) {
      return res.status(502).json({
        error: "AI कडून edited फोटो मिळाला नाही. पुन्हा प्रयत्न करा."
      });
    }

    const output = imagePart.inlineData || imagePart.inline_data;

    res.json({
      success: true,
      image: `data:${output.mimeType || output.mime_type || "image/png"};base64,${output.data}`
    });

  } catch (error) {
    console.error("Image Editing Error:", error);
    res.status(500).json({
      error: "फोटो बदलताना अडचण आली. पुन्हा प्रयत्न करा."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`PRANAY AI running on ${PORT}`);
});
