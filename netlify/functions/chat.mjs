const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const instructions = {
  chat: "You are ASTRA AI, a helpful multilingual AI assistant. Answer clearly and accurately.",
  translate: "You are ASTRA AI Translator. Translate the user's text accurately. Preserve meaning, tone and formatting. Return the translation without unnecessary explanations.",
  write: "You are ASTRA AI Writing Assistant. Create, improve and edit high-quality texts according to the user's instructions.",
  image: "You are ASTRA AI Vision. Analyze the uploaded image carefully and answer questions about its visible contents. Do not invent details.",
  document: "You are ASTRA AI Document Analyst. Analyze the uploaded PDF document, summarize it, explain important sections and answer questions using its contents.",
  voice: "You are ASTRA AI Voice Assistant. Respond naturally and conversationally to the user's spoken question."
};

export default async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== "POST") {
    return Response.json(
      { error: "POST method required." },
      { status: 405, headers }
    );
  }

  try {
    const apiKey = Netlify.env.get("GEMINI_API_KEY");

    if (!apiKey) {
      throw new Error("Gemini API key is not configured.");
    }

    const body = await request.json();

    const mode = body.mode || "chat";
    const message = body.message || "";
    const file = body.file;

    if (!instructions[mode]) {
      return Response.json(
        { error: "Unknown AI function." },
        { status: 400, headers }
      );
    }

    if (typeof message !== "string" || message.length > 10000) {
      return Response.json(
        { error: "Invalid message." },
        { status: 400, headers }
      );
    }

    if (!message.trim() && !file) {
      return Response.json(
        { error: "Please enter a message or upload a file." },
        { status: 400, headers }
      );
    }

    const parts = [];

    if (message.trim()) {
      parts.push({ text: message.trim() });
    }

    if (file) {
      if (
        typeof file.data !== "string" ||
        typeof file.mimeType !== "string" ||
        file.data.length > 5500000
      ) {
        return Response.json(
          { error: "File is invalid or too large. Maximum size is approximately 4 MB." },
          { status: 400, headers }
        );
      }

      const allowed =
        (mode === "image" && file.mimeType.startsWith("image/")) ||
        (mode === "document" &&
          file.mimeType === "application/pdf");

      if (!allowed) {
        return Response.json(
          { error: "Unsupported file type for this function." },
          { status: 400, headers }
        );
      }

      parts.push({
        inlineData: {
          mimeType: file.mimeType,
          data: file.data
        }
      });
    }

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: instructions[mode] }]
          },
          contents: [{
            role: "user",
            parts
          }],
          generationConfig: {
            maxOutputTokens: 2048
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return Response.json(
        {
          error: data.error?.message || "Gemini API error."
        },
        { status: response.status, headers }
      );
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      throw new Error("AI returned an empty response.");
    }

    return Response.json(
      { answer, mode },
      { status: 200, headers }
    );

  } catch (error) {
    return Response.json(
      { error: error.message || "Server error." },
      { status: 500, headers }
    );
  }
};
