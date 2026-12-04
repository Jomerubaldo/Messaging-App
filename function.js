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
  doc,
  updateDoc,
  deleteField,
  writeBatch,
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

// ----- Display names (privacy aliases) -----
// Totoong pangalan sa account/Firestore -> simpleng pangalan sa UI.
function displayName(name) {
  const clean = String(name || "").trim();
  const key = clean.toLowerCase();
  if (key.startsWith("jomer")) return "Jomer";
  if (key.startsWith("cristine")) return "Cristine";
  return clean;
}
const loginView = $("login-view");
const chatView = $("chat-view");
const messages = $("messages");
const input = $("input");
const sendLabel = $("send-label");
const sendBtn = $("send-btn");
const sendSpinner = $("send-spinner");
const replyBar = $("reply-bar");
const replyName = $("reply-name");
const replyText = $("reply-text");
const replyPopup = $("reply-popup");
const toastRoot = $("toast-root");
const nameDialog = $("name-dialog");
const themeToggle = $("theme-toggle");
const themeIconSun = $("icon-sun");
const themeIconMoon = $("icon-moon");

let unsubscribe = null;
let replyTo = null;
let pendingReply = null;
let pendingAnchor = null;
let isSending = false;
let knownMessageIds = new Set();
let cancelNameDialog = null;

// ----- 1. PRIVACY GUARD + TRACE CLEANUP (best-effort) -----
const SAFE_URL = "https://classroom.google.com/";
let panicked = false;

// Kapag nag-load: linisin ang URL bago ito maging history entry.
// Hindi nito mabubura ang mga lumang entry — browser ang may kontrol sa kanila.
try {
  history.replaceState(null, "", location.pathname);
} catch (_) {}

// Cache API ay origin-scoped; hindi kasama ang CDN o ibang website.
async function clearAppCaches() {
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch (_) {}
}

function clearLocalTraces() {
  input.value = "";
  autoGrow();
  clearReply();
  messages.innerHTML = "";
  knownMessageIds.clear();
  try {
    sessionStorage.clear();
  } catch (_) {}
  try {
    // Tanggalin lang ang sarili nating keys kung may ibang app sa parehong origin.
    Object.keys(localStorage)
      .filter((key) => key.startsWith("two-way-chat:"))
      .forEach((key) => localStorage.removeItem(key));
  } catch (_) {}
  clearAppCaches(); // fire-and-forget
}

function panic() {
  if (panicked) return;
  panicked = true;
  signOut(auth).catch(() => {}); // best-effort logout
  clearLocalTraces();

  // Palitan ang current history entry ng neutral, same-origin URL.
  // Ang location.replace sa ibaba ang nagpapalit sa entry na ito ng SAFE_URL.
  try {
    history.replaceState(null, "", location.pathname);
  } catch (_) {}

  document.body.style.display = "none";
  location.replace(SAFE_URL);
}

// Nag-switch ng tab / nag-home / nag-lock ng phone / nag-app switcher
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") panic();
});
// Nag-close ng tab o nag-back
window.addEventListener("pagehide", panic);
// Nawala ang focus sa window
window.addEventListener("blur", panic);
// Bumalik mula sa back/forward cache
window.addEventListener("pageshow", (e) => {
  if (e.persisted) panic();
});

// ----- UI helpers -----
function show(view) {
  loginView.hidden = view !== "login";
  chatView.hidden = view !== "chat";
  const isChat = view === "chat";
  document.body.classList.toggle("chat-open", isChat);
  // Laging light ang login; ang chat lang ang sumusunod sa saved theme.
  applyTheme(isChat ? getTheme() : "light");
}

function showEmpty() {
  messages.innerHTML = `
    <div class="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <div class="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-7 w-7" aria-hidden="true">
          <path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" />
          <path d="M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27" />
        </svg>
      </div>
      <div>
        <p class="text-sm font-semibold text-foreground">I Miss You Always!</p>
        <p class="mt-1 text-xs text-muted-foreground">Start the conversation — your messages will appear here.</p>
      </div>
    </div>`;
}

