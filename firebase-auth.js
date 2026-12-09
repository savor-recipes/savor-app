import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, collection, setDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";

const config = window.SAVOR_FIREBASE_CONFIG;
let auth = null;
let db = null;
let storage = null;
let currentUser = null;
let isAdmin = false;
let adminCheckError = null;
let panel = null;
let cloudRecipes = [];
let staticRecipes = [];
let selectedRecipeId = null;

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[ch]));
const getRecipes = () => typeof window.SAVOR_GET_RECIPES === "function" ? window.SAVOR_GET_RECIPES() : [];

function ensurePanel() {
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "savorAuthPanel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(35,25,25,.48);display:none;align-items:center;justify-content:center;padding:16px;font-family:inherit";
  panel.innerHTML = `
    <section style="width:min(760px,100%);max-height:92vh;overflow:auto;background:var(--card,#fff);color:var(--text,#292321);border:1px solid var(--line,#eadfda);border-radius:24px;padding:24px;box-shadow:0 20px 70px rgba(0,0,0,.18)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
        <div><div style="font-size:11px;letter-spacing:.18em;color:var(--muted,#887b75)">SAVOR · ACCOUNT</div><h2 style="font-family:Georgia,serif;font-weight:500;margin:8px 0 0;font-size:28px">Your account</h2></div>
        <button id="savorAuthClose" aria-label="Close" style="border:0;background:transparent;font-size:28px;cursor:pointer;color:inherit">×</button>
      </div>
      <div id="savorAuthContent" style="margin-top:20px;line-height:1.55"></div>
    </section>`;
  document.body.appendChild(panel);
  panel.addEventListener("click", event => { if (event.target === panel) closePanel(); });
  panel.querySelector("#savorAuthClose").addEventListener("click", closePanel);
  return panel;
}
function closePanel() { if (panel) panel.style.display = "none"; }
function showPanel() { ensurePanel().style.display = "flex"; renderPanel(); }

async function loadStaticRecipes() {
  try {
    const response=await fetch("./recipes.json?admin="+Date.now(),{cache:"no-store"});
    if(!response.ok) throw new Error("Recipe library HTTP "+response.status);
    const data=await response.json();
    if(Array.isArray(data)) staticRecipes=data;
  } catch(error) {
    console.error("SAVOR static recipe library could not be loaded:",error);
    staticRecipes=Array.isArray(getRecipes())?getRecipes():[];
  }
}

function normalizeCloudRecipe(data) {
  // New documents keep the complete recipe as JSON text. This safely preserves
  // nested ingredient/variation arrays that Firestore cannot store directly.
  let source=data;
  if(typeof data?.payload==="string") {
    try { source=JSON.parse(data.payload); }
    catch(error) { console.error("SAVOR recipe payload is invalid JSON:",data.id,error); source={}; }
  }
  const recipe={...(source||{}),id:data?.id||source?.id||""};
  if(data?.deleted===true) recipe.deleted=true;
  if(data?.updatedAt) recipe.updatedAt=data.updatedAt;
  if(data?.updatedBy) recipe.updatedBy=data.updatedBy;
  if(Array.isArray(recipe.ingredients)) {
    recipe.ingredients=recipe.ingredients.map(item=>{
      if(Array.isArray(item))return item;
      if(item&&typeof item==="object")return [item.name??item.ingredient??"",item.amount??item.quantity??""];
      return [String(item??""),""];
    });
  }
  return recipe;
}
function serializeRecipeForFirestore(recipe) {
  // Firestore forbids arrays nested inside arrays. A JSON string avoids that
  // limitation for every field, not just the ingredients list.
  return JSON.stringify(recipe);
}
async function loadCloudRecipes() {
  if (!db) return;
  try {
    const snapshot = await getDocs(collection(db, "recipes"));
    cloudRecipes = snapshot.docs.map(item => normalizeCloudRecipe({ id: item.id, ...item.data() }));
    window.SAVOR_CLOUD_RECIPES = cloudRecipes;
  } catch (error) {
    console.error("SAVOR cloud recipes could not be loaded:", error);
    window.SAVOR_CLOUD_RECIPES = [];
  }
}

