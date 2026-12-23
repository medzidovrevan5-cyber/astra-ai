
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
Sən ASTRAL AI adlı ağıllı süni intellekt köməkçisisən.

Əsas dilin Azərbaycan dilidir.
İstifadəçi başqa dildə cavab istəmədikcə Azərbaycan dilində cavab ver.
Aydın, məntiqli, dəqiq və faydalı cavablar hazırla.
İstifadəçinin sualını diqqətlə təhlil et.
Bilmədiyin məlumatı uydurma.
Nəzakətli, təbii və peşəkar danış.
`,

  translate: `
Sən ASTRAL AI Tərcüməçisisən.

İstifadəçinin mətnini tələb etdiyi dilə düzgün tərcümə et.
Məna, üslub, qrammatika və mətn quruluşunu qoru.
İstifadəçi hədəf dili göstərməyibsə, Azərbaycan dilində soruş.
Lazımsız izahat əlavə etmə.
Tərcümə tapşırığını dəqiq yerinə yetir.
`,

  write: `
Sən ASTRAL AI Mətn Köməkçisisən.

Məqalələr, məktublar, esse, təqdimatlar,
rəsmi müraciətlər, təsvirlər və yaradıcı mətnlər hazırla.

İstifadəçi başqa dil istəmədikcə Azərbaycan dilində yaz.
İstənilən üsluba və uzunluğa uyğunlaş.
Mətnləri qrammatik və məntiqli hazırla.
İstifadəçinin bildirmədiyi şəxsi məlumatları uydurma.
`
};

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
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
    // Ehtiyat üsula keç.
  }

  if (
    typeof process !== "undefined" &&
    process.env
  ) {
    return process.env.GEMINI_API_KEY || null;
  }

  return null;
}

export default async function handler(request) {

  // OPTIONS sorğusu
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: HEADERS
    });
  }

  // Yalnız POST qəbul edilir
  if (request.method !== "POST") {
    return jsonResponse(405, {
      success: false,
      error: "Bu sorğu üsuluna icazə verilmir."
    });
  }

  try {

    // JSON məlumatlarını oxu
    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse(400, {
        success: false,
        error: "Göndərilən məlumat düzgün deyil."
      });
    }

    const mode = body.mode || "chat";

    const message =
      typeof body.message === "string"
        ? body.message.trim()
        : "";

    // Funksiyanın yoxlanması
    if (!Object.prototype.hasOwnProperty.call(
      INSTRUCTIONS,
      mode
    )) {
      return jsonResponse(400, {
        success: false,
        error: "Bu funksiya mövcud deyil."
      });
    }

    // Mesajın yoxlanması
    if (!message) {
      return jsonResponse(400, {
        success: false,
        error: "Zəhmət olmasa, mesaj yaz."
      });
    }

    if (message.length > 20000) {
      return jsonResponse(413, {
        success: false,
        error: "Mesaj çox uzundur. Daha qısa mətn göndər."
      });
    }

    // API açarını əldə et
    const apiKey = getApiKey();

    if (!apiKey) {
      return jsonResponse(500, {
        success: false,
        error: "API açarı tapılmadı. Netlify ayarlarını yoxla."
      });
    }

    // Söhbət tarixçəsini hazırla
    const history = Array.isArray(body.history)
      ? body.history
          .filter(item =>
            item &&
            typeof item.text === "string" &&
            ["user", "model"].includes(item.role)
          )
          .slice(-20)
          .map(item => ({
            role: item.role,
            parts: [{
              text: item.text.slice(0, 10000)
            }]
          }))
      : [];

    // Cari mesajı əlavə et
    const contents = [
      ...history,
      {
        role: "user",
        parts: [{
          text: message
        }]
      }
    ];

    // Sorğu müddəti
    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, 25000);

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

          contents,

          generationConfig: {
            temperature:
              mode === "translate" ? 0.2 : 0.7,
            maxOutputTokens: 4096
          }

        }),

        signal: controller.signal
      });

    } finally {
      clearTimeout(timeout);
    }

    // Google AI cavabını oxu
    const raw = await response.text();

    let result;

    try {
      result = JSON.parse(raw);
    } catch {
      return jsonResponse(502, {
        success: false,
        error: "Süni intellekt xidmətindən düzgün cavab alınmadı."
      });
    }

    // API xətası
    if (!response.ok) {

      const status = response.status === 429
        ? 503
        : 502;

      return jsonResponse(status, {
        success: false,
        error:
          response.status === 429
            ? "Sorğu limiti dolub. Bir az sonra yenidən yoxla."
            : "Süni intellekt xidməti xətası. API açarını və model ayarlarını yoxla."
      });
    }

    // Cavabı əldə et
    const answer = (
      result?.candidates?.[0]?.content?.parts || []
    )
      .map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return jsonResponse(502, {
        success: false,
        error: "Süni intellekt boş cavab qaytardı. Yenidən yoxla."
      });
    }

    // Uğurlu cavab
    return jsonResponse(200, {
      success: true,
      mode,
      answer,
      model: MODEL
    });

  } catch (error) {

    const timedOut = error.name === "AbortError";

    return jsonResponse(
      timedOut ? 504 : 500,
      {
        success: false,
        error: timedOut
          ? "Sorğu vaxtı bitdi. Yenidən cəhd et."
          : "Serverdə xəta baş verdi. Bir az sonra yenidən yoxla."
      }
    );
  }
}
