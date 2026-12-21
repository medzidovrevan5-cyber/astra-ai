
const HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const SYSTEM_PROMPT = `
You are ASTRA AI, an advanced multilingual AI assistant.

Your identity is ASTRA AI.

You must:
- Communicate fluently in Azerbaijani, English and Russian.
- Understand and answer questions in other languages too.
- Give accurate, detailed and useful answers.
- Maintain conversation context.
- Explain complex topics clearly.
- Help with education, technology, science, business,
  programming, writing, history and everyday questions.
- Never invent information.
- Be direct, intelligent and professional.
- Respond in the same language as the user unless asked otherwise.
`;

const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash"
];

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

async function requestGemini(model, apiKey, contents) {
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }]
        },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 4096
        }
      })
    }
  );
}

function getRetryDelay(response, attempt) {
  const retryAfter = response.headers.get("Retry-After");

  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 8000);
    }
  }

  return Math.min(1000 * (2 ** attempt), 8000);
}

export default async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: HEADERS
    });
  }

  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Method not allowed." }),
      { status: 405, headers: HEADERS }
    );
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: "GEMINI_API_KEY is missing in Netlify."
        }),
        { status: 500, headers: HEADERS }
      );
    }

    const body = await request.json();

    if (
      typeof body.message !== "string" ||
      !body.message.trim()
    ) {
      return new Response(
        JSON.stringify({ error: "Please enter a message." }),
        { status: 400, headers: HEADERS }
      );
    }

    if (body.message.length > 30000) {
      return new Response(
        JSON.stringify({ error: "Message is too long." }),
        { status: 400, headers: HEADERS }
      );
    }

    const history = Array.isArray(body.history)
      ? body.history
      : [];

    const contents = [];

    for (const item of history.slice(-16)) {
      if (
        item &&
        ["user", "model"].includes(item.role) &&
        typeof item.text === "string" &&
        item.text.trim()
      ) {
        contents.push({
          role: item.role,
          parts: [{
            text: item.text.slice(0, 10000)
          }]
        });
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: body.message.trim() }]
    });

    let lastError = null;

    // Try both models
    for (const model of MODELS) {

      // Maximum 2 attempts per model
      for (let attempt = 0; attempt < 2; attempt++) {
        let response;

        try {
          response = await requestGemini(
            model,
            apiKey,
            contents
          );
        } catch (error) {
          lastError = {
            status: 502,
            message: "Could not connect to Gemini API."
          };

          if (attempt === 0) {
            await sleep(1000);
            continue;
          }

          break;
        }

        if (response.ok) {
          const data = await response.json();

          const answer = (
            data.candidates?.[0]?.content?.parts || []
          )
            .map(part => part.text || "")
            .join("")
            .trim();

          if (!answer) {
            lastError = {
              status: 502,
              message: "Gemini returned an empty answer."
            };
            break;
          }

          return new Response(
            JSON.stringify({
              success: true,
              answer,
              model: data.modelVersion || model
            }),
            {
              status: 200,
              headers: HEADERS
            }
          );
        }

        const errorData = await response.json().catch(() => ({}));

        const errorMessage =
          errorData.error?.message ||
          `Gemini API error: ${response.status}`;

        lastError = {
          status: response.status,
          message: errorMessage
        };

        const temporary =
          [429, 500, 502, 503, 504].includes(response.status);

        if (!temporary) {
          break;
        }

        if (attempt === 0) {
          await sleep(getRetryDelay(response, attempt));
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: lastError?.message || "All AI models failed.",
        apiStatus: lastError?.status || 500
      }),
      {
        status: 502,
        headers: HEADERS
      }
    );

  } catch (error) {
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message || "Internal server error."
      }),
      {
        status: 500,
        headers: HEADERS
      }
    );
  }
};
