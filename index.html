
const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const SYSTEM_PROMPT = `
You are ASTRA AI, an intelligent and multilingual AI assistant.

Your rules:
- Communicate naturally and professionally.
- Understand and respond in Azerbaijani, English, Russian and other languages.
- Give accurate, useful and detailed answers.
- Explain complex topics in simple language when necessary.
- Maintain conversation context.
- Never invent facts when uncertain.
- Be respectful, direct and helpful.
- You are ASTRA AI. Do not identify yourself as another assistant.
`;

async function callGemini(model, apiKey, contents) {
  return await fetch(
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
          maxOutputTokens: 4096
        }
      })
    }
  );
}

export default async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers
    });
  }

  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Only POST requests are allowed." }),
      { status: 405, headers }
    );
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: "GEMINI_API_KEY is missing in Netlify."
        }),
        { status: 500, headers }
      );
    }

    const body = await request.json();

    if (
      typeof body.message !== "string" ||
      !body.message.trim()
    ) {
      return new Response(
        JSON.stringify({ error: "Please enter a message." }),
        { status: 400, headers }
      );
    }

    if (body.message.length > 30000) {
      return new Response(
        JSON.stringify({ error: "Message is too long." }),
        { status: 400, headers }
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
          parts: [{ text: item.text.slice(0, 10000) }]
        });
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: body.message.trim() }]
    });

    // Primary model
    let response;

    try {
      response = await callGemini(
        "gemini-3.8-flash",
        apiKey,
        contents
      );
    } catch (error) {
      throw new Error("Could not connect to Gemini API.");
    }

    // Alternative model if primary is overloaded
    if (response.status === 503) {
      response = await callGemini(
        "gemini-3.6-flash",
        apiKey,
        contents
      );
    }

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error?.message ||
        `Gemini API error: ${response.status}`
      );
    }

    const answer = (
      data.candidates?.[0]?.content?.parts || []
    )
      .map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      throw new Error("The AI returned an empty response.");
    }

    return new Response(
      JSON.stringify({
        success: true,
        answer,
        model: data.modelVersion || "Gemini"
      }),
      { status: 200, headers }
    );

  } catch (error) {
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message || "Unknown server error."
      }),
      { status: 500, headers }
    );
  }
};