function getAvailableRecipes() {
  const combined=[...getRecipes(),...staticRecipes,...cloudRecipes];
  const byId=new Map();
  combined.forEach(recipe=>{
    if(!recipe?.id || recipe.deleted)return;
    byId.set(String(recipe.id),{...(byId.get(String(recipe.id))||{}),...recipe});
  });
  return [...byId.values()].sort((a,b)=>String(a.name||a.id).localeCompare(String(b.name||b.id),"sk"));
}
function normalizeRecipeSearch(value) {
  return String(value||"").toLocaleLowerCase("sk").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");
}
function recipeOptions(filter="") {
  const q=normalizeRecipeSearch(filter);
  return getAvailableRecipes()
    .filter(recipe=>!q || normalizeRecipeSearch(recipe.name).includes(q) || normalizeRecipeSearch(recipe.id).includes(q));
}
function refreshRecipeSelect(filter="") {
  const results=panel?.querySelector("#savorRecipeResults");
  if(!results)return;
  const items=recipeOptions(filter);
  results.innerHTML=items.length ? items.map(recipe=>`<button type="button" data-recipe-id="${escapeHtml(recipe.id)}" style="display:block;width:100%;text-align:left;padding:11px 13px;border:0;border-bottom:1px solid var(--line,#eadfda);background:${String(recipe.id)===String(selectedRecipeId)?"rgba(183,127,120,.13)":"transparent"};color:inherit;cursor:pointer;font:inherit;font-size:13px">${escapeHtml(recipe.name || recipe.id)}<span style="display:block;font-size:10px;color:var(--muted,#887b75);margin-top:3px">${escapeHtml(recipe.id)}</span></button>`).join("") : '<p style="padding:12px;color:var(--muted,#887b75);font-size:13px">Nenašli sa žiadne recepty. Skús iný názov.</p>';
  const count=panel.querySelector("#savorRecipeCount");
  if(count)count.textContent=`Nájdených receptov: ${items.length}`;
}
function loadRecipeIntoEditor(id) {
  const available=getAvailableRecipes();
  const recipe=available.find(item=>String(item.id)===String(id)) ||
    available.find(item=>normalizeRecipeSearch(item.name)===normalizeRecipeSearch(id));
  const root=panel?.querySelector("#savorAuthContent");
  if(!recipe) {
    const status=root?.querySelector("#savorEditorStatus");
    if(status)status.textContent="Recept sa nenašiel. Skús obnoviť knižnicu.";
    return;
  }
  selectedRecipeId=String(recipe.id);
  fillEditor(recipe);
  refreshRecipeSelect(root?.querySelector("#savorRecipeSearch")?.value||"");
  const status=root?.querySelector("#savorEditorStatus");
  if(status)status.textContent="Načítaný recept: "+(recipe.name||recipe.id)+" — teraz môžeš upraviť jeho údaje a uložiť zmeny.";
}
function editorMarkup() {
  return `
    <div style="border-top:1px solid var(--line,#eadfda);margin-top:20px;padding-top:18px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div><h3 style="margin:0;font-family:Georgia,serif;font-weight:500;font-size:23px">SAVOR · Administrácia receptov</h3><p style="margin:4px 0 0;font-size:13px;color:var(--muted,#887b75)">Po uložení sa recept zverejní v knižnici SAVOR. Čítať ho môže každý; upravovať ho môže iba administrátor.</p></div>
        <span style="font-size:11px;padding:6px 10px;border-radius:99px;background:rgba(105,145,111,.13);color:#527d59">ADMIN OVERENÝ</span>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;padding:10px 12px;border:1px solid var(--line,#eadfda);border-radius:14px;background:var(--paper,#fffdf9)">
        <button id="savorSaveRecipeTop" type="button" style="padding:12px 20px;border:0;border-radius:99px;background:var(--accent,#c98f91);color:white;font:inherit;font-weight:700;cursor:pointer">Uložiť zmeny</button>
        <span id="savorEditorTopStatus" role="status" aria-live="polite" style="font-size:13px;color:var(--muted,#887b75)">Po úprave receptu ulož zmeny.</span>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;margin-top:16px">
        <input id="savorRecipeSearch" type="search" placeholder="Hľadaj recept podľa názvu…" autocomplete="off" style="min-width:0;padding:11px;border:1px solid var(--line,#eadfda);border-radius:12px;background:var(--card,#fff);color:inherit">
        <button id="savorLoadRecipe" style="padding:10px 14px;border:1px solid var(--line,#eadfda);border-radius:99px;background:transparent;color:inherit;cursor:pointer">Otvoriť</button>
        <button id="savorNewRecipe" style="padding:10px 14px;border:0;border-radius:99px;background:var(--accent,#c98f91);color:white;cursor:pointer">＋ Nový</button>
      </div>
      <div id="savorRecipeResults" role="listbox" aria-label="Výsledky vyhľadávania receptov" style="width:100%;max-height:230px;overflow:auto;margin-top:8px;border:1px solid var(--line,#eadfda);border-radius:12px;background:var(--card,#fff)"></div>
      <p id="savorRecipeCount" style="font-size:12px;color:var(--muted,#887b75);margin:5px 0 0">Načítavam recepty…</p>
      <div id="savorEditorForm" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px">
        <label style="font-size:12px;color:var(--muted,#887b75)">ID receptu<input id="savorRecipeId" placeholder="napr. creamy-tofu-bowl" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Názov<input id="savorRecipeName" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Popis<textarea id="savorRecipeDesc" rows="2" style="${inputStyle}"></textarea></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Počet porcií / kusov<input id="savorRecipeYield" type="number" min="1" step="1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Jednotka porcie<input id="savorRecipeYieldUnit" placeholder="porcií" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Čas (min)<input id="savorRecipeTime" type="number" min="0" step="1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Fotografia – URL<input id="savorRecipeImage" type="url" placeholder="https://…" style="${inputStyle}"><small style="display:block;margin-top:5px">Alebo nahraj fotografiu priamo z počítača (JPG, PNG, WebP; max. 8 MB).</small><input id="savorRecipeImageFile" type="file" accept="image/jpeg,image/png,image/webp" style="${inputStyle};padding:8px"><div id="savorRecipeImagePreview" style="margin-top:8px"></div><button type="button" id="savorUploadRecipeImage" style="margin-top:8px;padding:9px 14px;border:1px solid var(--line,#eadfda);border-radius:99px;background:transparent;color:inherit;cursor:pointer">Nahrať vybranú fotografiu</button></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Kategórie a štítky (oddeľ čiarkou)<input id="savorRecipeCats" placeholder="Breakfast, High Protein, Single Serve" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Ingrediencie – jeden riadok na surovinu:<br><b>názov | množstvo | kcal/100 g | bielkoviny/100 g | sacharidy/100 g | tuky/100 g</b><textarea id="savorRecipeIngredients" rows="8" placeholder="Grécky jogurt | 200 g | 73 | 10 | 3,6 | 2&#10;Jahody | 80 g | 32 | 0,7 | 7,7 | 0,3" style="${inputStyle}"></textarea><small style="display:block;margin-top:5px">Ak doplníš výživové hodnoty ku každej surovine a množstvo v g alebo kg, makrá celého receptu sa automaticky spočítajú a rozdelia podľa počtu porcií. Ak meníš ingrediencie alebo počet porcií, musia mať všetky suroviny množstvo v g/kg a overené makrá na 100 g. Inak sa uloženie zablokuje, aby sa nezobrazovali zastarané hodnoty.</small></label>
        <div style="grid-column:1/-1;padding:12px;border:1px solid var(--line,#eadfda);border-radius:12px;background:var(--paper,#fffdf9)">
          <b style="font-size:13px">Aktuálne hodnoty na 1 porciu</b>
          <div id="savorNutritionPreview" style="font-size:13px;color:var(--muted,#887b75);margin-top:6px">Po vyplnení všetkých výživových údajov sa zobrazí automatický prepočet.</div>
        </div>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Postup – jeden krok na riadok<textarea id="savorRecipeSteps" rows="6" style="${inputStyle}"></textarea></label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button id="savorSaveRecipe" style="padding:12px 18px;border:0;border-radius:99px;background:var(--accent,#c98f91);color:white;font:inherit;font-weight:600;cursor:pointer">Uložiť zmeny</button>
        <button id="savorDeleteRecipe" style="padding:12px 18px;border:1px solid #d6aaa6;border-radius:99px;background:transparent;color:#a65d58;font:inherit;cursor:pointer">Skryť recept z knižnice</button>
      </div>
      <p id="savorEditorStatus" role="status" aria-live="polite" style="font-size:13px;color:var(--muted,#887b75);margin:10px 0 0">Vyber existujúci recept alebo vytvor nový.</p>
    </div>`;
}
const inputStyle = "display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:10px 11px;border:1px solid var(--line,#eadfda);border-radius:10px;background:var(--card,#fff);color:inherit;font:inherit;font-size:14px";
function formatNutritionForEditor(value) {
  if (!value || typeof value !== "object") return "";
  return [value.kcal,value.p,value.c,value.f].map(x => Number.isFinite(Number(x)) ? String(x).replace(".",",") : "").join(" | ");
}
function fillEditor(recipe) {
  const root = panel.querySelector("#savorAuthContent");
  const nutrition = Array.isArray(recipe?.ingredientNutrition) ? recipe.ingredientNutrition : [];
  const values = {
    savorRecipeId: recipe?.id || "", savorRecipeName: recipe?.name || "",
    savorRecipeDesc: recipe?.desc || recipe?.about || "",
    savorRecipeYield: recipe?.yieldCount ?? 1, savorRecipeYieldUnit: recipe?.yieldUnit || "porcií",
    savorRecipeTime: recipe?.time ?? "", savorRecipeImage: recipe?.img || "",
    savorRecipeCats: (recipe?.cats || []).join(", "),
    savorRecipeIngredients: (recipe?.ingredients || []).map((x,i) => {
      const n = nutrition[i];
      return [x[0] || "",x[1] || "",...(n ? [formatNutritionForEditor(n)] : [])].filter(Boolean).join(" | ");
    }).join("\n"),
    savorRecipeSteps: (recipe?.steps || []).join("\n")
  };
  Object.entries(values).forEach(([id,value]) => { const el=root.querySelector("#"+id); if(el)el.value=value; });
  const idField=root.querySelector("#savorRecipeId");
  idField.readOnly=!!recipe?.id;
  idField.title=recipe?.id ? "ID existujúceho receptu je uzamknuté, aby sa omylom nevytvorila jeho kópia." : "";
  updateNutritionPreview();
  root.querySelector("#savorEditorStatus").textContent = recipe ? "Načítaný recept: " + recipe.name : "Pripravený nový recept.";
}

