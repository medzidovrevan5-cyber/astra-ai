const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const MODEL = "gemini-3.5-flash-lite";

const API_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const INSTRUCTIONS = {
  chat: `
You are ASTRA AI, a helpful, intelligent and multilingual AI assistant.
Answer questions accurately, clearly and naturally.
Support Azerbaijani, English, Turkish, Russian and other languages.
Use the same language as the user unless requested otherwise.
Be informative, logical and helpful.
`,

  translate: `
You are ASTRA AI Translator.
Your primary task is accurate translation.
Translate the user's text into the language they request.
Preserve the original meaning, tone and formatting.
Do not add unnecessary explanations.
If the target language is unclear, ask the user to specify it.
`,

  write: `
You are ASTRA AI Writer.
Help users write high-quality texts, essays, articles,
emails, letters, descriptions, reports and creative content.
Follow the requested language, tone, style and length.
Make writing clear, natural and well structured.
Do not invent personal facts or commitments.
`
};

function jsonResponse(statusCode, data) {
  return new Response(JSON.stringify(data), {
    status: statusCode,
    headers: HEADERS
  });
}

function getApiKey() {
  try {
    if (
      typeof Netlify !== "undefined" &&
      Netlify.env &&
      typeof Netlify.env.get === "function"
    ) {
      const key = Netlify.env.get("GEMINI_API_KEY");
      if (key) return key;
    }
  } catch (error) {
    // Use process.env as fallback.
  }

  return typeof process !== "undefined"
    ? process.env.GEMINI_API_KEY
    : null;
}

export default async (request) => {

  // CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: HEADERS
    });
  }

  // Only POST requests
  if (request.method !== "POST") {
    return jsonResponse(405, {
      success: false,
      error: "Method not allowed."
    });
  }

  try {

    // Read request
    const body = await request.json();

    const mode = body.mode || "chat";
    const message =
      typeof body.message === "string"
        ? body.message.trim()
        : "";

    // Validate mode
    if (!Object.prototype.hasOwnProperty.call(
      INSTRUCTIONS,
      mode
    )) {
      return jsonResponse(400, {
        success: false,
        error: "Unsupported mode. Use chat, translate or write."
      });
    }

    // Validate message
    if (!message) {
      return jsonResponse(400, {
        success: false,
        error: "Please enter a message."
      });
    }

    if (message.length > 20000) {
      return jsonResponse(413, {
        success: false,
        error: "Message is too long. Maximum 20000 characters."
      });
    }

    // API key
    const apiKey = getApiKey();

    if (!apiKey) {
      return jsonResponse(500, {
        success: false,
        error: "GEMINI_API_KEY is missing in Netlify environment variables."
      });
    }

    // Prepare conversation history
    const history = Array.isArray(body.history)
      ? body.history
          .filter(item =>
            item &&
            typeof item.text === "string" &&
            ["user", "model"].includes(item.role)
          )
          .slice(-10)
          .map(item => ({
            role: item.role,
            parts: [{
              text: item.text.slice(0, 10000)
            }]
          }))
      : [];

    // Add current user message
    const contents = [
      ...history,
      {
        role: "user",
        parts: [{
          text: message
        }]
      }
    ];

    // Request timeout
    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, 20000);

    let response;

    try {

      response = await fetch(API_URL, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },

        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: INSTRUCTIONS[mode]
            }]
          },

          contents: contents,

          generationConfig: {
            temperature: mode === "translate" ? 0.2 : 0.7,
            maxOutputTokens: 4096
          }
        }),

        signal: controller.signal
      });

    } finally {
      clearTimeout(timeout);
    }

    // Read Gemini response
    const raw = await response.text();

    let result;

    try {
      result = JSON.parse(raw);
    } catch {
      throw new Error(
        "Gemini returned an invalid response. HTTP " +
        response.status
      );
    }

    // Check API errors
    if (!response.ok) {
      const apiError =
        result?.error?.message ||
        "Gemini API error. HTTP " + response.status;

      return jsonResponse(response.status, {
        success: false,
        error: apiError
      });
    }

    // Extract AI answer
    const answer = (
      result?.candidates?.[0]?.content?.parts || []
    )
      .map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return jsonResponse(502, {
        success: false,
        error: "Gemini returned an empty answer."
      });
    }

    // Successful response
    return jsonResponse(200, {
      success: true,
      mode: mode,
      answer: answer,
      model: MODEL
    });

  } catch (error) {

    const isTimeout = error.name === "AbortError";

    return jsonResponse(
      isTimeout ? 504 : 500,
      {
        success: false,
        error: isTimeout
          ? "Gemini request timed out. Please try again."
          : (error.message || "Internal server error.")
      }
    );

  }
};
