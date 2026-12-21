const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const TEXT_MODEL = "gemini-3.8-flash";
const IMAGE_MODEL = "gemini-3.1-flash-image";

const instructions = {
  chat: "You are ASTRA AI, a highly capable multilingual assistant. Answer accurately, clearly and helpfully. Respond in the user's language.",
  translate: "You are ASTRA AI Translator. Translate the user's text accurately. Preserve meaning, tone and formatting. Return the translation without unnecessary explanations.",
  write: "You are ASTRA AI Writer. Create high-quality essays, emails, articles, descriptions and other texts. Follow the requested language, tone and length.",
  document: "You are ASTRA AI Document Analyst. Carefully analyze the supplied document. Summarize, explain, extract information and answer questions based on its contents. Never invent document details."
};

function json(statusCode, body) {
  return {
    statusCode,
    headers,
    body: JSON.stringify(body)
  };
}

async function callGemini(model, payload, apiKey) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(payload)
    }
  );

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(
      data?.error?.message || "Gemini API request failed"
    );
    error.status = response.status;
    throw error;
  }

  return data;
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  if (event.httpMethod !== "POST") {
    return json(405, { success: false, error: "Method not allowed" });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return json(500, {
        success: false,
        error: "GEMINI_API_KEY Netlify-də təyin edilməyib."
      });
    }

    const body = JSON.parse(event.body || "{}");
    const mode = body.mode || "chat";
    const message = String(body.message || "").trim();
    const history = Array.isArray(body.history) ? body.history : [];
    const document = body.document || null;

    if (!message && !document) {
      return json(400, {
        success: false,
        error: "Mesaj boş ola bilməz."
      });
    }

    if (!Object.hasOwn(instructions, mode) && mode !== "image") {
      return json(400, {
        success: false,
        error: "Naməlum funksiya."
      });
    }

    // IMAGE GENERATION
    if (mode === "image") {
      if (!message) {
        return json(400, {
          success: false,
          error: "Şəkil təsvirini yaz."
        });
      }

      const result = await callGemini(
        IMAGE_MODEL,
        {
          contents: [{
            role: "user",
            parts: [{ text: message }]
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
          }
        },
        apiKey
      );

      const parts =
        result.candidates?.[0]?.content?.parts || [];

      const imagePart = parts.find(
        p => p.inlineData?.data
      );

      const textPart = parts.find(p => p.text);

      if (!imagePart) {
        return json(502, {
          success: false,
          error: textPart?.text || "Şəkil generasiya olunmadı."
        });
      }

      return json(200, {
        success: true,
        mode: "image",
        answer: textPart?.text || "Şəkil hazırdır.",
        image: `data:${imagePart.inlineData.mimeType || "image/png"};base64,${imagePart.inlineData.data}`
      });
    }

    // TEXT AND DOCUMENT MODES
    const contents = history
      .slice(-12)
      .filter(item =>
        ["user", "model"].includes(item.role) &&
        typeof item.text === "string"
      )
      .map(item => ({
        role: item.role,
        parts: [{ text: item.text.slice(0, 12000) }]
      }));

    const parts = [{
      text: `${instructions[mode]}\n\nUser message:\n${message || "Analyze the uploaded document."}`
    }];

    if (document) {
      if (
        document.mimeType !== "application/pdf" ||
        typeof document.data !== "string" ||
        document.data.length > 18_000_000
      ) {
        return json(400, {
          success: false,
          error: "Yalnız 15 MB-dan kiçik PDF faylları qəbul edilir."
        });
      }

      parts.push({
        inlineData: {
          mimeType: "application/pdf",
          data: document.data
        }
      });
    }

    contents.push({
      role: "user",
      parts
    });

    const result = await callGemini(
      TEXT_MODEL,
      { contents },
      apiKey
    );

    const answer = (
      result.candidates?.[0]?.content?.parts || []
    )
      .filter(p => p.text)
      .map(p => p.text)
      .join("\n");

    if (!answer) {
      throw new Error("Gemini boş cavab qaytardı.");
    }

    return json(200, {
      success: true,
      mode,
      answer,
      model: TEXT_MODEL
    });

  } catch (error) {
    console.error("ASTRA ERROR:", error);

    return json(error.status || 500, {
      success: false,
      error: error.message || "Naməlum server xətası.",
      apiStatus: error.status || null
    });
  }
};