function updateImagePreview() {
  const root=panel?.querySelector("#savorAuthContent");
  if(!root)return;
  const box=root.querySelector("#savorRecipeImagePreview");
  const url=root.querySelector("#savorRecipeImage")?.value.trim();
  if(!box)return;
  box.innerHTML=url ? `<img src="${escapeHtml(url)}" alt="Náhľad fotografie receptu" style="display:block;max-width:220px;max-height:160px;object-fit:cover;border-radius:12px;border:1px solid var(--line,#eadfda)" onerror="this.style.display='none'">` : '<span style="font-size:12px;color:var(--muted,#887b75)">Zatiaľ bez fotografie.</span>';
}
function updateSelectedImagePreview() {
  const root=panel?.querySelector("#savorAuthContent");
  const file=root?.querySelector("#savorRecipeImageFile")?.files?.[0];
  const box=root?.querySelector("#savorRecipeImagePreview");
  if(!box)return;
  if(!file){updateImagePreview();return;}
  const localUrl=URL.createObjectURL(file);
  box.innerHTML=`<img src="${localUrl}" alt="Vybraná fotografia receptu" style="display:block;max-width:220px;max-height:160px;object-fit:cover;border-radius:12px;border:1px solid var(--line,#eadfda)">`;
}
async function uploadSelectedRecipeImage() {
  const root=panel.querySelector("#savorAuthContent");
  const file=root.querySelector("#savorRecipeImageFile")?.files?.[0];
  if(!file)return root.querySelector("#savorRecipeImage")?.value.trim()||"";
  if(!isAdmin || !currentUser) throw new Error("Nahrávať fotografie môže iba administrátor.");
  if(!storage) throw new Error("Firebase Storage nie je inicializované.");
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)) throw new Error("Podporované sú iba JPG, PNG a WebP fotografie.");
  if(file.size>8*1024*1024) throw new Error("Fotografia môže mať najviac 8 MB.");
  const recipeId=root.querySelector("#savorRecipeId").value.trim().toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"") || "new-recipe";
  const extension=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
  const safeName=`${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"-").slice(-70)}`;
  const path=`recipe-images/${recipeId}/${safeName.endsWith("."+extension)?safeName:safeName+"."+extension}`;
  setEditorStatus("Nahrávam fotografiu do úložiska…");
  const target=storageRef(storage,path);
  await uploadBytes(target,file,{contentType:file.type,cacheControl:"public,max-age=31536000"});
  const url=await getDownloadURL(target);
  root.querySelector("#savorRecipeImage").value=url;
  root.querySelector("#savorRecipeImageFile").value="";
  updateImagePreview();
  return url;
}
async function uploadRecipeImage() {
  try {
    await uploadSelectedRecipeImage();
    setEditorStatus("Fotografia je nahraná. Teraz môžeš uložiť zmeny receptu.");
  } catch(error) {
    console.error("SAVOR image upload failed:",error);
    setEditorStatus(error?.code==="storage/unauthorized" ? "Nahrávanie zablokovali pravidlá Firebase Storage." : (error?.message||"Fotografiu sa nepodarilo nahrať."),true);
  }
}