function showErrorState(code) {
  messages.innerHTML = `
    <div class="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
      <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6" aria-hidden="true">
          <circle cx="12" cy="12" r="10" /><line x1="12" x2="12" y1="8" y2="12" /><line x1="12" x2="12.01" y1="16" y2="16" />
        </svg>
      </div>
      <p class="text-sm font-medium text-foreground">Can't load messages</p>
      <p id="messages-error-detail" class="text-xs text-muted-foreground"></p>
    </div>`;
  $("messages-error-detail").textContent = code
    ? "Error: " + code
    : "Please check your connection and try again.";
}

function toastIcon(type) {
  if (type === "success") {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/></svg>';
  }
  if (type === "info") {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>';
}

function showToast(message, type = "error") {
  while (toastRoot.children.length >= 3) {
    toastRoot.firstElementChild.remove();
  }

  const el = document.createElement("div");
  el.setAttribute("role", "status");
  el.className =
    "toast-in pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lg";
  if (type === "error") el.classList.add("border-destructive/30");

  const icon = document.createElement("span");
  icon.className =
    "mt-0.5 shrink-0 " +
    (type === "error"
      ? "text-destructive"
      : type === "success"
        ? "text-emerald-600"
        : "text-primary");
  icon.innerHTML = toastIcon(type);

  const text = document.createElement("span");
  text.className = "min-w-0 flex-1 leading-snug";
  text.textContent = message;

  el.append(icon, text);
  toastRoot.appendChild(el);

  setTimeout(() => {
    el.classList.remove("toast-in");
    el.classList.add("toast-out");
    setTimeout(() => el.remove(), 200);
  }, 4000);
}

function showLoginError(message) {
  $("login-error-text").textContent = message;
  $("login-error").hidden = false;
}

function hideLoginError() {
  $("login-error").hidden = true;
  $("login-error-text").textContent = "";
}

// Spinner sa Send button: on = nagse-send pa, off = tapos na
function setSending(on) {
  isSending = on;
  sendSpinner.classList.toggle("hidden", !on);
  sendLabel.classList.toggle("hidden", on);
  sendBtn.disabled = on || !input.value.trim();
  sendBtn.setAttribute("aria-busy", on ? "true" : "false");
}

// ----- Reply (Messenger-style hold/right-click) -----
function clearReply() {
  replyTo = null;
  replyBar.hidden = true;
  replyName.textContent = "";
  replyText.textContent = "";
  hideReplyPopup();
}

function startReply(text, sender, uid) {
  replyTo = { text, sender: displayName(sender) || "Ako", uid: uid || "" };
  replyName.textContent = "Replying to " + replyTo.sender;
  replyText.textContent = text;
  replyBar.hidden = false;
  input.focus();
}

$("reply-cancel").addEventListener("click", () => {
  clearReply();
  input.focus();
});

function hideReplyPopup() {
  replyPopup.hidden = true;
  pendingReply = null;
  if (pendingAnchor) {
    pendingAnchor.classList.remove("reply-highlight");
  }
  pendingAnchor = null;
}

// Messenger-style: puting toolbar sa ibabaw mismo ng bubble, hindi nakapatong.
function showReplyPopup(row) {
  hideReplyPopup();
  const anchor = row.querySelector("[data-bubble]") || row;
  pendingReply = {
    text: row.dataset.text,
    sender: row.dataset.sender,
    uid: row.dataset.uid,
  };
  pendingAnchor = anchor;
  anchor.classList.add("reply-highlight");

  const rect = anchor.getBoundingClientRect();
  replyPopup.hidden = false;

  const popupW = replyPopup.offsetWidth;
  const popupH = replyPopup.offsetHeight;
  const left = Math.min(
    Math.max(8, rect.left + rect.width / 2 - popupW / 2),
    window.innerWidth - popupW - 8,
  );
  let top = rect.top - popupH - 8;
  if (top < 8) {
    top = Math.min(window.innerHeight - popupH - 8, rect.bottom + 8);
  }
  replyPopup.style.left = left + "px";
  replyPopup.style.top = top + "px";
}

replyPopup.addEventListener("click", () => {
  if (!pendingReply) return;
  startReply(pendingReply.text, pendingReply.sender, pendingReply.uid);
  hideReplyPopup();
});

// 12-hour, Philippines time (Asia/Manila) — hindi nakadepende sa device timezone.
const timeFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const dayKeyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dayLabelFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  month: "long",
  day: "numeric",
  year: "numeric",
});

