const ALLOWED_ORIGIN = "https://savor-recipes.github.io";
const MAX_MESSAGE_CHARS = 3000;
const MAX_CONTEXT_RECIPES = 30;

const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    reply: { type: "string" },
    recipeDraft: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            description: { type: "string" },
            servings: { type: "integer" },
            prepTime: { type: "integer" },
            cookTime: { type: "integer" },
            difficulty: { type: "string", enum: ["Jednoduché", "Stredné", "Náročnejšie"] },
            ingredients: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: { name: { type: "string" }, amount: { type: "string" } },
                required: ["name", "amount"]
              }
            },
            steps: { type: "array", items: { type: "string" } },
            kcal: { type: "number" },
            protein: { type: "number" },
            carbs: { type: "number" },
            fat: { type: "number" },
            fiber: { type: "number" },
            sugars: { type: "number" },
            saturatedFat: { type: "number" },
            salt: { type: "number" },
            portionGrams: { type: "integer" },
            tips: { type: "string" },
            storage: { type: "string" }
          },
          required: ["name", "description", "servings", "prepTime", "cookTime", "difficulty", "ingredients", "steps", "kcal", "protein", "carbs", "fat", "fiber", "sugars", "saturatedFat", "salt", "portionGrams", "tips", "storage"]
        }
      ]
    },
    recipeIdeas: { type: "array", items: { type: "string" } }
  },
  required: ["reply", "recipeDraft", "recipeIdeas"]
};

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

function extractText(data) {
  for (const item of data.output || []) {
    if (item.type !== "message") continue;
    for (const part of item.content || []) {
      if (part.type === "output_text" && part.text) return part.text;
    }
  }
  return "";
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const isHealthCheck = request.method === "GET" && new URL(request.url).pathname.endsWith("/health");
    if (origin !== ALLOWED_ORIGIN && !(isHealthCheck && !origin)) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Vary": "Origin"
      }
    });
    if (request.method === "GET" && new URL(request.url).pathname.endsWith("/health")) return json({ ok: true, configured: !!env.OPENAI_API_KEY }, 200, ALLOWED_ORIGIN);
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, ALLOWED_ORIGIN);
    if (!env.OPENAI_API_KEY) return json({ error: "AI server is not configured yet." }, 503, ALLOWED_ORIGIN);

    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON body." }, 400, ALLOWED_ORIGIN); }
    const message = String(body.message || "").trim();
    if (!message || message.length > MAX_MESSAGE_CHARS) return json({ error: "Message is empty or too long." }, 400, ALLOWED_ORIGIN);

    const recipes = Array.isArray(body.recipes) ? body.recipes.slice(0, MAX_CONTEXT_RECIPES) : [];
    const history = Array.isArray(body.conversation) ? body.conversation.slice(-8) : [];
    const recipeContext = recipes.map(r => `- ${String(r.name || "").slice(0,100)} | ${Number(r.kcal)||"?"} kcal | ${Number(r.p)||"?"} g protein | ${String(r.cats||[]).slice(0,120)}`).join("\n");
    const conversation = history.map(m => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 1200)
    }));

    const instructions = `Si SAVOR, slovenský kuchársky asistent. Odpovedaj prirodzene po slovensky, stručne a užitočne. Najprv uprednostni recepty z poskytnutej knižnice; ak používateľ žiada nový recept alebo úpravu, vytvor recipeDraft. Rešpektuj uvedené suroviny, alergény a obmedzenia. Pri receptoch uveď presné gramáže, počet porcií, čas prípravy a varenia, kroky, tipy a skladovanie. Výživové hodnoty odhaduj z gramáží a označ ich ako orientačné; nevydávaj ich za laboratórne presné. Ak nepoznáš značku výrobku, povedz, že sa hodnoty môžu líšiť. Recepty majú byť chutné, kreatívne, s plnou chuťou a často s vyšším obsahom bielkovín. Rešpektuj filozofiu SAVOR: raňajky cieli približne na 200–250 kcal na porciu, obedy a hlavné jedlá väčšinou na 300–400 kcal na porciu; nad 450 kcal choď len pri jedlách, kde to dáva zmysel, a vždy to transparentne vysvetli. Neponúkaj bežný obed s 500–600 kcal ako ľahký recept. Proteínový prášok nepoužívaj, pokiaľ si ho používateľ výslovne nepýta alebo nie je nevyhnutný. Neobetuj chuť len kvôli číslam. recipeDraft vyplň iba keď používateľ chce nový konkrétny recept alebo jasne žiada vytvoriť/upraviť recept, inak nastav null. Nikdy netvrď, že recept bol pridaný do knižnice; aplikácia ho uloží iba do Na vyskúšanie. Ak chýbajú dôležité informácie, polož jednu krátku otázku.`;

    const input = [
      { role: "developer", content: [{ type: "input_text", text: instructions + "\n\nDostupné recepty SAVOR:\n" + recipeContext }] },
      ...conversation,
      { role: "user", content: [{ type: "input_text", text: message }] }
    ];

    let upstream;
    try {
      upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-6-luna",
          store: false,
          max_output_tokens: 1200,
          input,
          text: { format: { type: "json_schema", name: "savor_assistant", strict: true, schema } }
        })
      });
    } catch {
      return json({ error: "Could not reach the AI service." }, 502, ALLOWED_ORIGIN);
    }

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: data.error?.message || "AI request failed." }, upstream.status, ALLOWED_ORIGIN);
    const output = extractText(data);
    if (!output) return json({ error: "The AI returned an empty response." }, 502, ALLOWED_ORIGIN);
    try {
      const parsed = JSON.parse(output);
      return json(parsed, 200, ALLOWED_ORIGIN);
    } catch {
      return json({ error: "The AI response could not be parsed." }, 502, ALLOWED_ORIGIN);
    }
  }
};
