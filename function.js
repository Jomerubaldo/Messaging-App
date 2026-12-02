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
let unsubscribe = null;
let replyTo = null;
let pendingReply = null;
let pendingAnchor = null;

// ----- 1. PRIVACY GUARD + TRACE CLEANUP (best-effort) -----
const SAFE_URL = "https://classroom.google.com/";
let guardPaused = false; // para hindi ma-trigger ng prompt()/alert()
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
  clearReply();
  messages.innerHTML = "";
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
  if (guardPaused || panicked) return;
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

// ----- Reply (Messenger-style hold/right-click) -----
function clearReply() {
  replyTo = null;
  replyBar.hidden = true;
  replyName.textContent = "";
  replyText.textContent = "";
  hideReplyPopup();
}

function startReply(text, sender, uid) {
  replyTo = { text, sender: sender || "Ako", uid: uid || "" };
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
  if (pendingAnchor) pendingAnchor.classList.remove("ring-2", "ring-blue-300");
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
  anchor.classList.add("ring-2", "ring-blue-300");

  const rect = anchor.getBoundingClientRect();
  replyPopup.hidden = false;
  const left = Math.min(
    Math.max(8, rect.left + rect.width / 2 - replyPopup.offsetWidth / 2),
    window.innerWidth - replyPopup.offsetWidth - 8,
  );
  const top = Math.max(8, rect.top - replyPopup.offsetHeight - 8);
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

function formatTime(value) {
  if (!value) return "";
  const date =
    typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return timeFormatter.format(date); // hal.: "1:00 PM"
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
) {
  const reactionUids = Object.keys(reactions || {});
  const myUidNow = auth.currentUser ? auth.currentUser.uid : "";
  const row = document.createElement("div");
  row.dataset.id = id || "";
  row.dataset.reacted = reactionUids.includes(myUidNow) ? "1" : "0";
  row.style.touchAction = "manipulation"; // iwas zoom kapag double tap
  row.className =
    "flex select-none " + (mine ? "justify-end" : "justify-start");
  row.style.setProperty("-webkit-touch-callout", "none");
  row.title = "Hold to reply";
  row.dataset.text = text;
  row.dataset.sender = sender || "";
  row.dataset.uid = uid || "";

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

  // Column wrapper: label -> quote bubble -> main bubble
  const col = document.createElement("div");
  col.className =
    "flex max-w-[80%] flex-col " +
    (reactionUids.length ? "mb-3 " : "") +
    (mine ? "items-end" : "items-start");

  if (reply) {
    const myUid = auth.currentUser ? auth.currentUser.uid : "";
    const repliedToMine = reply.uid && reply.uid === myUid;
    const them = reply.sender || "Ako";

    let labelText;
    if (mine) {
      labelText = repliedToMine
        ? "You replied to yourself"
        : "You replied to " + them;
    } else {
      labelText = repliedToMine
        ? (sender || "They") + " replied to you"
        : (sender || "They") +
          " replied to " +
          (reply.uid === uid ? "themselves" : them);
    }

    // Label with reply icon
    const label = document.createElement("div");
    label.className =
      "mb-1 flex items-center gap-1 text-xs text-slate-500 " +
      (mine ? "justify-end" : "justify-start");
    label.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="h-3.5 w-3.5">' +
      '<path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11Z"/></svg>';
    const labelSpan = document.createElement("span");
    labelSpan.textContent = labelText;
    label.appendChild(labelSpan);
    col.appendChild(label);

    // Gray quoted bubble (nasa likod ng main bubble)
    const quote = document.createElement("div");
    quote.className =
      "max-w-full whitespace-pre-wrap break-words rounded-2xl bg-slate-200 " +
      "px-3.5 pt-2.5 pb-5 text-sm text-slate-600";
    const quoteText = document.createElement("div");
    quoteText.className = "line-clamp-3";
    quoteText.textContent = reply.text;
    quote.appendChild(quoteText);
    col.appendChild(quote);
  }

  // Main bubble
  const bubble = document.createElement("div");
  bubble.className =
    "relative z-10 w-fit max-w-full whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-base " +
    (reply ? "-mt-3.5 " : "") +
    (mine
      ? "bg-[#0084ff] text-white"
      : "bg-white text-slate-900 border border-slate-200");
  bubble.dataset.bubble = "1";

  if (!mine && sender) {
    const name = document.createElement("div");
    name.className = "mb-0.5 text-xs text-slate-500";
    name.textContent = sender;
    bubble.appendChild(name);
  }

  bubble.appendChild(document.createTextNode(text));

  const time = document.createElement("div");
  time.className =
    "mt-0.5 text-[10px] " +
    (mine ? "text-right text-blue-100" : "text-slate-400");
  time.textContent = formatTime(createdAt);
  bubble.appendChild(time);

  // Heart reaction badge (nasa gilid-ibaba ng bubble, parang Messenger)
  if (reactionUids.length) {
    const badge = document.createElement("div");
    badge.className =
      "absolute -bottom-3 flex items-center gap-0.5 rounded-full border border-slate-200 " +
      "bg-white px-1.5 py-0.5 text-xs shadow-sm " +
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
      "mt-1 text-[11px] text-slate-400 " + (reactionUids.length ? "pt-3" : "");
    st.textContent = status;
    col.appendChild(st);
  }
  row.appendChild(col);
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
      ? `Wrong password. Try again or click "Forgot password?" for more options.`
      : "You are not login: " + err.code;
  } finally {
    btn.disabled = false;
  }
});

$("logout").addEventListener("click", () => signOut(auth));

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
  seenInFlight.clear();

  if (!user) {
    $("login-form").reset();
    $("login-error").textContent = "";
    clearReply();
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
        return;
      }
      const docs = snap.docs;

      // Hanapin ang huling message ko
      let lastMineIdx = -1;
      docs.forEach((d, i) => {
        if (d.data().uid === user.uid) lastMineIdx = i;
      });

      docs.forEach((d, i) => {
        const m = d.data();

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
        );
      });

      markSeen(docs, user); // markahan ang mga nabasa ko na

      if (firstSnapshot || wasNearBottom) {
        messages.scrollTop = messages.scrollHeight;
      } else {
        messages.scrollTop = prevScroll;
      }
      firstSnapshot = false;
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
  const payload = {
    text,
    uid: user.uid,
    sender: user.displayName || "Ako",
    createdAt: serverTimestamp(),
  };
  if (replyTo) payload.replyTo = replyTo;

  try {
    await addDoc(collection(db, "messages"), payload);
    clearReply();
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
    guardPaused = true;
    alert("Cant react: " + err.code);
    setTimeout(() => (guardPaused = false), 300);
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
