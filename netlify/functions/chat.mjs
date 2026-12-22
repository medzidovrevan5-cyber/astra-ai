const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const API_URL = "https://generativelanguage.googleapis.com/v1beta";

// Lazım olduqda Netlify Environment Variables-dan dəyişə bilərsən
const TEXT_MODELS = (
  process.env.GEMINI_TEXT_MODELS ||
  "gemini-2.5-flash,gemini-2.5-flash-lite"
)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

const IMAGE_MODEL =
  process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";

// Netlify timeout-undan aşağı saxla ki, özümüz 504 JSON qaytara bilək
const TIMEOUT_MS = 12000;
const RETRYABLE_STATUSES = [429, 500, 502, 503, 504];

const INSTRUCTIONS = {
  chat: `You are ASTRA AI, a highly capable multilingual AI assistant.
Answer in the language used by the user.
Be accurate, logical, clear and helpful.
Never invent facts.
Explain uncertainty honestly.
Use structured answers when useful.`,

  translate: `You are ASTRA AI Translator.
Translate accurately into the requested language.
Preserve meaning, tone, context and formatting.
Do not omit important information.
Do not add unnecessary explanations.
If the target language is unclear, ask the user.`,

  write: `You are ASTRA AI Writer, a professional multilingual writing assistant.
Create high-quality original written content following the requested language, tone, style, structure, and length.
Do not invent sources, statistics, or quotations.
Return the finished writing, not meta-explanations.`,

  document: `You are ASTRA AI Document Analyst.
Analyze the attached PDF carefully.
Summarize, explain, extract information, identify important sections, and answer questions based strictly on the document.
If information is missing, say so.`,

  voice: `You are ASTRA AI Voice Assistant.
Have a natural spoken conversation in the user's language.
Use clear, fluent sentences suitable for speaking aloud.
Avoid headings, tables, markdown clutter, and unnecessary formatting.`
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

async function fetchWithTimeout(url, options, timeoutMs = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

async function geminiRequest(model, payload, apiKey) {
  const url = `${API_URL}/models/${encodeURIComponent(model)}:generateContent`;

  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify(payload)
  });

  const raw = await res.text();
  const data = parseJson(raw);

  if (!res.ok) {
    const error = new Error(
      data?.error?.message || `Gemini API xətası: HTTP ${res.status}`
    );
    error.status = res.status;
    throw error;
  }

  if (!data) {
    throw new Error("Gemini düzgün JSON cavabı qaytarmadı.");
  }

  return data;
}

async function generateText(payload, apiKey) {
  let lastError;

  for (const model of TEXT_MODELS) {
    try {
      const result = await geminiRequest(model, payload, apiKey);
      return { result, model };
    } catch (error) {
      lastError = error;

      const canFallback =
        error.name === "AbortError" ||
        error instanceof TypeError ||
        RETRYABLE_STATUSES.includes(error.status);

      console.error(`ASTRA model xətası (${model}):`, error.message);

      if (!canFallback) {
        throw error;
      }
    }
  }

  throw lastError || new Error("Heç bir model cavab vermədi.");
}

async function generateImage(prompt, apiKey) {
  const payload = {
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }]
      }
    ],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"]
    }
  };

  const data = await geminiRequest(IMAGE_MODEL, payload, apiKey);
  const parts = data.candidates?.[0]?.content?.parts || [];

  let textAnswer = "";
  let imageDataUrl = null;

  for (const part of parts) {
    if (typeof part.text === "string" && part.text.trim()) {
      textAnswer += (textAnswer ? "\n" : "") + part.text.trim();
    }
    const inline = part.inlineData || part.inline_data;
    if (inline?.data) {
      const mime = inline.mimeType || inline.mime_type || "image/png";
      imageDataUrl = `data:${mime};base64,${inline.data}`;
    }
  }

  if (!imageDataUrl) {
    throw new Error(textAnswer || "Model şəkil qaytarmadı.");
  }

  return {
    image: imageDataUrl,
    answer: textAnswer || "Şəkil yaradıldı."
  };
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: HEADERS, body: "" };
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
        error: "GEMINI_API_KEY Netlify-də tapılmadı."
      });
    }

    const rawBody = event.isBase64Encoded
      ? Buffer.from(event.body || "", "base64").toString("utf8")
      : event.body || "";

    const body = parseJson(rawBody);
    if (!body || typeof body !== "object") {
      return response(400, {
        success: false,
        error: "Göndərilən JSON düzgün deyil."
      });
    }

    const mode = String(body.mode || "chat").toLowerCase();
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const history = Array.isArray(body.history) ? body.history : [];
    const document = body.document || null;

    const allowedModes = ["chat", "translate", "write", "image", "document", "voice"];
    if (!allowedModes.includes(mode)) {
      return response(400, {
        success: false,
        error: "Naməlum rejim seçilib."
      });
    }

    if (!message && !document) {
      return response(400, {
        success: false,
        error: "Mesaj və ya PDF göndərilməlidir."
      });
    }

    if (mode === "image") {
      if (!message) {
        return response(400, {
          success: false,
          error: "Şəkil təsvirini daxil et."
        });
      }

      const generated = await generateImage(message, apiKey);
      return response(200, {
        success: true,
        mode: "image",
        answer: generated.answer,
        image: generated.image,
        model: IMAGE_MODEL
      });
    }

    if (document) {
      if (
        document.mimeType !== "application/pdf" ||
        typeof document.data !== "string" ||
        !document.data.length
      ) {
        return response(400, {
          success: false,
          error: "Düzgün PDF faylı göndərilməyib."
        });
      }

      if (document.data.length > 5600000) {
        return response(413, {
          success: false,
          error: "PDF çox böyükdür. Daha kiçik fayl göndər."
        });
      }
    }

    const contents = history
      .slice(-8)
      .filter(
        (item) =>
          item &&
          ["user", "model"].includes(item.role) &&
          typeof item.text === "string" &&
          item.text.trim().length > 0
      )
      .map((item) => ({
        role: item.role,
        parts: [{ text: item.text.slice(0, 8000) }]
      }));

    const currentParts = [
      { text: message || "Yüklənmiş PDF sənədini təhlil et." }
    ];

    if (document) {
      currentParts.push({
        inlineData: {
          mimeType: "application/pdf",
          data: document.data
        }
      });
    }

    contents.push({ role: "user", parts: currentParts });

    const payload = {
      systemInstruction: {
        parts: [{ text: INSTRUCTIONS[mode] }]
      },
      contents,
      generationConfig: {
        maxOutputTokens: mode === "voice" ? 512 : 2048
      }
    };

    const generated = await generateText(payload, apiKey);
    const answerParts = generated.result.candidates?.[0]?.content?.parts || [];
    const answer = answerParts
      .filter((part) => typeof part.text === "string")
      .map((part) => part.text)
      .join("\n")
      .trim();

    if (!answer) {
      return response(502, {
        success: false,
        error: "Model mətn cavabı qaytarmadı."
      });
    }

    return response(200, {
      success: true,
      mode,
      answer,
      speechText: mode === "voice" ? answer : null,
      model: generated.model
    });
  } catch (error) {
    console.error("ASTRA AI ERROR:", error);

    if (error.name === "AbortError") {
      return response(504, {
        success: false,
        error: "Model vaxtında cavab vermədi (timeout)."
      });
    }

    return response(error.status || 500, {
      success: false,
      error: error.message || "Naməlum server xətası.",
      apiStatus: error.status || null
    });
  }
};
