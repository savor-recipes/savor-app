import { initializeApp, getApps, getApp, setLogLevel } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

// TEMPORARY AUTH DIAGNOSTICS: remove after the sign-in issue is identified.
setLogLevel("debug");
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, collection, setDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const config = window.SAVOR_FIREBASE_CONFIG;
let auth = null;
let db = null;
let currentUser = null;
let isAdmin = false;
let panel = null;
let cloudRecipes = [];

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

async function loadCloudRecipes() {
  if (!db) return;
  try {
    const snapshot = await getDocs(collection(db, "recipes"));
    cloudRecipes = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    window.SAVOR_CLOUD_RECIPES = cloudRecipes;
  } catch (error) {
    console.error("SAVOR cloud recipes could not be loaded:", error);
    window.SAVOR_CLOUD_RECIPES = [];
  }
}

function recipeOptions() {
  return getRecipes().map(recipe => `<option value="${escapeHtml(recipe.id)}">${escapeHtml(recipe.name || recipe.id)}</option>`).join("");
}
function editorMarkup() {
  return `
    <div style="border-top:1px solid var(--line,#eadfda);margin-top:20px;padding-top:18px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div><h3 style="margin:0;font-family:Georgia,serif;font-weight:500;font-size:23px">Author Mode</h3><p style="margin:4px 0 0;font-size:13px;color:var(--muted,#887b75)">Manage the SAVOR recipe library. Changes are saved to the protected database.</p></div>
        <span style="font-size:11px;padding:6px 10px;border-radius:99px;background:rgba(105,145,111,.13);color:#527d59">ADMIN VERIFIED</span>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;margin-top:16px">
        <select id="savorRecipeSelect" style="min-width:0;padding:11px;border:1px solid var(--line,#eadfda);border-radius:12px;background:var(--card,#fff);color:inherit"><option value="">Choose a recipe to edit…</option>${recipeOptions()}</select>
        <button id="savorLoadRecipe" style="padding:10px 14px;border:1px solid var(--line,#eadfda);border-radius:99px;background:transparent;color:inherit;cursor:pointer">Load</button>
        <button id="savorNewRecipe" style="padding:10px 14px;border:0;border-radius:99px;background:var(--accent,#c98f91);color:white;cursor:pointer">＋ New</button>
      </div>
      <div id="savorEditorForm" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px">
        <label style="font-size:12px;color:var(--muted,#887b75)">Recipe ID<input id="savorRecipeId" placeholder="e.g. creamy-tofu-bowl" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Recipe name<input id="savorRecipeName" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Short description<textarea id="savorRecipeDesc" rows="2" style="${inputStyle}"></textarea></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Calories (kcal)<input id="savorRecipeKcal" type="number" min="0" step="1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Protein (g)<input id="savorRecipeProtein" type="number" min="0" step="0.1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Carbs (g)<input id="savorRecipeCarbs" type="number" min="0" step="0.1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Fat (g)<input id="savorRecipeFat" type="number" min="0" step="0.1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Time (minutes)<input id="savorRecipeTime" type="number" min="0" step="1" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75)">Photo URL<input id="savorRecipeImage" type="url" placeholder="https://…" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Categories (comma separated)<input id="savorRecipeCats" placeholder="Breakfast, High Protein, Single Serve" style="${inputStyle}"></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Ingredients — one per line: name | amount | kcal/100g | protein/100g | carbs/100g | fat/100g<textarea id="savorRecipeIngredients" rows="6" placeholder="Greek yogurt | 200 g | 73 | 10 | 3.6 | 2&#10;Strawberries | 80 g | 32 | 0.7 | 7.7 | 0.3" style="${inputStyle}"></textarea><small style="display:block;margin-top:5px">Pri vyplnených údajoch na 100 g pri každej surovine sa výživové hodnoty automaticky spočítajú z množstiev. Staršie recepty bez údajov zostávajú zachované.</small></label>
        <label style="font-size:12px;color:var(--muted,#887b75);grid-column:1/-1">Method — one step per line<textarea id="savorRecipeSteps" rows="5" style="${inputStyle}"></textarea></label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button id="savorSaveRecipe" style="padding:12px 18px;border:0;border-radius:99px;background:var(--accent,#c98f91);color:white;font:inherit;font-weight:600;cursor:pointer">Save recipe</button>
        <button id="savorDeleteRecipe" style="padding:12px 18px;border:1px solid #d6aaa6;border-radius:99px;background:transparent;color:#a65d58;font:inherit;cursor:pointer">Remove from library</button>
      </div>
      <p id="savorEditorStatus" role="status" aria-live="polite" style="font-size:13px;color:var(--muted,#887b75);margin:10px 0 0">Choose an existing recipe or create a new one.</p>
    </div>`;
}
const inputStyle = "display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:10px 11px;border:1px solid var(--line,#eadfda);border-radius:10px;background:var(--card,#fff);color:inherit;font:inherit;font-size:14px";
function fillEditor(recipe) {
  const root = panel.querySelector("#savorAuthContent");
  const values = {
    savorRecipeId: recipe?.id || "", savorRecipeName: recipe?.name || "",
    savorRecipeDesc: recipe?.desc || recipe?.about || "", savorRecipeKcal: recipe?.kcal ?? "",
    savorRecipeProtein: recipe?.p ?? "", savorRecipeCarbs: recipe?.c ?? "",
    savorRecipeFat: recipe?.f ?? "", savorRecipeTime: recipe?.time ?? "",
    savorRecipeImage: recipe?.img || "", savorRecipeCats: (recipe?.cats || []).join(", "),
    savorRecipeIngredients: (recipe?.ingredients || []).map(x => `${x[0] || ""} | ${x[1] || ""}`).join("\n"),
    savorRecipeSteps: (recipe?.steps || []).join("\n")
  };
  Object.entries(values).forEach(([id,value]) => { const el=root.querySelector("#"+id); if(el)el.value=value; });
  root.querySelector("#savorEditorStatus").textContent = recipe ? "Loaded: " + recipe.name : "Ready for a new recipe.";
}
function bindEditor() {
  const root = panel.querySelector("#savorAuthContent");
  root.querySelector("#savorLoadRecipe").addEventListener("click", () => {
    const id=root.querySelector("#savorRecipeSelect").value;
    const recipe=getRecipes().find(item=>item.id===id);
    if(recipe)fillEditor(recipe);
  });
  root.querySelector("#savorNewRecipe").addEventListener("click", () => {
    fillEditor({id:"",name:"",desc:"",kcal:"",p:"",c:"",f:"",time:"",img:"",cats:[],ingredients:[],steps:[]});
    root.querySelector("#savorRecipeId").focus();
  });
  root.querySelector("#savorSaveRecipe").addEventListener("click", saveRecipe);
  root.querySelector("#savorDeleteRecipe").addEventListener("click", deleteRecipe);
}
function getEditorRecipe() {
  const root=panel.querySelector("#savorAuthContent");
  const val=id=>root.querySelector("#"+id).value.trim();
  const id=val("savorRecipeId").toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"");
  const name=val("savorRecipeName");
  if(!id || !name) throw new Error("Please enter both a recipe ID and a recipe name.");
  const existing=getRecipes().find(item=>item.id===id) || {};
  const ingredientRows=val("savorRecipeIngredients").split("\n").map(line=>line.trim()).filter(Boolean).map(line=>{
    const parts=line.split("|").map(x=>x.trim());
    if(parts.length<2 || !parts[0] || !parts[1]) throw new Error("Každá surovina musí mať názov a množstvo.");
    if(parts.length>2 && (parts.length!==6 || parts.slice(2).some(x=>x==="" || !Number.isFinite(Number(x)) || Number(x)<0))) throw new Error("Výživové údaje zadaj v poradí: kcal | bielkoviny | sacharidy | tuky na 100 g.");
    return {name:parts[0],amount:parts[1],nutrition:parts.length===6?{kcal:Number(parts[2]),p:Number(parts[3]),c:Number(parts[4]),f:Number(parts[5])}:null};
  });
  const ingredients=ingredientRows.map(x=>[x.name,x.amount]);
  const measurable=ingredientRows.length>0 && ingredientRows.every(x=>x.nutrition && /^(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(g|kg|ml|l)$/i.test(x.amount));
  let calculated=null;
  if(measurable){
    const totals={kcal:0,p:0,c:0,f:0};
    ingredientRows.forEach(x=>{
      const m=x.amount.match(/^(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(g|kg|ml|l)$/i);
      const raw=m[1].includes("/")?m[1].split("/").reduce((a,v,i)=>i===0?Number(v):a/Number(v),0):Number(m[1].replace(",",".")); 
      const grams=raw*(/^(kg|l)$/i.test(m[2])?1000:1);
      Object.keys(totals).forEach(k=>totals[k]+=grams*x.nutrition[k]/100);
    });
    const portions=Math.max(1,Number(existing.yieldCount)||1);
    calculated={kcal:Math.round(totals.kcal/portions),p:Math.round(totals.p/portions*10)/10,c:Math.round(totals.c/portions*10)/10,f:Math.round(totals.f/portions*10)/10};
  }
  const steps=val("savorRecipeSteps").split("\n").map(x=>x.trim()).filter(Boolean);
  if(!ingredients.length || !steps.length) throw new Error("Add at least one ingredient and one method step.");
  return {
    ...existing, id, name, desc:val("savorRecipeDesc"), about:val("savorRecipeDesc"),
    kcal:calculated?.kcal ?? (Number(val("savorRecipeKcal"))||0), p:calculated?.p ?? (Number(val("savorRecipeProtein"))||0),
    c:calculated?.c ?? (Number(val("savorRecipeCarbs"))||0), f:calculated?.f ?? (Number(val("savorRecipeFat"))||0),
    time:Number(val("savorRecipeTime"))||0, img:val("savorRecipeImage"),
    cats:val("savorRecipeCats").split(",").map(x=>x.trim()).filter(Boolean),
    ingredients, steps, yieldCount:Math.max(1,Number(existing.yieldCount)||1),
    source:existing.source||"SAVOR Author Mode", nutritionStatus:calculated?"Automaticky vypočítané z výživových údajov surovín.":"Výživové hodnoty treba overiť podľa konkrétnych surovín.",
    nutritionExtras:existing.nutritionExtras||{fiber:null,sugars:null,saturatedFat:null,salt:null,status:"review",coverage:0,missingIngredients:[],reviewFlags:["Výživové hodnoty treba overiť."],method:"Manuálne zadané hodnoty – pred publikovaním overiť."}
  };
}
async function saveRecipe() {
  const status=panel.querySelector("#savorEditorStatus");
  try {
    if(!isAdmin || !currentUser) throw new Error("Administrator access is required.");
    const recipe=getEditorRecipe();
    status.textContent="Saving recipe…";
    await setDoc(doc(db,"recipes",recipe.id),{...recipe,deleted:false,updatedAt:new Date().toISOString(),updatedBy:currentUser.uid});
    await loadCloudRecipes();
    if(window.SAVOR_APPLY_CLOUD_RECIPES)window.SAVOR_APPLY_CLOUD_RECIPES();
    const select=panel.querySelector("#savorRecipeSelect");
    select.innerHTML='<option value="">Choose a recipe to edit…</option>'+recipeOptions();
    select.value=recipe.id;
    status.textContent="Saved. The published recipe feed will now use this version.";
  } catch(error) { status.textContent=error?.message||"Could not save recipe."; }
}
async function deleteRecipe() {
  const status=panel.querySelector("#savorEditorStatus");
  const id=panel.querySelector("#savorRecipeId").value.trim();
  if(!id) { status.textContent="Load a recipe first."; return; }
  if(!window.confirm("Remove this recipe from the public SAVOR library?"))return;
  try {
    if(!isAdmin || !currentUser) throw new Error("Administrator access is required.");
    await setDoc(doc(db,"recipes",id),{id,deleted:true,updatedAt:new Date().toISOString(),updatedBy:currentUser.uid});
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
    root.innerHTML=`<p style="margin:0;color:var(--muted,#887b75);font-size:13px">Signed in as</p><p style="font-weight:600;overflow-wrap:anywhere">${account}</p><div style="padding:14px;border-radius:16px;background:rgba(190,130,90,.12)"><b>Admin access not granted</b><p style="margin:6px 0 0;font-size:13px">This account is signed in, but it is not listed as a SAVOR administrator.</p></div><button id="savorGoogleSignOut" style="margin-top:18px;padding:12px 18px;border:1px solid var(--line,#eadfda);border-radius:999px;background:transparent;color:inherit;cursor:pointer">Sign out</button>`;
    root.querySelector("#savorGoogleSignOut").addEventListener("click",()=>signOut(auth));
    return;
  }
  root.innerHTML=`<p style="margin:0;color:var(--muted,#887b75);font-size:13px">Signed in as</p><p style="font-weight:600;overflow-wrap:anywhere">${account}</p>${editorMarkup()}<button id="savorGoogleSignOut" style="margin-top:18px;padding:10px 16px;border:1px solid var(--line,#eadfda);border-radius:999px;background:transparent;color:inherit;cursor:pointer">Sign out</button>`;
  bindEditor();
}

if (config) {
  try {
    const app=getApps().length?getApp():initializeApp(config);
    auth=getAuth(app); db=getFirestore(app);
    await loadCloudRecipes();
    onAuthStateChanged(auth,async user=>{
      currentUser=user; isAdmin=false;
      if(user) {
        try { const adminDoc=await getDoc(doc(db,"admins",user.uid)); isAdmin=adminDoc.exists()&&adminDoc.data()?.role==="admin"; }
        catch(error) { console.error("SAVOR admin verification failed:",error); }
      }
      await loadCloudRecipes();
      if(window.SAVOR_APPLY_CLOUD_RECIPES)window.SAVOR_APPLY_CLOUD_RECIPES();
      window.SAVOR_AUTH_STATE={signedIn:!!currentUser,isAdmin,email:currentUser?.email||null};
      const profile=document.querySelector("#profileBtn");
      if(profile){profile.textContent=isAdmin?"✧":"♡";profile.setAttribute("aria-label",isAdmin?"Author Mode":"Profile");}
      if(panel?.style.display==="flex")renderPanel();
    });
    window.SAVOR_AUTH={openPanel:showPanel,closePanel,editRecipe:(id)=>{showPanel();const recipe=getRecipes().find(item=>item.id===id);if(recipe){const root=ensurePanel().querySelector("#savorAuthContent");const select=root.querySelector("#savorRecipeSelect");if(select)select.value=id;fillEditor(recipe);}}};
  } catch(error) {
    console.error("SAVOR Firebase initialization failed:",error);
    window.SAVOR_AUTH={openPanel:showPanel,closePanel};
  }
} else {
  window.SAVOR_AUTH={openPanel:showPanel,closePanel};
}
if(window.SAVOR_FIREBASE_READY_RESOLVE)window.SAVOR_FIREBASE_READY_RESOLVE();