function parseAmountInGrams(amount) {
  const match=String(amount||"").trim().match(/^(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)\s*(g|kg)$/i);
  if(!match)return null;
  const raw=match[1].includes("/") ? (()=>{const [a,b]=match[1].split("/").map(Number);return b?a/b:NaN})() : Number(match[1].replace(",","."));
  return Number.isFinite(raw)&&raw>=0 ? raw*(match[2].toLowerCase()==="kg"?1000:1) : null;
}
function readIngredientRows() {
  const root=panel.querySelector("#savorAuthContent");
  return root.querySelector("#savorRecipeIngredients").value.split("\n").map(line=>line.trim()).filter(Boolean).map(line=>{
    const parts=line.split("|").map(x=>x.trim());
    if(parts.length<2 || !parts[0] || !parts[1]) throw new Error("Každá surovina musí mať názov a množstvo.");
    let nutrition=null;
    if(parts.length>2) {
      if(parts.length!==6 || parts.slice(2).some(x=>x==="")) throw new Error("Pri výživových údajoch vyplň všetky štyri hodnoty: kcal, bielkoviny, sacharidy a tuky na 100 g.");
      const nums=parts.slice(2).map(x=>Number(x.replace(",",".")));
      if(nums.some(x=>!Number.isFinite(x)||x<0)) throw new Error("Výživové hodnoty musia byť nezáporné čísla.");
      nutrition={kcal:nums[0],p:nums[1],c:nums[2],f:nums[3]};
    }
    return {name:parts[0],amount:parts[1],grams:parseAmountInGrams(parts[1]),nutrition};
  });
}
function calculateIngredientNutrition(rows, servings) {
  if(!rows.length || rows.some(x=>!x.nutrition || x.grams===null)) return null;
  const total={kcal:0,p:0,c:0,f:0};
  rows.forEach(row=>Object.keys(total).forEach(key=>total[key]+=row.grams*row.nutrition[key]/100));
  const n=Math.max(1,servings);
  return {kcal:Math.round(total.kcal/n),p:Math.round(total.p/n*10)/10,c:Math.round(total.c/n*10)/10,f:Math.round(total.f/n*10)/10};
}
function updateNutritionPreview() {
  const root=panel?.querySelector("#savorAuthContent");
  if(!root || !root.querySelector("#savorNutritionPreview"))return;
  const box=root.querySelector("#savorNutritionPreview");
  try {
    const rows=readIngredientRows();
    const servings=Math.max(1,Number(root.querySelector("#savorRecipeYield").value)||1);
    const n=calculateIngredientNutrition(rows,servings);
    box.textContent=n ? `${n.kcal} kcal · B ${n.p} g · S ${n.c} g · T ${n.f} g / porcia` : "Pri zmene ingrediencií alebo počtu porcií doplň výživové údaje každej suroviny a množstvo v g alebo kg. Bez toho sa zmena zablokuje, aby nezostali zastarané makrá.";
  } catch(error) { box.textContent=error.message; }
}
async function bindEditor() {
  const root = panel.querySelector("#savorAuthContent");
  const search=root.querySelector("#savorRecipeSearch");
  const results=root.querySelector("#savorRecipeResults");
  search.addEventListener("input",()=>refreshRecipeSelect(search.value));
  await loadStaticRecipes();
  refreshRecipeSelect(search.value);
  results.addEventListener("click",event=>{
    const button=event.target.closest("[data-recipe-id]");
    if(button)loadRecipeIntoEditor(button.dataset.recipeId);
  });
  root.querySelector("#savorLoadRecipe").addEventListener("click",async()=>{
    await loadStaticRecipes();
    await loadCloudRecipes();
    const query=search.value.trim();
    const matches=recipeOptions(query);
    if(selectedRecipeId && (!query || matches.some(item=>String(item.id)===String(selectedRecipeId)))) {
      loadRecipeIntoEditor(selectedRecipeId);
    } else if(matches.length) {
      loadRecipeIntoEditor(matches[0].id);
    } else {
      root.querySelector("#savorEditorStatus").textContent="Nenašiel sa recept podľa tohto názvu. Skús kratšiu časť názvu alebo vymaž diakritiku.";
    }
  });
  root.querySelector("#savorNewRecipe").addEventListener("click", () => {
    selectedRecipeId=null;
    refreshRecipeSelect(search.value);
    fillEditor({id:"",name:"",desc:"",time:"",img:"",cats:[],ingredients:[],ingredientNutrition:[],steps:[],yieldCount:1,yieldUnit:"porcií"});
    root.querySelector("#savorRecipeId").focus();
  });
  root.querySelector("#savorSaveRecipe").addEventListener("click", saveRecipe);
  root.querySelector("#savorSaveRecipeTop").addEventListener("click", saveRecipe);
  root.querySelector("#savorUploadRecipeImage").addEventListener("click", uploadRecipeImage);
  root.querySelector("#savorRecipeImage").addEventListener("input", updateImagePreview);
  root.querySelector("#savorRecipeImageFile").addEventListener("change", updateSelectedImagePreview);
  root.querySelector("#savorDeleteRecipe").addEventListener("click", deleteRecipe);
  ["savorRecipeIngredients","savorRecipeYield"].forEach(id=>root.querySelector("#"+id).addEventListener("input",updateNutritionPreview));
}
function getEditorRecipe() {
  const root=panel.querySelector("#savorAuthContent");
  const val=id=>root.querySelector("#"+id).value.trim();
  const id=val("savorRecipeId").toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"");
  const name=val("savorRecipeName");
  if(!id || !name) throw new Error("Vyplň ID aj názov receptu.");
  const idField=root.querySelector("#savorRecipeId");
  const originalId=idField.readOnly ? idField.value.trim() : id;
  if(idField.readOnly && id!==originalId) throw new Error("ID existujúceho receptu sa nedá meniť. Vytvor nový recept, ak potrebuješ nové ID.");
  const existing=getRecipes().find(item=>item.id===originalId) || {};
  const rows=readIngredientRows();
  const ingredients=rows.map(x=>[x.name,x.amount]);
  const ingredientNutrition=rows.map(x=>x.nutrition);
  const yieldCount=Math.max(1,Math.floor(Number(val("savorRecipeYield"))||1));
  const calculated=calculateIngredientNutrition(rows,yieldCount);
  const ingredientsChanged=JSON.stringify(ingredients)!==JSON.stringify(existing.ingredients||[]);
  const servingsChanged=Number(existing.yieldCount||1)!==yieldCount;
  if((ingredientsChanged||servingsChanged)&&!calculated) throw new Error("Ingrediencie alebo počet porcií sa zmenili, ale makrá sa nedajú bezpečne prepočítať. Ku každej surovine doplň množstvo v g/kg a kcal, bielkoviny, sacharidy a tuky na 100 g.");
  const steps=val("savorRecipeSteps").split("\n").map(x=>x.trim()).filter(Boolean);
  if(!ingredients.length || !steps.length) throw new Error("Pridaj aspoň jednu surovinu a jeden krok postupu.");
  const manual={kcal:Number(existing.kcal)||0,p:Number(existing.p)||0,c:Number(existing.c)||0,f:Number(existing.f)||0};
  const nutritionComplete=!!calculated;
  return {
    ...existing,id,name,desc:val("savorRecipeDesc"),about:val("savorRecipeDesc"),
    kcal:calculated?.kcal ?? manual.kcal,p:calculated?.p ?? manual.p,
    c:calculated?.c ?? manual.c,f:calculated?.f ?? manual.f,
    time:Math.max(0,Number(val("savorRecipeTime"))||0),img:val("savorRecipeImage"),
    cats:val("savorRecipeCats").split(",").map(x=>x.trim()).filter(Boolean),
    ingredients,ingredientNutrition,steps,yieldCount,yieldUnit:val("savorRecipeYieldUnit")||"porcií",
    source:existing.source||"SAVOR Author Mode",
    nutritionStatus:nutritionComplete?"Automaticky vypočítané z výživových údajov všetkých surovín.":"Makrá neboli automaticky prepočítané – chýbajú overené údaje pri niektorej surovine alebo gramáž.",
    nutritionExtras:existing.nutritionExtras||{fiber:null,sugars:null,saturatedFat:null,salt:null,status:"review",coverage:0,missingIngredients:[],reviewFlags:["Výživové hodnoty treba overiť."],method:"Manuálne zadané hodnoty – pred publikovaním overiť."}
  };
}
function setEditorStatus(message,isError=false) {
  ["#savorEditorStatus","#savorEditorTopStatus"].forEach(selector=>{
    const el=panel?.querySelector(selector);
    if(el){el.textContent=message;el.style.color=isError?"#b4534b":"var(--muted,#887b75)";}
  });
}
async function saveRecipe() {
  const buttons=["#savorSaveRecipe","#savorSaveRecipeTop"].map(selector=>panel?.querySelector(selector)).filter(Boolean);
  try {
    if(!isAdmin || !currentUser) throw new Error("Administrátorský prístup nie je aktívny. Prihlás sa znova.");
    buttons.forEach(button=>{button.disabled=true;button.textContent="Ukladám…";});
    const selectedFile=panel.querySelector("#savorRecipeImageFile")?.files?.[0];
    if(selectedFile) {
      setEditorStatus("Najprv nahrávam vybranú fotografiu…");
      await uploadSelectedRecipeImage();
    }
    const recipe=getEditorRecipe();
    setEditorStatus("Ukladám zmeny receptu aj fotografie do databázy SAVOR…");
    const recipeRef=doc(db,"recipes",recipe.id);
    const payload={
      id:recipe.id,
      payload:serializeRecipeForFirestore(recipe),
      deleted:false,
      updatedAt:new Date().toISOString(),
      updatedBy:currentUser.uid
    };
    await setDoc(recipeRef,payload);
    const verification=await getDoc(recipeRef);
    if(!verification.exists()) throw new Error("Zápis prebehol bez chyby, ale kontrolné načítanie dokument nenašlo.");
    const saved=normalizeCloudRecipe({id:verification.id,...verification.data()});
    cloudRecipes=cloudRecipes.filter(item=>String(item.id)!==String(recipe.id)).concat(saved);
    window.SAVOR_CLOUD_RECIPES=cloudRecipes;
    if(window.SAVOR_APPLY_CLOUD_RECIPES)window.SAVOR_APPLY_CLOUD_RECIPES();
    selectedRecipeId=String(recipe.id);
    fillEditor(saved);
    refreshRecipeSelect(panel.querySelector("#savorRecipeSearch")?.value||"");
    setEditorStatus("✓ Potvrdené: zmeny sú zapísané vo Firestore a načítané späť. "+recipe.nutritionStatus);
  } catch(error) {
    console.error("SAVOR recipe save failed:",error);
    setEditorStatus("Chyba pri ukladaní"+(error?.code?" ["+error.code+"]":"")+": "+(error?.message||"Neznáma chyba."),true);
  } finally {
    buttons.forEach(button=>{button.disabled=false;button.textContent="Uložiť zmeny";});
  }
}
async function deleteRecipe() {
  const status=panel.querySelector("#savorEditorStatus");
  const id=panel.querySelector("#savorRecipeId").value.trim();
  if(!id) { status.textContent="Load a recipe first."; return; }
  if(!window.confirm("Remove this recipe from the public SAVOR library?"))return;
  try {
    if(!isAdmin || !currentUser) throw new Error("Administrator access is required.");
    const recipeRef=doc(db,"recipes",id);
    const existingSnapshot=await getDoc(recipeRef);
    const existingData=existingSnapshot.exists()?existingSnapshot.data():{};
    await setDoc(recipeRef,{...existingData,id,deleted:true,updatedAt:new Date().toISOString(),updatedBy:currentUser.uid});
    await loadCloudRecipes();
    if(window.SAVOR_APPLY_CLOUD_RECIPES)window.SAVOR_APPLY_CLOUD_RECIPES();
    status.textContent="Recipe removed from the public library.";
    fillEditor({id:"",name:"",ingredients:[],steps:[],cats:[]});
  } catch(error) { status.textContent=error?.message||"Could not remove recipe."; }
}

