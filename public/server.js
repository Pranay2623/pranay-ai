const express = require("express");
const dotenv = require("dotenv");
const { GoogleGenerativeAI } = require("@google/generative-ai");

dotenv.config();

const app = express();
app.use(express.json());
app.use(express.static("public"));

const ai = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

app.post("/api/chat", async (req, res) => {
  try {
    const model = ai.getGenerativeModel({ model: "gemini-2.0-flash" });
    const result = await model.generateContent(req.body.message);
    res.json({ reply: result.response.text() });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "AI उत्तर देऊ शकले नाही. पुन्हा प्रयत्न करा." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`PRANAY AI running on ${PORT}`));
