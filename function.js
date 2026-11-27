import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  setPersistence,
  browserSessionPersistence,
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBBizB7KqTvAi_jIF_EcAx5Gd4Xi0LOmdk",
  authDomain: "two-way-chat-54484.firebaseapp.com",
  projectId: "two-way-chat-54484",
  storageBucket: "two-way-chat-54484.firebasestorage.app",
  messagingSenderId: "1039277883728",
  appId: "1:1039277883728:web:5a74a9f63b276b660cac55",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Session lang ang login: mawawala kapag isinara ang tab o app
setPersistence(auth, browserSessionPersistence);
const db = getFirestore(app);

const $ = (id) => document.getElementById(id);
const loginView = $("login-view");
const chatView = $("chat-view");
const messages = $("messages");
const input = $("input");
const sendLabel = $("send-label");
const sendBtn = $("send-btn");
const sendSpinner = $("send-spinner");
let unsubscribe = null;

// ----- 1. DITO ILALAGAY ANG PRIVACY GUARD (pagkatapos ma-declare ang `messages`) -----
const SAFE_URL = "https://classroom.google.com/";
let guardPaused = false; // para hindi ma-trigger ng prompt()/alert()

function panic() {
  if (guardPaused) return;
  signOut(auth).catch(() => {}); // best-effort logout
  messages.innerHTML = "";
  document.body.style.display = "none";
  location.replace(SAFE_URL);
}

// Nag-switch ng tab / nag-home / nag-lock ng phone / nag-app switcher
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") panic();
});
// Nag-close ng tab o page
window.addEventListener("pagehide", panic);
// Nawala ang focus sa window
window.addEventListener("blur", panic);
// Bumalik mula sa back/forward cache
window.addEventListener("pageshow", (e) => {
  if (e.persisted) panic();
});

function show(view) {
  loginView.hidden = view !== "login";
  chatView.hidden = view !== "chat";
}

function showEmpty() {
  messages.innerHTML =
    '<p class="pt-8 text-center text-sm text-slate-400">I Miss You Always!</p>';
}

// Spinner sa Send button: on = nagse-send pa, off = tapos na
function setSending(on) {
  sendBtn.disabled = on;
  sendSpinner.classList.toggle("hidden", !on);
  sendLabel.classList.toggle("hidden", on);
}

function addMessage(text, mine, sender) {
  const row = document.createElement("div");
  row.className = "flex " + (mine ? "justify-end" : "justify-start");

  if (!mine) {
    const avatar = document.createElement("div");
    avatar.style.cssText =
      "width:32px;height:32px;flex-shrink:0;border-radius:9999px;" +
      "background:#cbd5e1;color:#64748b;display:flex;align-items:center;justify-content:center;" +
      "margin-right:8px;";
    avatar.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="20" height="20">' +
      '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.33 0-8 1.67-8 5v1h16v-1c0-3.33-4.67-5-8-5Z"/>' +
      "</svg>";
    row.appendChild(avatar);
  }

  const bubble = document.createElement("div");
  bubble.className =
    "max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-base " +
    (mine
      ? "bg-blue-600 text-white"
      : "bg-white text-slate-900 border border-slate-200");
  if (!mine && sender) {
    const name = document.createElement("div");
    name.className = "mb-0.5 text-xs text-slate-500";
    name.textContent = sender;
    bubble.appendChild(name);
  }
  bubble.appendChild(document.createTextNode(text));
  row.appendChild(bubble);
  messages.appendChild(row);
}

function autoGrow() {
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
}
input.addEventListener("input", autoGrow);

// ----- Login -----
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  $("login-error").textContent = "";
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(
      auth,
      $("email").value.trim(),
      $("password").value,
    );
  } catch (err) {
    const bad = [
      "auth/invalid-credential",
      "auth/wrong-password",
      "auth/user-not-found",
      "auth/invalid-email",
    ];
    $("login-error").textContent = bad.includes(err.code)
      ? "Wrong email or password."
      : "You are not login: " + err.code;
  } finally {
    btn.disabled = false;
  }
});

$("logout").addEventListener("click", () => signOut(auth));

// ----- Auth state -----
onAuthStateChanged(auth, async (user) => {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  messages.innerHTML = "";

  if (!user) {
    $("login-form").reset();
    $("login-error").textContent = "";
    show("login");
    return;
  }

  // ----- 2. DITO SA PAGTATANONG NG PANGALAN -----
  if (!user.displayName) {
    guardPaused = true;
    const name = (prompt("Enter your name, baby!") || "Me").trim();
    setTimeout(() => (guardPaused = false), 300);
    await updateProfile(user, { displayName: name });
  }

  show("chat");

  const q = query(collection(db, "messages"), orderBy("createdAt"), limit(200));
  unsubscribe = onSnapshot(
    q,
    (snap) => {
      messages.innerHTML = "";
      if (snap.empty) {
        showEmpty();
        return;
      }
      snap.forEach((d) => {
        const m = d.data();
        addMessage(m.text, m.uid === user.uid, m.sender);
      });
      messages.scrollTop = messages.scrollHeight;
    },
    (err) => {
      messages.innerHTML =
        '<p class="pt-8 text-center text-sm text-red-500">No access: ' +
        err.code +
        "</p>";
    },
  );
});

// ----- Send -----
$("chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  const user = auth.currentUser;
  if (!text || !user || sendBtn.disabled) return;

  setSending(true);
  input.value = "";
  autoGrow();
  try {
    await addDoc(collection(db, "messages"), {
      text,
      uid: user.uid,
      sender: user.displayName || "Ako",
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    input.value = text; // ibalik ang message para hindi mawala
    autoGrow();

    // ----- 3. DITO SA SEND CATCH BLOCK -----
    guardPaused = true;
    alert("Cant send: " + err.code);
    setTimeout(() => (guardPaused = false), 300);
  } finally {
    setSending(false);
    input.focus();
  }
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("chat-form").requestSubmit();
  }
});
