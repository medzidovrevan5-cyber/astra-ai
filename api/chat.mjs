
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

const INSTRUCTIONS = {
  chat: `Sən ASTRAL AI adlı ağıllı, dürüst və çoxdilli süni intellekt köməkçisisən.
İstifadəçinin dilində cavab ver. Suallara dəqiq, məntiqli və aydın cavab hazırla.
Bilmədiyin məlumatı uydurma.`,

  translate: `Sən ASTRAL AI tərcüməçisisən.
Mətni istifadəçinin istədiyi dilə dəqiq tərcümə et.
Hədəf dil göstərilməyibsə, hansı dilə tərcümə edilməli olduğunu soruş.
Tərcümədən başqa lazımsız izah yazma.`,

  write: `Sən ASTRAL AI peşəkar yazı köməkçisisən.
Məqalə, esse, məktub, təqdimat, reklam və digər mətnləri hazırla.
İstifadəçinin istədiyi dilə, üsluba və formata əməl et.`
};

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      answer: "Bu sorğu metodu dəstəklənmir."
    });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        success: false,
        answer: "GEMINI_API_KEY Vercel-də tapılmadı. Environment Variables parametrlərini yoxla."
      });
    }

    const body = req.body || {};
    const mode = body.mode || "chat";
    const message = body.message;
    const history = Array.isArray(body.history) ? body.history : [];

    if (!INSTRUCTIONS[mode]) {
      return res.status(400).json({
        success: false,
        answer: "Seçilmiş funksiya mövcud deyil."
      });
    }

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        success: false,
        answer: "Mesaj boş ola bilməz."
      });
    }

    const contents = [];

    for (const item of history.slice(-20)) {
      if (
        item &&
        typeof item.content === "string" &&
        item.content.trim() &&
        ["user", "assistant", "model"].includes(item.role)
      ) {
        contents.push({
          role: item.role === "user" ? "user" : "model",
          parts: [{ text: item.content }]
        });
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: message.trim() }]
    });

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: INSTRUCTIONS[mode] }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 4096
          }
        }),
        signal: AbortSignal.timeout(50000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(502).json({
        success: false,
        answer: data?.error?.message || "Gemini API sorğusu uğursuz oldu."
      });
    }

    const answer = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return res.status(502).json({
        success: false,
        answer: "AI cavab qaytarmadı. Yenidən yoxla."
      });
    }

    return res.status(200).json({
      success: true,
      mode,
      answer
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      answer: error.name === "TimeoutError"
        ? "Sorğu vaxtı bitdi. Bir az sonra yenidən yoxla."
        : "Server xətası: " + error.message
    });
  }
}