function toDate(value) {
  if (!value) return null;
  const date =
    typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(value) {
  const date = toDate(value);
  if (!date) return "";
  return timeFormatter.format(date); // hal.: "1:00 PM"
}

function manilaDateKey(date) {
  const parts = dayKeyFormatter.formatToParts(date);
  const get = (type) =>
    (parts.find((part) => part.type === type) || {}).value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

function formatDayLabel(date) {
  const key = manilaDateKey(date);
  const now = new Date();
  if (key === manilaDateKey(now)) return "Today";
  if (key === manilaDateKey(new Date(now.getTime() - 86400000))) {
    return "Yesterday";
  }
  return dayLabelFormatter.format(date);
}

function statusIcon(status) {
  if (status === "Sending…") {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>';
  }
  if (status === "Seen") {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3 text-primary" aria-hidden="true"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
}

function addDaySeparator(label) {
  const wrap = document.createElement("div");
  wrap.className = "flex justify-center py-2";
  const chip = document.createElement("span");
  chip.className =
    "rounded-full border border-border bg-background/80 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-sm";
  chip.textContent = label;
  wrap.appendChild(chip);
  messages.appendChild(wrap);
}

function addMessage(
  text,
  mine,
  sender,
  createdAt,
  uid,
  reply,
  id,
  reactions,
  status,
  animate,
) {
  const reactionUids = Object.keys(reactions || {});
  const myUidNow = auth.currentUser ? auth.currentUser.uid : "";
  const row = document.createElement("div");
  row.dataset.id = id || "";
  row.dataset.reacted = reactionUids.includes(myUidNow) ? "1" : "0";
  row.style.touchAction = "manipulation"; // iwas zoom kapag double tap
  row.className =
    "flex select-none items-end gap-2 sm:select-text " +
    (mine ? "justify-end" : "justify-start") +
    (animate ? " message-in" : "");
  row.style.setProperty("-webkit-touch-callout", "none");
  row.title = "Hold or right-click to reply";
  row.dataset.text = text;
  row.dataset.sender = sender || "";
  row.dataset.uid = uid || "";

  if (!mine) {
    // Generic user icon para hindi makilala kung sino ang kausap.
    const avatar = document.createElement("div");
    avatar.className =
      "mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground ring-1 ring-border";
    avatar.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
    row.appendChild(avatar);
  }

  // Column wrapper: quote -> main bubble -> status
  const col = document.createElement("div");
  col.className =
    "flex min-w-0 max-w-[82%] flex-col " +
    (reactionUids.length ? "mb-3 " : "") +
    (mine ? "items-end" : "items-start");

  if (reply) {
    const myUid = auth.currentUser ? auth.currentUser.uid : "";
    const repliedToMine = reply.uid && reply.uid === myUid;
    const them = displayName(reply.sender) || "Ako";
    const who = displayName(sender) || "They";

    let labelText;
    if (mine) {
      labelText = repliedToMine
        ? "You replied to yourself"
        : "You replied to " + them;
    } else {
      labelText = repliedToMine
        ? who + " replied to you"
        : who + " replied to " + (reply.uid === uid ? "themselves" : them);
    }

    const quote = document.createElement("div");
    quote.className =
      "mb-1 w-fit max-w-full overflow-hidden rounded-xl border-l-2 border-primary/60 bg-muted/70 px-3 py-2 text-left";

    const qLabel = document.createElement("div");
    qLabel.className =
      "mb-0.5 flex items-center gap-1 text-[11px] font-medium text-primary";
    qLabel.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="h-3 w-3 shrink-0" aria-hidden="true"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11Z"/></svg>';
    const qLabelText = document.createElement("span");
    qLabelText.className = "truncate";
    qLabelText.textContent = labelText;
    qLabel.appendChild(qLabelText);

    const qText = document.createElement("div");
    qText.className =
      "line-clamp-3 whitespace-pre-wrap break-words text-sm text-muted-foreground";
    qText.textContent = reply.text;

    quote.append(qLabel, qText);
    col.appendChild(quote);
  }

  // Main bubble
  const bubble = document.createElement("div");
  bubble.className =
    "relative z-10 w-fit max-w-full whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-relaxed shadow-sm " +
    (mine
      ? "rounded-br-md bg-primary text-primary-foreground"
      : "rounded-bl-md border border-border bg-card text-card-foreground");
  bubble.dataset.bubble = "1";

  if (!mine && displayName(sender)) {
    const name = document.createElement("div");
    name.className = "mb-0.5 text-[11px] font-semibold text-primary";
    name.textContent = displayName(sender);
    bubble.appendChild(name);
  }

  bubble.appendChild(document.createTextNode(text));

  const time = document.createElement("div");
  time.className =
    "mt-1 text-right text-[10px] " +
    (mine ? "text-primary-foreground/70" : "text-muted-foreground");
  time.textContent = formatTime(createdAt);
  bubble.appendChild(time);

  // Heart reaction badge (nasa gilid-ibaba ng bubble, parang Messenger)
  if (reactionUids.length) {
    const badge = document.createElement("div");
    badge.className =
      "pop-in absolute -bottom-3 flex items-center gap-0.5 rounded-full border border-border bg-popover px-1.5 py-0.5 text-xs shadow-sm " +
      (mine ? "left-2" : "right-2");
    badge.textContent =
      "❤️" + (reactionUids.length > 1 ? " " + reactionUids.length : "");
    bubble.appendChild(badge);
  }

  col.appendChild(bubble);

  // Delivered / Seen label sa ilalim ng bubble
  if (status) {
    const st = document.createElement("div");
    st.className =
      "mt-1 flex items-center gap-1 text-[11px] text-muted-foreground " +
      (mine ? "justify-end" : "justify-start") +
      (reactionUids.length ? " pt-3" : "");
    const icon = document.createElement("span");
    icon.className = "flex";
    icon.innerHTML = statusIcon(status);
    const label = document.createElement("span");
    label.textContent = status;
    st.append(icon, label);
    col.appendChild(st);
  }

  row.appendChild(col);
  messages.appendChild(row);
}

function autoGrow() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
}

const prefersReducedMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)",
).matches;

