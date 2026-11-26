import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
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
const db = getFirestore(app);

const $ = (id) => document.getElementById(id);
const loginView = $("login-view");
const chatView = $("chat-view");
const messages = $("messages");
const input = $("input");
let unsubscribe = null;

function show(view) {
  loginView.hidden = view !== "login";
  chatView.hidden = view !== "chat";
}

function showEmpty() {
  messages.innerHTML =
    '<p class="pt-8 text-center text-sm text-slate-400">I Miss You Always!</p>';
}

function addMessage(text, mine, sender) {
  const row = document.createElement("div");
  row.className = "flex " + (mine ? "justify-end" : "justify-start");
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
      ? "Mali ang email o password."
      : "Hindi naka-login: " + err.code;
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

  // Itatanong ang pangalan isang beses lang, saved na sa account
  if (!user.displayName) {
    const name = (prompt("Ilagay mo name mo baby?") || "Me").trim();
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
        '<p class="pt-8 text-center text-sm text-red-500">Walang access: ' +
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
  if (!text || !user) return;
  input.value = "";
  autoGrow();
  input.focus();
  try {
    await addDoc(collection(db, "messages"), {
      text,
      uid: user.uid,
      sender: user.displayName || "Ako",
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    alert("Hindi naipadala: " + err.code);
  }
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("chat-form").requestSubmit();
  }
});
