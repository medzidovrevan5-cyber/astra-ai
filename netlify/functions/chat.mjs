
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const API_URL =
  "https://generativelanguage.googleapis.com/v1beta";

const TEXT_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

const IMAGE_MODEL = "gemini-3.1-flash-image";

const TIMEOUT_MS = 20000;

const RETRYABLE_STATUSES = [
  404, 429, 500, 502, 503, 504
];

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

Your task is to create high-quality original written content.

You can write:
- Essays and academic texts.
- Articles and reports.
- Business documents and proposals.
- Emails and official letters.
- Stories and creative writing.
- Descriptions and presentations.
- Social media posts.

Follow the user's requested language, tone, style,
structure and length.

Use clear paragraphs, appropriate headings
and logical organization.

For academic or factual writing, do not invent
sources, statistics or quotations.

If the user requests a specific format,
follow that format exactly.

Return the finished writing, not an explanation
of how to write it.`,

  document: `You are ASTRA AI Document Analyst.

Analyze the attached PDF carefully.
Summarize, explain, extract information,
identify important sections and answer questions.

Base your answers on the actual document.
Never invent information that is not present.
If information is missing, say so.`,

  voice: `You are ASTRA AI Voice Assistant.

You are having a natural spoken conversation
with the user.

Answer in the language used by the user.
Use natural, fluent and understandable language.
Prefer clear sentences suitable for speaking aloud.
Avoid unnecessary headings, tables and formatting.
Be concise when the question is simple.
Explain complex topics clearly.
Never invent facts.
Maintain the context of the conversation.`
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

  const timer = setTimeout(() => {
    controller.abort();
  }, TIMEOUT_MS);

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
    throw new Error(
      "Gemini düzgün JSON cavabı qaytarmadı."
    );
  }

  return data;
}

// MƏTN YARATMA VƏ ALTERNATİV MODEL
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

      const canFallback =
        error.name === "AbortError" ||
        error instanceof TypeError ||
        RETRYABLE_STATUSES.includes(error.status);

      console.error(
        `ASTRA model xətası (${model}):`,
        error.message
      );

      if (!canFallback) {
        throw error;
      }
    }
  }

  throw lastError ||
    new Error("Heç bir model cavab vermədi.");
}

// ŞƏKİL YARATMA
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

  if (!data) {
    throw new Error("Şəkil API JSON qaytarmadı.");
  }

  if (data.output_image?.data) {
    return {
      image:
        `data:${data.output_image.mime_type || "image/png"};base64,${data.output_image.data}`,
      answer: data.output_text || "Şəkil yaradıldı."
    };
  }

  for (const step of data.steps || []) {
    for (const item of step.content || []) {
      if (item.type === "image" && item.data) {
        return {
          image:
            `data:${item.mime_type || "image/png"};base64,${item.data}`,
          answer: data.output_text || "Şəkil yaradıldı."
        };
      }
    }
  }

  throw new Error(
    data.output_text || "Model şəkil qaytarmadı."
  );
}

// NETLIFY FUNCTION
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
        error: "GEMINI_API_KEY Netlify-də tapılmadı."
      });
    }

    const body = parseJson(event.body || "");

    if (!body || typeof body !== "object") {
      return response(400, {
        success: false,
        error: "Göndərilən JSON düzgün deyil."
      });
    }

    const mode = String(
      body.mode || "chat"
    ).toLowerCase();

    const message =
      typeof body.message === "string"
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
        error: "Mesaj və ya PDF göndərilməlidir."
      });
    }

    // ŞƏKİL REJİMİ
    if (mode === "image") {
      if (!message) {
        return response(400, {
          success: false,
          error: "Şəkil təsvirini daxil et."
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

    // PDF YOXLAMASI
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

    // REJİM SEÇİMİ
    let activeMode = mode;

    if (mode === "document") {
      activeMode = "document";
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
        parts: [
          {
            text: item.text.slice(0, 12000)
          }
        ]
      }));

    // İSTİFADƏÇİNİN MESAJI
    const currentParts = [
      {
        text: message ||
          "Yüklənmiş PDF sənədini təhlil et."
      }
    ];

    // PDF MƏLUMATI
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

    // GEMINI SORĞUSU
    const payload = {
      systemInstruction: {
        parts: [
          {
            text: INSTRUCTIONS[activeMode]
          }
        ]
      },

      contents,

      generationConfig: {
        maxOutputTokens: 4096
      }
    };

    // CAVAB AL
    const generated = await generateText(
      payload,
      apiKey
    );

    const answerParts =
      generated.result.candidates?.[0]?.content?.parts || [];

    const answer = answerParts
      .filter(part =>
        typeof part.text === "string"
      )
      .map(part => part.text)
      .join("\n")
      .trim();

    if (!answer) {
      return response(502, {
        success: false,
        error: "Model mətn cavabı qaytarmadı."
      });
    }

    // BÜTÜN MƏTN REJİMLƏRİNİN CAVABI
    return response(200, {
      success: true,
      mode,
      answer,

      // Səs rejimi üçün frontend bu sahədən istifadə edə bilər.
      speechText: mode === "voice" ? answer : null,

      model: generated.model
    });

  } catch (error) {
    console.error("ASTRA AI ERROR:", error);

    if (error.name === "AbortError") {
      return response(504, {
        success: false,
        error: "Model 20 saniyə ərzində cavab vermədi."
      });
    }

    return response(error.status || 500, {
      success: false,
      error: error.message ||
        "Naməlum server xətası.",
      apiStatus: error.status || null
    });
  }
};
