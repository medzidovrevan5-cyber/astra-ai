const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const API_URL = "https://generativelanguage.googleapis.com/v1beta";

const TEXT_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

const IMAGE_MODEL = "gemini-3.1-flash-image";
const TIMEOUT_MS = 25000;

const INSTRUCTIONS = {
  chat: `You are ASTRA AI, a helpful, accurate multilingual AI assistant.
Answer in the language used by the user.
Be clear, logical, honest and useful.
Never invent facts. Explain uncertainty when necessary.`,

  translate: `You are ASTRA AI Translator.
Translate accurately into the requested language.
Preserve meaning, tone, formatting and context.
Do not add unnecessary explanations.`,

  write: `You are ASTRA AI Writer.
Write high-quality essays, articles, emails, stories and descriptions.
Follow the requested language, tone, structure and length.
Produce polished and original writing.`,

  document: `You are ASTRA AI Document Analyst.
Analyze attached PDF documents carefully.
Summarize, explain, extract information and answer questions.
Never invent information not present in the document.`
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

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    TIMEOUT_MS
  );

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
  const url =
    `${API_URL}/models/${model}:generateContent`;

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
      data?.error?.message ||
      `Gemini API xətası: HTTP ${res.status}`
    );

    error.status = res.status;
    throw error;
  }

  if (!data) {
    throw new Error("Gemini API düzgün JSON qaytarmadı.");
  }

  return data;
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

      return { result, model };

    } catch (error) {
      lastError = error;

      // Yalnız model tapılmadıqda növbəti modelə keç.
      if (error.status !== 404) {
        throw error;
      }
    }
  }

  throw lastError || new Error("Gemini modeli tapılmadı.");
}

async function generateImage(prompt, apiKey) {
  const res = await fetchWithTimeout(
    `${API_URL}/interactions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        input: prompt
      })
    }
  );

  const raw = await res.text();
  const data = parseJson(raw);

  if (!res.ok) {
    const error = new Error(
      data?.error?.message ||
      `Şəkil API xətası: HTTP ${res.status}`
    );

    error.status = res.status;
    throw error;
  }

  const outputImage = data?.output_image;

  if (outputImage?.data) {
    return {
      image: `data:${outputImage.mime_type || "image/png"};base64,${outputImage.data}`,
      answer: data.output_text || "Şəkil yaradıldı."
    };
  }

  const steps = data?.steps || [];

  for (const step of steps) {
    for (const item of step.content || []) {
      if (item.type === "image" && item.data) {
        return {
          image: `data:${item.mime_type || "image/png"};base64,${item.data}`,
          answer: data.output_text || "Şəkil yaradıldı."
        };
      }
    }
  }

  throw new Error(
    data?.output_text || "Model şəkil qaytarmadı."
  );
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
        error: "GEMINI_API_KEY Netlify-də təyin edilməyib."
      });
    }

    const body = parseJson(event.body || "");

    if (!body || typeof body !== "object") {
      return response(400, {
        success: false,
        error: "JSON formatı düzgün deyil."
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
        error: "Naməlum rejim seçilib."
      });
    }

    if (!message && !document) {
      return response(400, {
        success: false,
        error: "Mesaj və ya sənəd göndərilməlidir."
      });
    }

    // ŞƏKİL YARATMA
    if (mode === "image") {
      if (!message) {
        return response(400, {
          success: false,
          error: "Şəkil təsvirini yaz."
        });
      }

      const generated = await generateImage(
        message,
        apiKey
      );

      return response(200, {
        success: true,
        mode: "image",
        answer: generated.answer,
        image: generated.image,
        model: IMAGE_MODEL
      });
    }

    // SƏS REJİMİ
    const activeMode = mode === "voice"
      ? "chat"
      : mode;

    // PDF YOXLAMASI
    if (document) {
      if (
        document.mimeType !== "application/pdf" ||
        typeof document.data !== "string" ||
        !document.data.length
      ) {
        return response(400, {
          success: false,
          error: "Düzgün PDF göndərilməyib."
        });
      }

      if (document.data.length > 5600000) {
        return response(413, {
          success: false,
          error: "PDF çox böyükdür. 4 MB-dan kiçik fayl göndər."
        });
      }
    }

    // SÖHBƏT TARİXÇƏSİ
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

    // İSTİFADƏÇİNİN YENİ MESAJI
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
      return response(502, {
        success: false,
        error: "Model mətn cavabı qaytarmadı."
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

    if (error.name === "AbortError") {
      return response(504, {
        success: false,
        error: "Gemini cavabı 25 saniyə ərzində gəlmədi. Yenidən cəhd et."
      });
    }

    return response(error.status || 500, {
      success: false,
      error: error.message || "Naməlum server xətası.",
      apiStatus: error.status || null
    });
  }
};