function scrollToBottom(instant) {
  messages.scrollTo({
    top: messages.scrollHeight,
    behavior: instant || prefersReducedMotion ? "auto" : "smooth",
  });
}

input.addEventListener("input", () => {
  autoGrow();
  if (!isSending) sendBtn.disabled = !input.value.trim();
});

// ----- Login -----
function setLoginLoading(on) {
  const btn = $("login-btn");
  btn.disabled = on;
  btn.setAttribute("aria-busy", on ? "true" : "false");
  $("login-spinner").classList.toggle("hidden", !on);
  $("login-label").classList.toggle("hidden", on);
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  hideLoginError();
  setLoginLoading(true);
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
    showLoginError(
      bad.includes(err.code)
        ? `Wrong password. Try again or click "Forgot password?" for more options.`
        : "You are not login: " + err.code,
    );
    setLoginLoading(false);
  }
});

// Show / hide password
$("toggle-password").addEventListener("click", () => {
  const password = $("password");
  const show = password.type === "password";
  password.type = show ? "text" : "password";
  $("eye-open").classList.toggle("hidden", show);
  $("eye-off").classList.toggle("hidden", !show);
  $("toggle-password").setAttribute(
    "aria-label",
    show ? "Hide password" : "Show password",
  );
  password.focus();
});

// ----- Name dialog (replaces prompt()) -----
function askName() {
  return new Promise((resolve) => {
    const form = $("name-form");
    const nameInput = $("name-input");
    const skip = $("name-skip");

    nameInput.value = "";
    nameDialog.hidden = false;
    requestAnimationFrame(() => nameInput.focus());

    let settled = false;

    const cleanup = () => {
      form.removeEventListener("submit", onSubmit);
      skip.removeEventListener("click", onSkip);
      document.removeEventListener("keydown", onKeyDown);
      cancelNameDialog = null;
      nameDialog.hidden = true;
    };

    const finish = (name) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(name);
    };

    const onSubmit = (e) => {
      e.preventDefault();
      finish(nameInput.value.trim() || "Me");
    };

    const onSkip = () => finish("Me");

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish("Me");
      }
    };

    cancelNameDialog = onSkip;
    form.addEventListener("submit", onSubmit);
    skip.addEventListener("click", onSkip);
    document.addEventListener("keydown", onKeyDown);
  });
}

