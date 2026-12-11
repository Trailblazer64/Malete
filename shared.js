/* ===================================================================
   Malete: shared code used by every page
   (connection, helpers, top bar, log in, posts, new post window)
   =================================================================== */

const $ = (id) => document.getElementById(id);
const PAGE = document.body.dataset.page || "";
let BASE_TITLE = document.title;

function fatal(msg) {
  document.body.innerHTML =
    '<p style="padding:24px;font-family:sans-serif;max-width:520px;line-height:1.5"></p>';
  document.body.firstChild.textContent = msg;
  throw new Error(msg);
}

if (!window.supabase) fatal("Please connect to the internet and refresh.");
if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_KEY === "undefined") {
  fatal("config.js is missing. Add it in the same folder as index.html.");
}
if (String(SUPABASE_KEY).startsWith("PASTE_")) {
  fatal("Open config.js and paste your Supabase publishable key on line 3.");
}

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const POST_FIELDS =
  "id, body, media_type, media_url, created_at, user_id, profiles!posts_user_id_fkey(username, display_name, avatar_url)";
const COMMENT_FIELDS =
  "id, body, created_at, user_id, post_id, profiles!comments_user_id_fkey(username, display_name, avatar_url)";
const MSG_FIELDS = "id, sender_id, recipient_id, body, created_at, read_at";
const MAX_IMAGE_MB = 5;
const MAX_VIDEO_MB = 20;

const svg = (inner) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  heart: svg('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'),
  comment: svg('<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>'),
};

let me = null;
let likes = {};
let commentCounts = {};
let following = new Set();
let unreadNotifs = 0;
let unreadMsgs = 0;
let badgesReady = false;
let pickedFile = null;
let previewUrl = null;

let markReady;
const ready = new Promise((resolve) => (markReady = resolve));

/* ---------- Small helpers ---------- */

function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function stamp(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? time
    : d.toLocaleDateString("en-NG", { day: "numeric", month: "short" }) + ", " + time;
}

