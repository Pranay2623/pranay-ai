
app.post("/api/pdf", async (req, res) => {
  try {
    const { pdf, question } = req.body;

    if (!pdf || !question?.trim()) {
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
        error: "PDF खूप मोठा आहे."
      });
    }

    const model = ai.getGenerativeModel({
      model: "gemini-3.5-flash-lite"
    });

    const result = await model.generateContent([
      {
        inlineData: {
          mimeType: "application/pdf",
          data: base64
        }
      },
      question
    ]);

    res.json({ text: result.response.text() });

  } catch (error) {
    console.error("PDF Error:", error);
    res.status(500).json({
      error: "PDF वाचताना समस्या आली."
    });
  }
});