// ----- Theme (light / dark, naka-save sa localStorage) -----
const THEME_KEY = "ourspace-theme";

function getTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch (_) {
    return "light";
  }
}

function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.classList.toggle("dark", dark);
  themeIconSun.classList.toggle("hidden", !dark);
  themeIconMoon.classList.toggle("hidden", dark);
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute(
    "aria-label",
    dark ? "Switch to light mode" : "Switch to dark mode",
  );
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0a0a0a" : "#ffffff");
}

themeToggle.addEventListener("click", () => {
  const next = getTheme() === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {}
  applyTheme(next);
});

// ----- Seen tracking -----
const seenInFlight = new Set();

async function markSeen(docs, user) {
  // Bukas lang at nakikita ang chat saka mamamarkahan
  if (document.visibilityState !== "visible") return;

  const batch = writeBatch(db);
  let count = 0;

  docs.forEach((d) => {
    const m = d.data();
    if (m.uid === user.uid) return; // sarili kong message, skip
    if (m.seenBy && m.seenBy[user.uid]) return; // seen na
    if (d.metadata.hasPendingWrites || seenInFlight.has(d.id)) return;

    seenInFlight.add(d.id);
    batch.update(d.ref, { ["seenBy." + user.uid]: serverTimestamp() });
    count++;
  });

  if (!count) return;
  try {
    await batch.commit();
  } catch (_) {
    seenInFlight.clear(); // para ma-retry sa susunod na snapshot
  }
}

// ----- Auth state -----
onAuthStateChanged(auth, async (user) => {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  messages.innerHTML = "";
  knownMessageIds = new Set();
  seenInFlight.clear();

  if (!user) {
    if (cancelNameDialog) cancelNameDialog();
    $("login-form").reset();
    hideLoginError();
    setLoginLoading(false);
    clearReply();
    input.value = "";
    autoGrow();
    sendBtn.disabled = true;
    show("login");
    return;
  }

  // Ipakita muna ang chat para may backdrop ang name dialog.
  show("chat");
  sendBtn.disabled = true;
  showEmpty();

  // ----- 2. DITO SA PAGTATANONG NG PANGALAN -----
  if (!user.displayName) {
    const name = await askName();
    if (auth.currentUser !== user) return; // nag-sign out habang may dialog
    try {
      await updateProfile(user, { displayName: name });
    } catch (_) {
      // okay lang kung mabigo; "Ako" ang fallback sa messages
    }
    if (auth.currentUser !== user) return;
  }

  const q = query(
    collection(db, "messages"),
    orderBy("createdAt", "desc"),
    limit(200),
  );
  let firstSnapshot = true;
  unsubscribe = onSnapshot(
    q,
    (snap) => {
      // Iwas tumalon pababa kapag may nag-react sa lumang message
      const wasNearBottom =
        messages.scrollHeight - messages.scrollTop - messages.clientHeight <
        120;
      const prevScroll = messages.scrollTop;

      messages.innerHTML = "";
      if (snap.empty) {
        showEmpty();
        firstSnapshot = false;
        return;
      }
      const docs = [...snap.docs].reverse(); // desc ang query; balik sa oldest → newest

      // Hanapin ang huling message ko
      let lastMineIdx = -1;
      docs.forEach((d, i) => {
        if (d.data().uid === user.uid) lastMineIdx = i;
      });

      let lastDay = "";
      docs.forEach((d, i) => {
        const m = d.data();

        // Date separator (Asia/Manila)
        const date = toDate(m.createdAt);
        if (date) {
          const dayKey = manilaDateKey(date);
          if (dayKey !== lastDay) {
            addDaySeparator(formatDayLabel(date));
            lastDay = dayKey;
          }
        }

        let status = "";
        if (i === lastMineIdx) {
          const seenByOther = Object.keys(m.seenBy || {}).some(
            (u) => u !== user.uid,
          );
          status = d.metadata.hasPendingWrites
            ? "Sending…"
            : seenByOther
              ? "Seen"
              : "Delivered";
        }

        addMessage(
          m.text,
          m.uid === user.uid,
          m.sender,
          m.createdAt,
          m.uid,
          m.replyTo,
          d.id,
          m.reactions,
          status,
          !firstSnapshot && !knownMessageIds.has(d.id),
        );
        knownMessageIds.add(d.id);
      });

      markSeen(docs, user); // markahan ang mga nabasa ko na

      if (firstSnapshot) {
        scrollToBottom(true);
      } else {
        // Ibalik muna ang dating posisyon bago mag-smooth scroll,
        // kung hindi ay mula 0 ang animation matapos ma-render muli.
        messages.scrollTop = prevScroll;
        if (wasNearBottom) scrollToBottom(false);
      }
      firstSnapshot = false;
    },
    (err) => {
      showErrorState(err.code);
      showToast("Can't load messages: " + err.code);
    },
  );
});