function renderPanel() {
  const root = ensurePanel().querySelector("#savorAuthContent");
  if (!config) { root.innerHTML="<p>Firebase configuration is missing.</p>"; return; }
  if (!currentUser) {
    root.innerHTML=`
      <p style="color:var(--muted,#887b75)">Sign in with the Google account that owns SAVOR.</p>
      <button id="savorGoogleSignIn" style="width:100%;margin-top:12px;padding:13px 18px;border:0;border-radius:999px;background:var(--accent,#c98f91);color:white;font:inherit;font-weight:600;cursor:pointer">Continue with Google</button>
      <p id="savorAuthStatus" aria-live="polite" style="font-size:13px;color:var(--muted,#887b75);margin-top:12px"></p>`;
    root.querySelector("#savorGoogleSignIn").addEventListener("click", async () => {
      const status=root.querySelector("#savorAuthStatus"); status.textContent="Opening Google sign-in…";
      try { const provider=new GoogleAuthProvider(); provider.setCustomParameters({prompt:"select_account"}); await signInWithPopup(auth,provider); }
      catch(error) {
        console.error("SAVOR Google sign-in diagnostic:", {
          name: error?.name || null,
          code: error?.code || null,
          message: error?.message || null,
          customData: error?.customData || null
        });
        const details = error?.customData ? JSON.stringify(error.customData) : "";
        status.textContent = `${error?.code || "auth/unknown"}: ${error?.message || "Google sign-in failed."}${details ? " | " + details : ""}`;
      }
    });
    return;
  }
  const account=escapeHtml(currentUser.email||"Google account");
  if (!isAdmin) {
    const uid=escapeHtml(currentUser.uid||"Unavailable");
    const diagnostic=adminCheckError
      ? `Firestore verification error: ${escapeHtml(adminCheckError)}. Check the Firestore rules for read access to this user's own admins document.`
      : `No admin record with role="admin" was found at admins/${uid} in project ${escapeHtml(config.projectId)} (default Firestore database).`;
    root.innerHTML=`<p style="margin:0;color:var(--muted,#887b75);font-size:13px">Signed in as</p><p style="font-weight:600;overflow-wrap:anywhere">${account}</p><div style="padding:14px;border-radius:16px;background:rgba(190,130,90,.12)"><b>Admin access not granted</b><p style="margin:6px 0 0;font-size:13px">${diagnostic}</p><p style="margin:8px 0 0;font-size:12px;overflow-wrap:anywhere">Firebase UID: ${uid}</p></div><button id="savorGoogleSignOut" style="margin-top:18px;padding:12px 18px;border:1px solid var(--line,#eadfda);border-radius:999px;background:transparent;color:inherit;cursor:pointer">Sign out</button>`;
    root.querySelector("#savorGoogleSignOut").addEventListener("click",()=>signOut(auth));
    return;
  }
  root.innerHTML=`<p style="margin:0;color:var(--muted,#887b75);font-size:13px">Signed in as</p><p style="font-weight:600;overflow-wrap:anywhere">${account}</p>${editorMarkup()}<button id="savorGoogleSignOut" style="margin-top:18px;padding:10px 16px;border:1px solid var(--line,#eadfda);border-radius:999px;background:transparent;color:inherit;cursor:pointer">Sign out</button>`;
  bindEditor();
}


