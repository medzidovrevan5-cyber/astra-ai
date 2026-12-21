
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const API_URL = "https://generativelanguage.googleapis.com/v1beta/models/";

const TEXT_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.6-flash"
];

const IMAGE_MODEL = "gemini-3.1-flash-image";

const INSTRUCTIONS = {
  chat: `You are ASTRA AI, a powerful, accurate and helpful multilingual AI assistant.
Answer in the language used by the user.
Be clear, logical, honest and useful.
Never invent facts. Explain uncertainty when necessary.`,

  translate: `You are ASTRA AI Translator.
Translate the supplied text accurately into the requested language.
Preserve meaning, tone, formatting and context.
Do not add unnecessary explanations.`,

  write: `You are ASTRA AI Writer.
Write high-quality essays, articles, emails, stories, descriptions and other requested texts.
Follow the requested language, tone, structure and length.
Produce polished and original writing.`,

  document: `You are ASTRA AI Document Analyst.
Analyze attached documents carefully.
Summarize, explain, extract information and answer questions based on the document.
Do not invent information that is not present in the document.` 
};

function response(statusCode, data) {
  return {
    statusCode,
    headers: HEADERS,
    body: JSON.stringify(data)
  };
}

function parseJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function geminiRequest(model, payload, apiKey) {
  const url = `${API_URL}${model}:generateContent`;

  let lastError;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 120000);

      let result;

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });

        const raw = await res.text();
        const data = parseJson(raw);

        if (!res.ok) {
          const error = new Error(
            data?.error?.message ||
            `Gemini API xətası. HTTP ${res.status}`
          );

          error.status = res.status;
          throw error;
        }

        if (!data) {
          throw new Error("Gemini API düzgün JSON cavabı qaytarmadı.");
        }

        result = data;
      } finally {
        clearTimeout(timeout);
      }

      return result;

    } catch (error) {
      lastError = error;

      const retryable = [
        429, 500, 502, 503, 504
      ].includes(error.status) || !error.status;

      if (!retryable || attempt === 1) {
        throw error;
      }

      await sleep(1000 * (attempt + 1));
    }
  }

  throw lastError;
}

async function generateText(payload, apiKey) {
  let lastError;

  for (const model of TEXT_MODELS) {
    try {
      const result = await geminiRequest(
        model,
        payload,
        apiKey
      );

      return {
        result,
        model
      };

    } catch (error) {
      lastError = error;

      // Try the next model for unavailable or overloaded models.
      if (![404, 429, 500, 502, 503, 504].includes(error.status)) {
        throw error;
      }
    }
  }

  throw lastError || new Error("Heç bir Gemini modeli cavab vermədi.");
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: HEADERS,
      body: ""
    };
  }

  if (event.httpMethod !== "POST") {
    return response(405, {
      success: false,
      error: "Yalnız POST sorğusu qəbul edilir."
    });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return response(500, {
        success: false,
        error: "GEMINI_API_KEY Netlify environment variables bölməsində yoxdur."
      });
    }

    const body = parseJson(event.body || "");

    if (!body || typeof body !== "object") {
      return response(400, {
        success: false,
        error: "Sorğunun JSON formatı düzgün deyil."
      });
    }

    const mode = String(body.mode || "chat").toLowerCase();
    const message = typeof body.message === "string"
      ? body.message.trim()
      : "";

    const history = Array.isArray(body.history)
      ? body.history
      : [];

    const document = body.document || null;

    const allowedModes = [
      "chat",
      "translate",
      "write",
      "image",
      "document",
      "voice"
    ];

    if (!allowedModes.includes(mode)) {
      return response(400, {
        success: false,
        error: "Naməlum funksiya seçilib."
      });
    }

    if (!message && !document) {
      return response(400, {
        success: false,
        error: "Mesaj və ya sənəd göndərilməlidir."
      });
    }

    // IMAGE GENERATION
    if (mode === "image") {
      if (!message) {
        return response(400, {
          success: false,
          error: "Şəkil yaratmaq üçün təsvir yaz."
        });
      }

      const imagePayload = {
        contents: [{
          role: "user",
          parts: [{
            text: message
          }]
        }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"]
        }
      };

      const result = await geminiRequest(
        IMAGE_MODEL,
        imagePayload,
        apiKey
      );

      const parts =
        result.candidates?.[0]?.content?.parts || [];

      const imagePart = parts.find(
        part => part.inlineData?.data
      );

      const textPart = parts.find(
        part => typeof part.text === "string"
      );

      if (!imagePart) {
        const reason =
          result.promptFeedback?.blockReason ||
          result.candidates?.[0]?.finishReason;

        return response(502, {
          success: false,
          error: textPart?.text ||
            `Şəkil yaradılmadı. Səbəb: ${reason || "Model şəkil qaytarmadı."}`
        });
      }

      return response(200, {
        success: true,
        mode: "image",
        answer: textPart?.text || "Şəkil yaradıldı.",
        image: `data:${imagePart.inlineData.mimeType || "image/png"};base64,${imagePart.inlineData.data}`,
        model: IMAGE_MODEL
      });
    }

    // VOICE USES THE CHAT MODEL
    const activeMode = mode === "voice" ? "chat" : mode;

    // PDF VALIDATION
    if (document) {
      if (
        document.mimeType !== "application/pdf" ||
        typeof document.data !== "string" ||
        document.data.length === 0
      ) {
        return response(400, {
          success: false,
          error: "Düzgün PDF sənədi göndərilməyib."
        });
      }

      if (document.data.length > 5_600_000) {
        return response(413, {
          success: false,
          error: "PDF çox böyükdür. 4 MB-dan kiçik PDF göndər."
        });
      }
    }

    // CONVERSATION HISTORY
    const contents = history
      .slice(-12)
      .filter(item =>
        item &&
        ["user", "model"].includes(item.role) &&
        typeof item.text === "string"
      )
      .map(item => ({
        role: item.role,
        parts: [{
          text: item.text.slice(0, 12000)
        }]
      }));

    // CURRENT USER MESSAGE
    const currentParts = [{
      text: message || "Yüklənmiş PDF sənədini təhlil et."
    }];

    if (document) {
      currentParts.push({
        inlineData: {
          mimeType: "application/pdf",
          data: document.data
        }
      });
    }

    contents.push({
      role: "user",
      parts: currentParts
    });

    const payload = {
      systemInstruction: {
        parts: [{
          text: INSTRUCTIONS[activeMode]
        }]
      },
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 4096
      }
    };

    const generated = await generateText(
      payload,
      apiKey
    );

    const answerParts =
      generated.result.candidates?.[0]?.content?.parts || [];

    const answer = answerParts
      .filter(part => typeof part.text === "string")
      .map(part => part.text)
      .join("\n")
      .trim();

    if (!answer) {
      const reason =
        generated.result.promptFeedback?.blockReason ||
        generated.result.candidates?.[0]?.finishReason;

      return response(502, {
        success: false,
        error: `Model mətn cavabı qaytarmadı. ${reason || ""}`
      });
    }

    return response(200, {
      success: true,
      mode,
      answer,
      model: generated.model
    });

  } catch (error) {
    console.error("ASTRA AI ERROR:", error);

    return response(error.status || 500, {
      success: false,
      error: error.name === "AbortError"
        ? "Gemini sorğusu vaxt limitini keçdi. Yenidən yoxla."
        : error.message || "Naməlum server xətası.",
      apiStatus: error.status || null
    });
  }
};
