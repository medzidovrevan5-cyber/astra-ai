
export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      answer: "Yalnız POST sorğusu qəbul edilir."
    });
  }

  try {
    const API_KEY = process.env.GEMINI_API_KEY;

    if (!API_KEY) {
      return res.status(500).json({
        success: false,
        answer: "GEMINI_API_KEY Vercel-də əlavə edilməyib."
      });
    }

    const { mode = "chat", message, history = [] } = req.body || {};

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        success: false,
        answer: "Zəhmət olmasa mesaj yaz."
      });
    }

    const instructions = {
      chat: `Sən ASTRAL AI adlı ağıllı, dəqiq və çoxdilli süni intellekt köməkçisisən.
İstifadəçinin dilində cavab ver. Məlumatları aydın, məntiqli və dürüst izah et.
Bilmədiyin məlumatı uydurma.`,

      translate: `Sən ASTRAL AI tərcüməçisisən.
İstifadəçinin mətnini tələb etdiyi dilə dəqiq tərcümə et.
Hədəf dil göstərilməyibsə, hansı dilə tərcümə edilməli olduğunu soruş.
Lazımsız izah əlavə etmə.`,

      write: `Sən ASTRAL AI yazı köməkçisisən.
Məqalə, məktub, esse, təqdimat, reklam mətni və digər yazıları peşəkar hazırla.
İstifadəçinin tələb etdiyi üsluba və dilə əməl et.`
    };

    if (!instructions[mode]) {
      return res.status(400).json({
        success: false,
        answer: "Belə funksiya mövcud deyil."
      });
    }

    const contents = [];

    if (Array.isArray(history)) {
      for (const item of history.slice(-20)) {
        if (
          item &&
          typeof item.content === "string" &&
          ["user", "assistant", "model"].includes(item.role)
        ) {
          contents.push({
            role: item.role === "user" ? "user" : "model",
            parts: [{ text: item.content }]
          });
        }
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: message }]
    });

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" +
        encodeURIComponent(API_KEY),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: instructions[mode] }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 4096
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        answer:
          data?.error?.message ||
          "Gemini API sorğusu uğursuz oldu."
      });
    }

    const answer = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return res.status(502).json({
        success: false,
        answer: "AI cavab yarada bilmədi. Yenidən yoxla."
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
      answer: "Server xətası: " + error.message
    });
  }
}