function hueOf(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

const safeUrl = (u) => typeof u === "string" && /^https?:\/\//i.test(u);

const profOf = (row) => {
  const p = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  return p || { username: "unknown", display_name: "", avatar_url: "" };
};

function profileUrl(username) {
  return "profile.html?u=" + encodeURIComponent(username);
}

function avatar(username, size = "", link = true, url = "") {
  const a = document.createElement(link ? "a" : "span");
  a.className = "avatar " + size;
  if (link) a.href = profileUrl(username);
  const h = hueOf(username);
  a.style.background = `linear-gradient(135deg, hsl(${h} 60% 45%), hsl(${(h + 40) % 360} 60% 36%))`;
  const initial = (username[0] || "?").toUpperCase();
  if (url && safeUrl(url)) {
    const img = document.createElement("img");
    img.src = url;
    img.alt = "@" + username;
    img.loading = "lazy";
    img.onerror = () => {
      img.remove();
      a.textContent = initial;
    };
    a.append(img);
  } else {
    a.textContent = initial;
  }
  return a;
}

function nameParts(prof) {
  const name = document.createElement("a");
  name.className = "post-name";
  name.href = profileUrl(prof.username);
  name.textContent = prof.display_name || "@" + prof.username;
  let handle = null;
  if (prof.display_name) {
    handle = document.createElement("span");
    handle.className = "post-handle";
    handle.textContent = "@" + prof.username;
  }
  return { name, handle };
}

function mediaPath(url) {
  const marker = "/object/public/media/";
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}

function goBack() {
  if (document.referrer && history.length > 1) history.back();
  else location.href = "index.html";
}

function toast(msg, kind = "") {
  const t = document.createElement("div");
  t.className = "toast " + kind;
  t.textContent = msg;
  $("toasts").append(t);
  setTimeout(() => t.remove(), 3600);
}

function showModal(id) {
  $(id).hidden = false;
  document.body.classList.add("noscroll");
}
function hideModal(id) {
  $(id).hidden = true;
  if (!document.querySelector(".modal:not([hidden])")) document.body.classList.remove("noscroll");
}

let confirmResolve = null;
function confirmBox(title, text, okLabel = "Delete") {
  $("confirmTitle").textContent = title;
  $("confirmText").textContent = text;
  $("confirmOk").textContent = okLabel;
  showModal("confirmModal");
  return new Promise((res) => (confirmResolve = res));
}
function closeConfirm(result) {
  hideModal("confirmModal");
  if (confirmResolve) confirmResolve(result);
  confirmResolve = null;
}

function dismissModal(id) {
  if (id === "confirmModal") closeConfirm(false);
  else hideModal(id);
}

function showSkeleton(box, count = 3) {
  box.innerHTML = "";
  for (let i = 0; i < count; i++) {
    const s = document.createElement("div");
    s.className = "post";
    s.innerHTML =
      '<div class="skel circle"></div><div class="post-main"><div class="skel line w40"></div><div class="skel line"></div><div class="skel line w70"></div></div>';
    box.append(s);
  }
}

function renderState(box, title, text, label, action) {
  box.innerHTML = "";
  const s = document.createElement("div");
  s.className = "state";
  const h = document.createElement("h3");
  h.textContent = title;
  const p = document.createElement("p");
  p.textContent = text;
  s.append(h, p);
  if (label) {
    const b = document.createElement("button");
    b.className = "btn btn-solid";
    b.textContent = label;
    b.onclick = action;
    s.append(b);
  }
  box.append(s);
}

function needLogin(box, text) {
  renderState(box, "Log in to continue", text, "Log in", () => openAuth("login"));
}

/* ---------- Top bar and shared windows ---------- */

function buildLayout() {
  const top = $("topbar");
  if (top) {
    top.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="index.html">
          <span class="logo">M</span>
          <span class="brand-name">Malete</span>
        </a>
        <div class="top-right">
          <a class="icon-top" href="search.html" aria-label="Search people">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
          </a>
          <button id="loginBtn" class="btn btn-ghost" hidden>Log in</button>
          <button id="signupBtn" class="btn btn-solid" hidden>Join</button>
          <a id="msgBtn" class="icon-top" href="messages.html" aria-label="Messages" hidden>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            <span id="msgBadge" class="badge" hidden>0</span>
          </a>
          <a id="notifBtn" class="icon-top" href="notifications.html" aria-label="Notifications" hidden>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
            <span id="notifBadge" class="badge" hidden>0</span>
          </a>
          <a id="meBtn" class="avatar-btn" href="profile.html" aria-label="My profile" hidden></a>
        </div>
      </div>
    </header>`;
  }

  $("shell").innerHTML = `
    <button id="fab" class="fab" aria-label="New post" hidden>
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
    </button>

    <div id="authModal" class="modal" hidden>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="authTitle">
        <button class="close" data-close="authModal" aria-label="Close">✕</button>
        <h2 id="authTitle">Welcome back</h2>
        <p id="authSub" class="sub">Log in to post, like and follow.</p>
        <form id="authForm">
          <div class="stack">
            <input id="username" placeholder="Username (letters, numbers, _)" maxlength="20" autocapitalize="none" autocomplete="username" hidden />
            <input id="email" type="email" placeholder="Email" required autocomplete="email" />
            <input id="password" type="password" placeholder="Password (at least 6 characters)" required minlength="6" autocomplete="current-password" />
          </div>
          <p id="authMsg" class="auth-msg" hidden></p>
          <button id="authBtn" class="btn btn-solid btn-block" type="submit">Log in</button>
        </form>
        <p class="switch">
          <span id="switchText">New to Malete?</span>
          <button type="button" id="switchBtn" class="link">Create account</button>
        </p>
      </div>
    </div>

    <div id="composerModal" class="modal" hidden>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="New post">
        <button class="close" data-close="composerModal" aria-label="Close">✕</button>
        <h2>New post</h2>
        <form id="postForm">
          <div class="composer">
            <div id="composerAvatar"></div>
            <textarea id="postBody" maxlength="280" rows="4" placeholder="What's happening in Malete?"></textarea>
          </div>
          <div id="preview" class="preview" hidden></div>
          <div class="composer-foot">
            <label class="icon-btn" title="Add a photo or video">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
              <input id="file" type="file" accept="image/*,video/*" hidden />
            </label>
            <span id="count" class="count">280</span>
            <button id="postBtn" class="btn btn-solid" type="submit" disabled>Post</button>
          </div>
        </form>
      </div>
    </div>

    <div id="confirmModal" class="modal" hidden>
      <div class="sheet small" role="dialog" aria-modal="true">
        <h2 id="confirmTitle">Delete post?</h2>
        <p id="confirmText" class="sub">This cannot be undone.</p>
        <div class="confirm-actions">
          <button id="confirmCancel" class="btn btn-outline">Cancel</button>
          <button id="confirmOk" class="btn btn-danger">Delete</button>
        </div>
      </div>
    </div>

    <div id="toasts" class="toasts" aria-live="polite"></div>`;
}

/* ---------- Log in and sign up ---------- */

let authMode = "login";

function setAuthMsg(text, ok = false) {
  const el = $("authMsg");
  el.textContent = text;
  el.className = "auth-msg" + (ok ? " ok" : "");
  el.hidden = !text;
}

function setAuthMode(mode) {
  authMode = mode;
  const login = mode === "login";
  $("username").hidden = login;
  $("authTitle").textContent = login ? "Welcome back" : "Join Malete";
  $("authSub").textContent = login
    ? "Log in to post, like and follow."
    : "Create an account in a few seconds.";
  $("authBtn").textContent = login ? "Log in" : "Create account";
  $("switchText").textContent = login ? "New to Malete?" : "Already have an account?";
  $("switchBtn").textContent = login ? "Create account" : "Log in";
  $("password").autocomplete = login ? "current-password" : "new-password";
  setAuthMsg("");
}

function openAuth(mode = "login") {
  setAuthMode(mode);
  showModal("authModal");
  setTimeout(() => $(mode === "signup" ? "username" : "email").focus(), 60);
}

async function submitAuth(e) {
  e.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  const btn = $("authBtn");
  btn.disabled = true;
  setAuthMsg("Please wait...", true);

  try {
    if (authMode === "login") {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) return setAuthMsg(error.message);
    } else {
      const username = $("username").value.trim();
      if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
        return setAuthMsg("Username must be 3 to 20 letters, numbers or underscores.");
      }
      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: { data: { username } },
      });
      if (error) {
        return setAuthMsg(
          error.message.includes("Database error")
            ? "That username is already taken. Try another one."
            : error.message
        );
      }
      if (!data.session) {
        return setAuthMsg("Account created. Check your email to confirm it, then log in.", true);
      }
    }
    setAuthMsg("");
    e.target.reset();
    hideModal("authModal");
  } catch (err) {
    setAuthMsg(err.message || "Something went wrong. Check your internet and try again.");
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Top bar state and badges ---------- */

function renderChrome() {
  $("loginBtn").hidden = !!me;
  $("signupBtn").hidden = !!me;
  $("meBtn").hidden = !me;
  $("msgBtn").hidden = !me;
  $("notifBtn").hidden = !me;
  $("fab").hidden = !me || PAGE === "chat";
  if (me) {
    $("meBtn").href = profileUrl(me.username);
    $("meBtn").innerHTML = "";
    $("meBtn").append(avatar(me.username, "sm", false, me.avatar_url));
  }
}

function setBadge(id, n) {
  const el = $(id);
  el.textContent = n > 99 ? "99+" : String(n);
  el.hidden = n === 0;
}

function paintBadges() {
  setBadge("notifBadge", unreadNotifs);
  setBadge("msgBadge", unreadMsgs);
  const total = unreadNotifs + unreadMsgs;
  document.title = (total ? `(${total}) ` : "") + BASE_TITLE;
}

async function refreshBadges() {
  if (!me) {
    unreadNotifs = 0;
    unreadMsgs = 0;
    paintBadges();
    return;
  }
  try {
    const [n, m] = await Promise.all([
      db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me.id).eq("is_read", false),
      db.from("messages").select("id", { count: "exact", head: true }).eq("recipient_id", me.id).is("read_at", null),
    ]);
    const newN = n.count || 0;
    const newM = m.count || 0;
    if (badgesReady) {
      if (newM > unreadMsgs && PAGE !== "chat" && PAGE !== "messages") toast("New message");
      else if (newN > unreadNotifs && PAGE !== "notifications") toast("New notification");
    }
    unreadNotifs = newN;
    unreadMsgs = newM;
    badgesReady = true;
    paintBadges();
  } catch (err) {
    console.error(err);
  }
}

/* ---------- Likes, follows and deleting ---------- */

async function fetchLikes(list) {
  list.forEach((p) => (likes[p.id] = []));
  if (!list.length) return;
  const { data } = await db
    .from("likes")
    .select("post_id, user_id")
    .in("post_id", list.map((p) => p.id));
  (data || []).forEach((x) => likes[x.post_id] && likes[x.post_id].push(x.user_id));
}

async function fetchCounts(list) {
  list.forEach((p) => (commentCounts[p.id] = 0));
  if (!list.length) return;
  const { data } = await db
    .from("comments")
    .select("post_id")
    .in("post_id", list.map((p) => p.id));
  (data || []).forEach((x) => (commentCounts[x.post_id] = (commentCounts[x.post_id] || 0) + 1));
}

async function toggleLike(p, onChange) {
  if (!me) return openAuth("login");
  const before = likes[p.id] || [];
  const had = before.includes(me.id);
  likes[p.id] = had ? before.filter((u) => u !== me.id) : [...before, me.id];
  if (onChange) onChange();
  const { error } = had
    ? await db.from("likes").delete().eq("post_id", p.id).eq("user_id", me.id)
    : await db.from("likes").insert({ post_id: p.id, user_id: me.id });
  if (error) {
    likes[p.id] = before;
    if (onChange) onChange();
    toast(error.message, "err");
  }
}

async function toggleFollow(userId, onChange) {
  if (!me) return openAuth("login");
  const on = following.has(userId);
  const { error } = on
    ? await db.from("follows").delete().eq("follower", me.id).eq("following", userId)
    : await db.from("follows").insert({ follower: me.id, following: userId });
  if (error) return toast(error.message, "err");
  if (on) following.delete(userId);
  else following.add(userId);
  if (onChange) onChange();
}

async function deletePost(p, onDone) {
  const ok = await confirmBox("Delete this post?", "This cannot be undone.");
  if (!ok) return;
  const { error } = await db.from("posts").delete().eq("id", p.id);
  if (error) return toast("Could not delete: " + error.message, "err");
  const path = p.media_url ? mediaPath(p.media_url) : null;
  if (path) db.storage.from("media").remove([path]);
  toast("Post deleted");
  if (onDone) onDone(p);
}

/* ---------- One post on screen (used by home, profile and post pages) ---------- */

function postEl(p, opts = {}) {
  const prof = profOf(p);
  const username = prof.username;
  const mine = me && me.id === p.user_id;

  const el = document.createElement("article");
  el.className = "post";
  el.append(avatar(username, "", true, prof.avatar_url));

  const main = document.createElement("div");
  main.className = "post-main";

  const head = document.createElement("div");
  head.className = "post-head";
  const { name, handle } = nameParts(prof);
  head.append(name);
  if (handle) head.append(handle);
  const time = document.createElement("span");
  time.className = "post-time";
  time.textContent = "· " + timeAgo(p.created_at);
  head.append(time);

  if (me && !mine && opts.showFollow) {
    const on = following.has(p.user_id);
    const fb = document.createElement("button");
    fb.className = "pill" + (on ? " on" : "");
    fb.textContent = on ? "Following" : "Follow";
    fb.onclick = () => toggleFollow(p.user_id, opts.onChange);
    head.append(fb);
  }
  main.append(head);

  if (p.body) {
    const body = document.createElement("p");
    body.className = "post-body" + (opts.detail ? "" : " link-body");
    body.textContent = p.body;
    if (!opts.detail) body.onclick = () => (location.href = "post.html?id=" + p.id);
    main.append(body);
  }

  if (p.media_url && safeUrl(p.media_url)) {
    const box = document.createElement("div");
    box.className = "post-media";
    if (p.media_type === "video") {
      const v = document.createElement("video");
      v.src = p.media_url;
      v.controls = true;
      v.preload = "metadata";
      v.playsInline = true;
      box.append(v);
    } else {
      const img = document.createElement("img");
      img.src = p.media_url;
      img.loading = "lazy";
      img.alt = "Photo posted by @" + username;
      box.append(img);
    }
    main.append(box);
  }

  const actions = document.createElement("div");
  actions.className = "post-actions";

  const list = likes[p.id] || [];
  const liked = me && list.includes(me.id);
  const lb = document.createElement("button");
  lb.className = "act" + (liked ? " liked" : "");
  lb.setAttribute("aria-label", liked ? "Unlike" : "Like");
  lb.innerHTML = ICON.heart;
  const n = document.createElement("span");
  n.textContent = list.length ? String(list.length) : "";
  lb.append(n);
  lb.onclick = () => toggleLike(p, opts.onChange);
  actions.append(lb);

  const cb = document.createElement("button");
  cb.className = "act comment-btn";
  cb.setAttribute("aria-label", "Comments");
  cb.innerHTML = ICON.comment;
  const cn = document.createElement("span");
  const count = commentCounts[p.id] || 0;
  cn.textContent = count ? String(count) : "";
  cb.append(cn);
  cb.onclick = () => {
    if (opts.detail && $("commentInput")) $("commentInput").focus();
    else location.href = "post.html?id=" + p.id;
  };
  actions.append(cb);

  if (mine) {
    const del = document.createElement("button");
    del.className = "act del";
    del.setAttribute("aria-label", "Delete post");
    del.innerHTML = ICON.trash;
    del.onclick = () => deletePost(p, opts.onDelete);
    actions.append(del);
  }
  main.append(actions);

  el.append(main);
  return el;
}

/* ---------- New post window ---------- */

function openComposer() {
  if (!me) return openAuth("login");
  $("composerAvatar").innerHTML = "";
  $("composerAvatar").append(avatar(me.username, "", false, me.avatar_url));
  showModal("composerModal");
  setTimeout(() => $("postBody").focus(), 60);
}

function updateComposer() {
  const left = 280 - $("postBody").value.length;
  $("count").textContent = String(left);
  $("count").classList.toggle("warn", left <= 20);
  $("postBtn").disabled = !($("postBody").value.trim() || pickedFile);
}

function clearFile() {
  pickedFile = null;
  $("file").value = "";
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  $("preview").innerHTML = "";
  $("preview").hidden = true;
  updateComposer();
}

function onFilePicked() {
  const f = $("file").files[0];
  if (!f) return clearFile();
  const isImg = f.type.startsWith("image/");
  const isVid = f.type.startsWith("video/");
  if (!isImg && !isVid) {
    toast("Please choose a photo or a video.", "err");
    return clearFile();
  }
  const maxMb = isVid ? MAX_VIDEO_MB : MAX_IMAGE_MB;
  if (f.size > maxMb * 1024 * 1024) {
    toast((isVid ? "Videos" : "Photos") + " can be up to " + maxMb + " MB.", "err");
    return clearFile();
  }
  pickedFile = f;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(f);
  const media = document.createElement(isVid ? "video" : "img");
  media.src = previewUrl;
  if (isVid) {
    media.controls = true;
    media.muted = true;
    media.playsInline = true;
  }
  const x = document.createElement("button");
  x.type = "button";
  x.textContent = "✕";
  x.setAttribute("aria-label", "Remove");
  x.onclick = clearFile;
  $("preview").innerHTML = "";
  $("preview").append(media, x);
  $("preview").hidden = false;
  updateComposer();
}

async function submitPost(e) {
  e.preventDefault();
  if (!me) return;
  const body = $("postBody").value.trim();
  if (!body && !pickedFile) return;

  const btn = $("postBtn");
  btn.disabled = true;
  btn.textContent = "Posting...";

  try {
    const row = { user_id: me.id, body };

    if (pickedFile) {
      const ext =
        (pickedFile.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
      const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const up = await db.storage.from("media").upload(path, pickedFile, {
        contentType: pickedFile.type,
        upsert: false,
      });
      if (up.error) throw up.error;
      row.media_url = db.storage.from("media").getPublicUrl(path).data.publicUrl;
      row.media_type = pickedFile.type.startsWith("video/") ? "video" : "image";
    }

    const { data, error } = await db.from("posts").insert(row).select(POST_FIELDS).single();
    if (error) throw error;

    $("postBody").value = "";
    clearFile();
    hideModal("composerModal");
    toast("Posted!");
    likes[data.id] = [];
    commentCounts[data.id] = 0;

    if (typeof onPosted === "function") onPosted(data);
    else location.href = "index.html";
  } catch (err) {
    toast("Could not post: " + (err.message || err), "err");
  } finally {
    btn.textContent = "Post";
    updateComposer();
  }
}

/* ---------- Start up ---------- */

function wireLayout() {
  document.querySelectorAll("[data-close]").forEach((b) =>
    b.addEventListener("click", () => dismissModal(b.dataset.close))
  );
  document.querySelectorAll(".modal").forEach((m) =>
    m.addEventListener("mousedown", (e) => {
      if (e.target === m) dismissModal(m.id);
    })
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal:not([hidden])").forEach((m) => dismissModal(m.id));
    }
  });
  document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", goBack));

  $("confirmOk").addEventListener("click", () => closeConfirm(true));
  $("confirmCancel").addEventListener("click", () => closeConfirm(false));

  $("loginBtn").addEventListener("click", () => openAuth("login"));
  $("signupBtn").addEventListener("click", () => openAuth("signup"));
  $("switchBtn").addEventListener("click", () =>
    setAuthMode(authMode === "login" ? "signup" : "login")
  );
  $("authForm").addEventListener("submit", submitAuth);

  $("fab").addEventListener("click", openComposer);
  $("postBody").addEventListener("input", updateComposer);
  $("file").addEventListener("change", onFilePicked);
  $("postForm").addEventListener("submit", submitPost);
}

async function initSession() {
  let uid = null;
  try {
    const { data } = await db.auth.getSession();
    const session = data && data.session;
    if (session && session.user) {
      uid = session.user.id;
      const p = await db
        .from("profiles")
        .select("id, username, created_at, avatar_url, display_name, bio")
        .eq("id", uid)
        .maybeSingle();
      me =
        p.data || {
          id: uid,
          username:
            ((session.user.email || "member").split("@")[0].replace(/[^A-Za-z0-9_]/g, "").slice(0, 20)) || "member",
        };
      const f = await db.from("follows").select("following").eq("follower", me.id);
      following = new Set((f.data || []).map((x) => x.following));
    }
  } catch (err) {
    console.error(err);
  }

  // If the person logs in or out, reload so the page matches.
  db.auth.onAuthStateChange((event, session) => {
    const nid = session && session.user ? session.user.id : null;
    if (nid !== uid) setTimeout(() => location.reload(), 0);
  });

  renderChrome();
  markReady();
  refreshBadges();
  setInterval(() => {
    if (me && !document.hidden) refreshBadges();
  }, 20000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && me) refreshBadges();
  });
}

buildLayout();
wireLayout();
setAuthMode("login");
initSession();
