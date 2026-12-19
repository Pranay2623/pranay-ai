
const express = require("express");
const dotenv = require("dotenv");
const { GoogleGenerativeAI } = require("@google/generative-ai");

dotenv.config();

const app = express();
app.use(express.json());
app.use(express.static("public"));

const ai = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

app.post("/api/chat", async (req, res) => {
  const startTime = Date.now();

  try {
    const model = ai.getGenerativeModel({
      model: "gemini-3.8-flash"
    });

    let result;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await model.generateContent(req.body.message);
        break;
      } catch (error) {
        if (error.status !== 503 || attempt === 2) {
          throw error;
        }

        await new Promise(resolve =>
          setTimeout(resolve, 1000 * Math.pow(2, attempt))
        );
      }
    }

    console.log(
      "AI Response Time:",
      (Date.now() - startTime) / 1000,
      "seconds"
    );

    res.json({ reply: result.response.text() });

  } catch (error) {
    console.error("AI Error:", error);

    console.log(
      "Failed Request Time:",
      (Date.now() - startTime) / 1000,
      "seconds"
    );

    res.status(500).json({
      error: "AI सध्या व्यस्त आहे. पुन्हा प्रयत्न करा."
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`PRANAY AI running on ${PORT}`));

