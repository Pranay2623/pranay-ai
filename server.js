
// PDF UPLOAD AND ASK AI
app.post("/api/pdf", async (req, res) => {
  try {
    const { pdf, question } = req.body;

    if (!pdf || !question || !question.trim()) {
      return res.status(400).json({
        error: "PDF आणि प्रश्न दोन्ही आवश्यक आहेत."
      });
    }

    if (pdf.length > 8 * 1024 * 1024) {
      return res.status(413).json({
        error: "PDF फाईल 6 MB पेक्षा लहान ठेवा."
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              {
                inlineData: {
                  mimeType: "application/pdf",
                  data: pdf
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
      console.error("PDF API Error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "PDF वाचता आला नाही."
      });
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("") || "उत्तर मिळाले नाही.";

    res.json({ text: answer });

  } catch (error) {
    console.error("PDF Error:", error);
    res.status(500).json({
      error: "PDF सेवा सध्या उपलब्ध नाही."
    });
  }
});
