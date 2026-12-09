import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const config = window.SAVOR_FIREBASE_CONFIG;
let auth = null;
let db = null;
let currentUser = null;
let isAdmin = false;
let panel = null;
let statusMessage = "Checking sign-in…";

function ensurePanel() {
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "savorAuthPanel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "savorAuthTitle");
  panel.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(35,25,25,.42);display:none;align-items:center;justify-content:center;padding:20px;font-family:inherit";
  panel.innerHTML = `
    <section style="width:min(440px,100%);background:var(--card,#fff);color:var(--text,#292321);border:1px solid var(--line,#eadfda);border-radius:24px;padding:26px;box-shadow:0 20px 70px rgba(0,0,0,.18)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
        <div><div style="font-size:11px;letter-spacing:.18em;color:var(--muted,#887b75)">SAVOR · ACCOUNT</div><h2 id="savorAuthTitle" style="font-family:Georgia,serif;font-weight:500;margin:8px 0 0;font-size:28px">Your account</h2></div>
        <button id="savorAuthClose" aria-label="Close" style="border:0;background:transparent;font-size:28px;cursor:pointer;color:inherit">×</button>
      </div>
      <div id="savorAuthContent" style="margin-top:20px;line-height:1.55"></div>
    </section>`;
  document.body.appendChild(panel);
  panel.addEventListener("click", event => { if (event.target === panel) closePanel(); });
  panel.querySelector("#savorAuthClose").addEventListener("click", closePanel);
  return panel;
}

function closePanel() {
  if (panel) panel.style.display = "none";
}

function renderPanel() {
  const root = ensurePanel().querySelector("#savorAuthContent");
  if (!config) {
    root.innerHTML = "<p>Firebase configuration is missing. Please contact the SAVOR owner.</p>";
    return;
  }
  if (!currentUser) {
    root.innerHTML = `
      <p style="color:var(--muted,#887b75)">Sign in with the Google account that owns SAVOR.</p>
      <button id="savorGoogleSignIn" style="width:100%;margin-top:12px;padding:13px 18px;border:0;border-radius:999px;background:var(--accent,#c98f91);color:white;font:inherit;font-weight:600;cursor:pointer">Continue with Google</button>
      <p id="savorAuthStatus" aria-live="polite" style="font-size:13px;color:var(--muted,#887b75);margin-top:12px"></p>`;
    root.querySelector("#savorGoogleSignIn").addEventListener("click", async () => {
      const status = root.querySelector("#savorAuthStatus");
      status.textContent = "Opening Google sign-in…";
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        await signInWithPopup(auth, provider);
      } catch (error) {
        status.textContent = error?.message || "Google sign-in failed.";
      }
    });
    return;
  }

  const account = currentUser.email || "Google account";
  const adminContent = isAdmin
    ? '<div style="margin-top:16px;padding:14px;border-radius:16px;background:rgba(105,145,111,.12)"><b style="color:#527d59">Admin access verified</b><p style="margin:6px 0 0;font-size:13px">This Google account matches the protected admins collection.</p></div><p style="font-size:13px;color:var(--muted,#887b75);margin-top:14px">Author Mode tools are being connected next. Your existing recipe library remains unchanged.</p>'
    : '<div style="margin-top:16px;padding:14px;border-radius:16px;background:rgba(190,130,90,.12)"><b>Admin access not granted</b><p style="margin:6px 0 0;font-size:13px">This account is signed in, but it is not listed as a SAVOR administrator.</p></div>';
  root.innerHTML = `
    <p style="margin:0;color:var(--muted,#887b75);font-size:13px">Signed in as</p>
    <p style="font-weight:600;overflow-wrap:anywhere;margin:3px 0 0">${account.replace(/[&<>"']/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[ch]))}</p>
    ${adminContent}
    <button id="savorGoogleSignOut" style="width:100%;margin-top:18px;padding:12px 18px;border:1px solid var(--line,#eadfda);border-radius:999px;background:transparent;color:inherit;font:inherit;cursor:pointer">Sign out</button>`;
  root.querySelector("#savorGoogleSignOut").addEventListener("click", async () => {
    try { await signOut(auth); }
    catch (error) { window.alert(error?.message || "Could not sign out."); }
  });
}

function openPanel() {
  ensurePanel().style.display = "flex";
  renderPanel();
}

if (config) {
  try {
    const app = getApps().length ? getApp() : initializeApp(config);
    auth = getAuth(app);
    db = getFirestore(app);
    onAuthStateChanged(auth, async user => {
      currentUser = user;
      isAdmin = false;
      statusMessage = user ? "Checking administrator access…" : "Signed out";
      if (user) {
        try {
          const adminDoc = await getDoc(doc(db, "admins", user.uid));
          isAdmin = adminDoc.exists() && adminDoc.data()?.role === "admin";
          statusMessage = isAdmin ? "Administrator verified" : "Signed in without administrator access";
        } catch (error) {
          statusMessage = "Could not verify administrator access";
          console.error("SAVOR admin verification failed:", error);
        }
      }
      window.SAVOR_AUTH_STATE = { signedIn: !!currentUser, isAdmin, email: currentUser?.email || null, status: statusMessage };
      if (panel?.style.display === "flex") renderPanel();
    });
    window.SAVOR_AUTH = { openPanel, closePanel };
  } catch (error) {
    console.error("SAVOR Firebase initialization failed:", error);
    window.SAVOR_AUTH = { openPanel: () => { ensurePanel().style.display = "flex"; renderPanel(); }, closePanel };
  }
} else {
  window.SAVOR_AUTH = { openPanel, closePanel };
}
