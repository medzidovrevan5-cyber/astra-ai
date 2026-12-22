const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const API_URL = "https://generativelanguage.googleapis.com/v1beta";
const MODEL = "gemini-3.5-flash-lite";
const TIMEOUT_MS = 22000;

const INSTRUCTIONS = {
  chat: "You are ASTRA AI, a helpful, intelligent multilingual assistant. Answer accurately, clearly and naturally. Respond in the user's language.",
  translate: "You are ASTRA AI Translator. Translate the user's text accurately into the requested language. Preserve meaning, tone and formatting. Do not add unnecessary explanations.",
  write: "You are ASTRA AI Writing Assistant. Write high-quality, coherent and well-structured texts. Follow the user's requested language, style, tone, length and format.",
  voice: "You are ASTRA AI Voice Assistant. Give natural, concise, conversational answers suitable for being read aloud. Avoid unnecessary formatting and symbols.",
  document: "You are ASTRA AI Document Assistant. Carefully analyze the provided document. Summarize, explain or answer questions based only on its content. Clearly state when information is not present."
};

function response(statusCode, data) {
  return {
    statusCode,
    headers: HEADERS,
    body: JSON.stringify(data)
  };
}

function cleanText(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

function getDocument(body) {
  const doc = body.document || body.file || null;

  if (!doc || !doc.data) return null;

  let data = String(doc.data);

  // Remove data URL prefix if the frontend sends one.
  if (data.includes(",")) {
    data = data.split(",").pop();
  }

  return {
    mimeType: doc.mimeType || doc.type || "application/pdf",
    data
  };
}

async function generateText(mode, message, history, document) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY Netlify environment variable is missing.");
  }

  const systemInstruction =
    INSTRUCTIONS[mode] || INSTRUCTIONS.chat;

  const contents = [];

  if (Array.isArray(history)) {
    for (const item of history.slice(-12)) {
      if (!item || !item.text) continue;

      const role = item.role === "model" ? "model" : "user";

      contents.push({
        role,
        parts: [{ text: String(item.text) }]
      });
    }
  }

  const userParts = [];

  if (document) {
    if (document.mimeType !== "application/pdf") {
      throw new Error("Only PDF documents are supported.");
    }

    if (document.data.length > 5600000) {
      throw new Error("PDF file is too large.");
    }

    userParts.push({
      inlineData: {
        mimeType: "application/pdf",
        data: document.data
      }
    });
  }

  userParts.push({
    text: message || (
      document
        ? "Analyze this PDF document and explain its contents."
        : "Hello"
    )
  });

  contents.push({
    role: "user",
    parts: userParts
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let result;

  try {
    const apiResponse = await fetch(
      `${API_URL}/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemInstruction }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048
          }
        }),
        signal: controller.signal
      }
    );

    const raw = await apiResponse.text();

    try {
      result = JSON.parse(raw);
    } catch {
      throw new Error(
        `Google API returned a non-JSON response. HTTP ${apiResponse.status}`
      );
    }

    if (!apiResponse.ok) {
      const message =
        result?.error?.message ||
        `Google API error. HTTP ${apiResponse.status}`;

      throw new Error(message);
    }
  } finally {
    clearTimeout(timeout);
  }

  const answer = result?.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!answer) {
    throw new Error(
      "The AI model returned an empty response. Please try again."
    );
  }

  return answer;
}

export async function handler(event) {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: HEADERS,
      body: ""
    };
  }

  if (event.httpMethod !== "POST") {
    return response(405, {
      error: "Only POST requests are supported."
    });
  }

  try {
    const body = JSON.parse(event.body || "{}");

    const mode = cleanText(body.mode || "chat").toLowerCase();

    const message = cleanText(
      body.message || body.prompt || body.text
    );

    const document = getDocument(body);

    const allowedModes = [
      "chat",
      "translate",
      "write",
      "voice",
      "document"
    ];

    if (!allowedModes.includes(mode)) {
      return response(400, {
        error: "Unsupported mode: " + mode
      });
    }

    if (!message && !document) {
      return response(400, {
        error: "Please enter a message."
      });
    }

    const answer = await generateText(
      mode,
      message,
      body.history,
      document
    );

    return response(200, {
      success: true,
      answer,
      speechText: mode === "voice" ? answer : null,
      model: MODEL
    });

  } catch (error) {
    const message =
      error.name === "AbortError"
        ? "Google API request timed out. Please try again."
        : error.message || "An unexpected server error occurred.";

    return response(500, {
      success: false,
      error: message
    });
  }
}
