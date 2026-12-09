# SAVOR AI – bezpečné pripojenie

SAVOR beží ako statická stránka na GitHub Pages. API kľúč OpenAI sa preto **nesmie** vložiť do `index.html`, `savor-config.js` ani do žiadneho verejného súboru. Tento priečinok obsahuje Cloudflare Worker, ktorý drží kľúč na serveri a volá OpenAI Responses API.

## 1. Vytvor Worker

1. Prihlás sa do Cloudflare a otvor **Workers & Pages**.
2. Vytvor nový Worker s názvom napr. `savor-ai`.
3. Skopíruj obsah súboru `worker/worker.js` do editora Workeru a nasaď ho.
4. V nastaveniach Workeru otvor **Settings → Variables and Secrets**.
5. Pridaj secret `OPENAI_API_KEY` s vlastným API kľúčom.
6. Voliteľne pridaj premennú `OPENAI_MODEL` s hodnotou `gpt-6-luna` (predvolený model Workeru).
7. Worker endpoint bude mať tvar `https://savor-ai.<tvoj-subdomain>.workers.dev`.
8. Otestuj ho otvorením `https://savor-ai.<tvoj-subdomain>.workers.dev/health`. Správna odpoveď obsahuje `ok: true` a `configured: true`. Ak je `configured: false`, skontroluj secret `OPENAI_API_KEY`.

## 2. Pripoj endpoint k SAVOR

V súbore `savor-config.js` nastav:
```js
window.SAVOR_AI_ENDPOINT = "https://savor-ai.<tvoj-subdomain>.workers.dev";
```
Použi skutočnú URL svojho Workeru. API kľúč sem nikdy nedávaj. Po uložení a nasadení sa v asistentovi zobrazí výsledok kontroly servera.

## 3. Čo asistent podporuje

- odporúčania z existujúcej knižnice SAVOR,
- nápady podľa surovín, ktoré máš doma,
- generovanie nového receptu s gramážami, porciami, postupom, tipmi a orientačnými makrami,
- nový recept sa uloží do **Na vyskúšanie**, nie automaticky medzi vlastné recepty.

Fotografický odhad jedla zatiaľ nie je zapojený do používateľského rozhrania. Bude potrebné doplniť bezpečné nahrávanie obrázka a limity veľkosti.

## 4. Bezpečnosť a náklady

- Worker povoľuje požiadavky iba z `https://savor-recipes.github.io`.
- Kľúč je uložený ako Cloudflare secret, nie vo verejnom repozitári.
- API požiadavky používajú `store: false`.
- Použitie OpenAI API sa účtuje samostatne podľa API účtu a zvoleného modelu.
- Pred verejným sprístupnením odporúčame doplniť Cloudflare rate limiting a nastaviť rozpočtový limit v OpenAI platforme.
