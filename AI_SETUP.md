# SAVOR AI – Cloudflare Workers AI

SAVOR is a static GitHub Pages app. Its AI assistant runs through a Cloudflare Worker and the Cloudflare Workers AI binding. **No OpenAI API key, OpenAI billing, or paid OpenAI credits are required.**

## Cloudflare Worker

- Worker name: `savor-ai`
- Endpoint: `https://savor-ai.katarina-knizova1.workers.dev`
- AI binding name: `AI`
- Model: `@cf/google/gemma-4-26b-a4b-it`

In Cloudflare, open **Workers & Pages → savor-ai → Settings → Bindings** and confirm that a Workers AI binding named `AI` is attached. The Worker uses `env.AI.run()`; it does not read an `OPENAI_API_KEY` secret.

The Worker source of truth is [worker/worker.js](https://github.com/savor-recipes/savor-app/blob/main/worker/worker.js). GitHub commits do not automatically publish this Worker: after Worker source changes, the code must be deployed in the Cloudflare Worker editor unless a deployment pipeline is configured.

## Health check

Open:

`https://savor-ai.katarina-knizova1.workers.dev/health`

A healthy Worker returns `ok: true`, `configured: true`, and `provider: "cloudflare-workers-ai"`. This confirms that the Worker has an AI binding, but it does not by itself prove that a model inference succeeds.

## Application connection

The public endpoint is configured in `savor-config.js`:

`window.SAVOR_AI_ENDPOINT = "https://savor-ai.katarina-knizova1.workers.dev";`

Never put private API keys or secrets in this public file.

## Behaviour and safeguards

- The assistant asks a short follow-up question when a user gives only an ingredient or broad preference.
- Existing recipes can be recommended only when their ingredient lists satisfy the user's explicit requirements.
- If the library has no exact match, the Worker returns a clear no-match response without making an unnecessary model request.
- New AI recipes are saved to **Na vyskúšanie**, not automatically to the main recipe library.
- AI recipe nutrition values are estimates and should be checked.

## Free usage

Workers AI has a free daily allocation, currently documented by Cloudflare as 10,000 Neurons per day on the Workers Free plan. If the daily allocation or a model-specific limit is exceeded, inference can fail until the limit resets. Check the Workers AI dashboard for actual usage and error details. No paid upgrade is needed to keep the current setup within its free allocation; requests beyond the free allocation may require a paid plan.

See the [Cloudflare Workers AI model documentation](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) and [pricing documentation](https://developers.cloudflare.com/workers-ai/platform/pricing/).