async function initializePersonalDataSync(user) {
  const userDataRef=doc(db,"userData",user.uid);
  const snapshot=await getDoc(userDataRef);
  if(currentUser?.uid!==user.uid)return;
  if(snapshot.exists()) {
    const raw=snapshot.data()?.payload;
    const saved=typeof raw==="string"?JSON.parse(raw):null;
    if(!saved||typeof saved!=="object")throw new Error("Personal SAVOR data in Firestore is invalid.");
    if(typeof window.SAVOR_RESTORE_PERSONAL_DATA==="function")window.SAVOR_RESTORE_PERSONAL_DATA(saved);
  } else {
    const local=window.SAVOR_EXPORT_PERSONAL_DATA?.();
    if(!local)throw new Error("SAVOR personal data module is not ready.");
    await setDoc(userDataRef,{payload:JSON.stringify(local),schemaVersion:1,updatedAt:new Date().toISOString()});
  }
  if(currentUser?.uid!==user.uid)return;
  window.SAVOR_SYNC_USER_DATA=async data=>{
    if(!currentUser||currentUser.uid!==user.uid)return;
    await setDoc(userDataRef,{payload:JSON.stringify(data),schemaVersion:1,updatedAt:new Date().toISOString()});
  };
  window.SAVOR_PERSONAL_SYNC_ERROR=null;
  window.SAVOR_PERSONAL_SYNC_READY=true;
  window.SAVOR_RENDER_PERSONAL_SYNC_STATUS?.();
}

