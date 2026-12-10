import assert from "node:assert/strict";
import worker from "./worker.js";

// Executed in GitHub Actions to catch regressions in the Worker conversation flow.

const ORIGIN = "https://savor-recipes.github.io";
const hummusConversation = [
  { role: "user", content: "Dala by som si niečo s hummusom." },
  { role: "assistant", content: "To znie dobre! Dala by si si skôr niečo teplé a sýte, alebo svieže a chrumkavé?" }
];

async function invoke(body, modelRun = async () => ({ response: JSON.stringify({
  reply: "Našla som vhodný recept.",
  recipeDraft: null,
  recipeIds: ["h1"],
  recipeIdeas: [],
  appSuggestions: []
}) })) {
  let aiCalls = 0;
  const request = new Request("https://savor-ai.test/", {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const response = await worker.fetch(request, {
    AI: {
      run: async (...args) => {
        aiCalls += 1;
        return modelRun(...args);
      }
    }
  });
  return { status: response.status, data: await response.json(), aiCalls };
}

const firstTurn = await invoke({
  message: "Dala by som si niečo s hummusom.",
  conversation: [],
  recipes: [],
  language: "sk"
});
assert.equal(firstTurn.status, 200);
assert.match(firstTurn.data.reply, /teplé a sýte/);
assert.equal(firstTurn.aiCalls, 0, "The first conversational follow-up must not call the model.");

const noMatch = await invoke({
  message: "Niečo teplé a sýte, bez mäsa.",
  conversation: hummusConversation,
  recipes: [],
  language: "sk"
});
assert.equal(noMatch.status, 200);
assert.match(noMatch.data.reply, /nenašla som taký/);
assert.deepEqual(noMatch.data.recipeIds, []);
assert.equal(noMatch.aiCalls, 0, "A missing hummus recipe must be handled without an AI call.");

const createNew = await invoke({
  message: "Vytvor mi nový recept s hummusom.",
  conversation: [],
  recipes: [],
  language: "sk"
});
assert.equal(createNew.status, 200);
assert.equal(createNew.aiCalls, 1, "An explicit new-recipe request must reach the model.");

const exactRecipe = {
  id: "h1",
  name: "Hummus bowl",
  ingredients: [["hummus", "40 g"], ["cucumber", "80 g"]]
};
const matching = await invoke({
  message: "Niečo teplé a sýte.",
  conversation: hummusConversation,
  recipes: [exactRecipe],
  language: "sk"
});
assert.equal(matching.status, 200);
assert.deepEqual(matching.data.recipeIds, ["h1"]);

const modelUnavailable = await invoke({
  message: "Niečo teplé a sýte.",
  conversation: hummusConversation,
  recipes: [exactRecipe],
  language: "sk"
}, async () => { throw new Error("simulated model outage"); });
assert.equal(modelUnavailable.status, 200);
assert.deepEqual(modelUnavailable.data.recipeIds, ["h1"]);
assert.match(modelUnavailable.data.reply, /AI odpoveď je momentálne nedostupná/);

const emptyModelResponse = await invoke({
  message: "Niečo teplé a sýte.",
  conversation: hummusConversation,
  recipes: [exactRecipe],
  language: "sk"
}, async (model, options) => {
  assert.equal(model, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(options.chat_template_kwargs.enable_thinking, false);
  return { response: "" };
});
assert.equal(emptyModelResponse.status, 200);
assert.deepEqual(emptyModelResponse.data.recipeIds, ["h1"]);
assert.match(emptyModelResponse.data.reply, /AI odpoveď je momentálne nedostupná/);

console.log("SAVOR Worker smoke tests passed: follow-up, strict no-match, explicit recipe creation, exact matching, empty-output fallback, and model-outage fallback.");