// ----- Send -----
$("chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  const user = auth.currentUser;
  if (!text || !user || isSending) return;

  setSending(true);
  input.value = "";
  autoGrow();
  const payload = {
    text,
    uid: user.uid,
    sender: displayName(user.displayName) || "Ako",
    createdAt: serverTimestamp(),
  };
  if (replyTo) payload.replyTo = replyTo;

  try {
    await addDoc(collection(db, "messages"), payload);
    clearReply();
  } catch (err) {
    input.value = text; // ibalik ang message para hindi mawala
    autoGrow();
    showToast("Can't send right now. " + (err.code || "Please try again."));
  } finally {
    setSending(false);
    input.focus();
  }
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("chat-form").requestSubmit();
  }
});

// ----- Hold (o right-click) sa message para mag-reply -----
let pressTimer = null;
let pressStart = null;

function cancelPress() {
  clearTimeout(pressTimer);
  pressTimer = null;
  pressStart = null;
}

messages.addEventListener("pointerdown", (e) => {
  const row = e.target.closest("[data-text]");
  if (!row || e.button !== 0) return;
  pressStart = { x: e.clientX, y: e.clientY };
  pressTimer = setTimeout(() => {
    showReplyPopup(row);
    if (navigator.vibrate) navigator.vibrate(8);
    cancelPress();
  }, 500);
});

messages.addEventListener("pointermove", (e) => {
  if (!pressStart) return;
  if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) {
    cancelPress(); // inilipat ang daliri, hindi talaga hold
  }
});

messages.addEventListener("pointerup", cancelPress);
messages.addEventListener("pointercancel", cancelPress);
messages.addEventListener("pointerleave", cancelPress);

messages.addEventListener("contextmenu", (e) => {
  const row = e.target.closest("[data-text]");
  if (!row) return;
  e.preventDefault();
  showReplyPopup(row);
  cancelPress();
});

document.addEventListener("pointerdown", (e) => {
  if (!replyPopup.hidden && !replyPopup.contains(e.target)) hideReplyPopup();
});
messages.addEventListener("scroll", hideReplyPopup);

// ----- Double tap sa message = heart react (tap ulit para tanggalin) -----
let lastTap = { id: null, time: 0 };

async function toggleHeart(id) {
  const user = auth.currentUser;
  if (!id || !user) return;
  const row = messages.querySelector('[data-id="' + id + '"]');
  const already = row && row.dataset.reacted === "1";
  try {
    await updateDoc(doc(db, "messages", id), {
      ["reactions." + user.uid]: already ? deleteField() : "❤️",
    });
  } catch (err) {
    showToast("Can't react right now. " + (err.code || "Please try again."));
  }
}

messages.addEventListener("pointerup", (e) => {
  const row = e.target.closest("[data-id]");
  if (!row || e.button !== 0) return;
  if (!replyPopup.hidden) return; // galing sa hold-to-reply, hindi tap
  const now = Date.now();
  if (lastTap.id === row.dataset.id && now - lastTap.time < 350) {
    lastTap = { id: null, time: 0 };
    toggleHeart(row.dataset.id);
  } else {
    lastTap = { id: row.dataset.id, time: now };
  }
});