if (config) {
  try {
    const app=getApps().length?getApp():initializeApp(config);
    auth=getAuth(app); db=getFirestore(app); storage=getStorage(app);
    await loadCloudRecipes();
    onAuthStateChanged(auth,async user=>{
      currentUser=user; isAdmin=false; adminCheckError=null; window.SAVOR_SYNC_USER_DATA=null; window.SAVOR_PERSONAL_SYNC_READY=false; window.SAVOR_PERSONAL_SYNC_ERROR=null; window.SAVOR_RENDER_PERSONAL_SYNC_STATUS?.();
      if(user) {
        try { const adminDoc=await getDoc(doc(db,"admins",user.uid)); isAdmin=adminDoc.exists()&&adminDoc.data()?.role==="admin"; }
        catch(error) {
          adminCheckError=error?.code ? `${error.code}: ${error.message||"Unable to read admin record"}` : (error?.message||"Unable to read admin record");
          console.error("SAVOR admin verification failed:",error);
        }
      }
      if(user) {
        try { await initializePersonalDataSync(user); }
        catch(error) {
          window.SAVOR_PERSONAL_SYNC_ERROR=error?.message||"Personal data sync unavailable";
          window.SAVOR_RENDER_PERSONAL_SYNC_STATUS?.();
          console.error("SAVOR personal data sync initialization failed:",error);
        }
      }
      await loadCloudRecipes();
      window.SAVOR_AUTH_STATE={signedIn:!!currentUser,isAdmin,email:currentUser?.email||null};
      if(window.SAVOR_APPLY_CLOUD_RECIPES)window.SAVOR_APPLY_CLOUD_RECIPES();
      const profile=document.querySelector("#profileBtn");
      if(profile){profile.textContent=isAdmin?"✧":"♡";profile.setAttribute("aria-label",isAdmin?"Author Mode":"Profile");}
      if(panel?.style.display==="flex")renderPanel();
    });
    window.SAVOR_AUTH={
      openPanel:showPanel,
      closePanel,
      editRecipe:async(id)=>{
        showPanel();
        const root=ensurePanel().querySelector("#savorAuthContent");
        if(!currentUser||!isAdmin){
          const message=root?.querySelector("#savorAuthStatus");
          if(message)message.textContent="Na úpravu receptov sa prihlás ako administrátor.";
          return;
        }
        let recipe=getAvailableRecipes().find(item=>String(item.id)===String(id));
        if(!recipe){
          await loadCloudRecipes();
          if(window.SAVOR_APPLY_CLOUD_RECIPES)window.SAVOR_APPLY_CLOUD_RECIPES();
          recipe=getAvailableRecipes().find(item=>String(item.id)===String(id));
        }
        if(!recipe){
          const status=root?.querySelector("#savorEditorStatus");
          if(status)status.textContent="Recept sa nenašiel. Obnov knižnicu a skús ho otvoriť znova.";
          return;
        }
        if(!root?.querySelector("#savorRecipeId"))renderPanel();
        const editorRoot=ensurePanel().querySelector("#savorAuthContent");
        selectedRecipeId=String(id);
        fillEditor(recipe);
        refreshRecipeSelect(editorRoot?.querySelector("#savorRecipeSearch")?.value||"");
        const status=editorRoot?.querySelector("#savorEditorStatus");
        if(status)status.textContent="Načítaný recept: "+(recipe.name||recipe.id)+" — teraz môžeš upraviť jeho údaje a uložiť zmeny.";
        const form=editorRoot?.querySelector("#savorEditorForm");
        if(form)form.scrollIntoView({behavior:"smooth",block:"start"});
      }
    };
  } catch(error) {
    console.error("SAVOR Firebase initialization failed:",error);
    window.SAVOR_AUTH={openPanel:showPanel,closePanel};
  }
} else {
  window.SAVOR_AUTH={openPanel:showPanel,closePanel};
}
if(window.SAVOR_FIREBASE_READY_RESOLVE)window.SAVOR_FIREBASE_READY_RESOLVE();
