const SUPABASE_URL = "https://vcshtxozwsqyumnvdmlu.supabase.co";
const SUPABASE_KEY = "sb_publishable_HoSsEcWLXw9VhxjmnF4NoA__1hoS65O";

const $ = (id) => document.getElementById(id);

if (!window.supabase) {
  document.body.innerHTML =
    '<p style="padding:24px;font-family:sans-serif">Please connect to the internet and refresh.</p>';
  throw new Error("Supabase library not loaded");
}

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const POST_FIELDS =
  "id, body, media_type, media_url, created_at, user_id, profiles!posts_user_id_fkey(username, display_name, avatar_url)";
const COMMENT_FIELDS =
  "id, body, created_at, user_id, post_id, profiles!comments_user_id_fkey(username, display_name, avatar_url)";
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
let posts = [];
let profilePosts = [];
let likes = {};
let commentCounts = {};
let following = new Set();
let tab = "all";
let authMode = "login";
let pickedFile = null;
let previewUrl = null;
let currentView = "home";
let currentProfile = null;
let currentPost = null;
let currentPostId = null;
let comments = [];
let navCount = 0;

/* ---------- Helpers ---------- */

function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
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

function avatar(username, size = "", link = true, url = "") {
  const a = document.createElement(link ? "a" : "span");
  a.className = "avatar " + size;
  if (link) a.href = "#@" + encodeURIComponent(username);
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
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => hideModal(b.dataset.close))
);
document.querySelectorAll(".modal").forEach((m) =>
  m.addEventListener("mousedown", (e) => {
    if (e.target === m) hideModal(m.id);
  })
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal:not([hidden])").forEach((m) => hideModal(m.id));
  }
});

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
$("confirmOk").addEventListener("click", () => closeConfirm(true));
$("confirmCancel").addEventListener("click", () => closeConfirm(false));

function showSkeleton(box) {
  box.innerHTML = "";
  for (let i = 0; i < 3; i++) {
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

/* ---------- Sign up and log in ---------- */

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

$("loginBtn").addEventListener("click", () => openAuth("login"));
$("signupBtn").addEventListener("click", () => openAuth("signup"));
$("heroLogin").addEventListener("click", () => openAuth("login"));
$("heroJoin").addEventListener("click", () => openAuth("signup"));
$("commentLoginBtn").addEventListener("click", () => openAuth("login"));
$("switchBtn").addEventListener("click", () =>
  setAuthMode(authMode === "login" ? "signup" : "login")
);

$("authForm").addEventListener("submit", async (e) => {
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
});

async function applySession(session) {
  if (session) {
    const { data } = await db
      .from("profiles")
      .select("id, username, created_at, avatar_url, display_name, bio")
      .eq("id", session.user.id)
      .maybeSingle();
    me =
      data || {
        id: session.user.id,
        username:
          ((session.user.email || "member").split("@")[0].replace(/[^A-Za-z0-9_]/g, "").slice(0, 20)) || "member",
      };
    const f = await db.from("follows").select("following").eq("follower", me.id);
    following = new Set((f.data || []).map((x) => x.following));
  } else {
    me = null;
    following = new Set();
    tab = "all";
  }
  renderChrome();
  route();
}

db.auth.onAuthStateChange((event, session) => {
  if (["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT"].includes(event)) {
    setTimeout(() => applySession(session), 0);
  }
});

function renderChrome() {
  $("loginBtn").hidden = !!me;
  $("signupBtn").hidden = !!me;
  $("meBtn").hidden = !me;
  $("fab").hidden = !me;
  document.querySelector('[data-tab="following"]').hidden = !me;
  if (me) {
    $("meBtn").innerHTML = "";
    $("meBtn").append(avatar(me.username, "sm", false, me.avatar_url));
  }
  setTabs();
}

$("meBtn").addEventListener("click", () => {
  if (me) location.hash = "#@" + encodeURIComponent(me.username);
});

/* ---------- Routing ---------- */

function setView(v) {
  currentView = v;
  $("homeView").hidden = v !== "home";
  $("profileView").hidden = v !== "profile";
  $("postView").hidden = v !== "post";
  $("hero").hidden = v !== "home" || !!me;
}

function route() {
  const h = decodeURIComponent(location.hash || "");
  if (h.startsWith("#post/") && /^\d+$/.test(h.slice(6))) showPost(h.slice(6));
  else if (h.startsWith("#@") && h.length > 2) showProfile(h.slice(2));
  else showHome();
}
window.addEventListener("hashchange", () => {
  navCount++;
  route();
});

function goBack() {
  if (navCount > 0) history.back();
  else location.hash = "";
}
$("backBtn").addEventListener("click", goBack);
$("postBack").addEventListener("click", goBack);

$("brand").addEventListener("click", () => {
  if (!location.hash || location.hash === "#") loadFeed();
});

function showHome() {
  setView("home");
  loadFeed();
}

function refreshCurrent() {
  if (currentView === "profile") showProfile(currentProfile);
  else if (currentView === "post") showPost(currentPostId);
  else loadFeed();
}

/* ---------- Feed ---------- */

function setTabs() {
  document.querySelectorAll(".tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.tab === tab)
  );
}
document.querySelectorAll(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    tab = b.dataset.tab;
    setTabs();
    loadFeed();
  })
);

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

async function loadFeed(quiet = false) {
  const box = $("feed");
  if (!quiet) showSkeleton(box);

  let q = db.from("posts").select(POST_FIELDS).order("created_at", { ascending: false }).limit(50);
  if (tab === "following" && me) q = q.in("user_id", [...following, me.id]);

  const { data, error } = await q;
  if (error) {
    console.error(error);
    if (!quiet) renderState(box, "Couldn't load posts", error.message, "Try again", () => loadFeed());
    return;
  }
  posts = data;
  await Promise.all([fetchLikes(posts), fetchCounts(posts)]);
  redraw();
}

function redraw() {
  if (currentView === "profile") {
    renderPosts($("profileFeed"), profilePosts, { showFollow: false, emptyTitle: "No posts yet", emptyText: "Nothing here so far." });
  } else if (currentView === "post") {
    if (currentPost) {
      $("postDetail").innerHTML = "";
      $("postDetail").append(postEl(currentPost, { showFollow: true, detail: true }));
    }
    renderComments();
  } else {
    renderPosts($("feed"), posts, {
      showFollow: true,
      emptyTitle: tab === "following" ? "Nothing here yet" : "No posts yet",
      emptyText:
        tab === "following"
          ? "Follow some people to see their posts here."
          : "Be the first to share something.",
    });
  }
}

function renderPosts(box, list, opts) {
  box.innerHTML = "";
  if (!list.length) {
    renderState(box, opts.emptyTitle, opts.emptyText, me ? "Write a post" : "Join Malete", () =>
      me ? openComposer() : openAuth("signup")
    );
    return;
  }
  list.forEach((p) => box.append(postEl(p, opts)));
}

function nameParts(prof) {
  const username = prof.username;
  const name = document.createElement("a");
  name.className = "post-name";
  name.href = "#@" + encodeURIComponent(username);
  name.textContent = prof.display_name || "@" + username;
  let handle = null;
  if (prof.display_name) {
    handle = document.createElement("span");
    handle.className = "post-handle";
    handle.textContent = "@" + username;
  }
  return { name, handle };
}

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
    fb.onclick = () => toggleFollow(p.user_id);
    head.append(fb);
  }
  main.append(head);

  if (p.body) {
    const body = document.createElement("p");
    body.className = "post-body" + (opts.detail ? "" : " link-body");
    body.textContent = p.body;
    if (!opts.detail) body.onclick = () => (location.hash = "#post/" + p.id);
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
  lb.onclick = () => toggleLike(p);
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
    if (opts.detail) $("commentInput").focus();
    else location.hash = "#post/" + p.id;
  };
  actions.append(cb);

  if (mine) {
    const del = document.createElement("button");
    del.className = "act del";
    del.setAttribute("aria-label", "Delete post");
    del.innerHTML = ICON.trash;
    del.onclick = () => deletePost(p);
    actions.append(del);
  }
  main.append(actions);

  el.append(main);
  return el;
}

async function toggleLike(p) {
  if (!me) return openAuth("login");
  const before = likes[p.id] || [];
  const had = before.includes(me.id);
  likes[p.id] = had ? before.filter((u) => u !== me.id) : [...before, me.id];
  redraw();
  const { error } = had
    ? await db.from("likes").delete().eq("post_id", p.id).eq("user_id", me.id)
    : await db.from("likes").insert({ post_id: p.id, user_id: me.id });
  if (error) {
    likes[p.id] = before;
    redraw();
    toast(error.message, "err");
  }
}

async function toggleFollow(userId) {
  if (!me) return openAuth("login");
  const on = following.has(userId);
  const { error } = on
    ? await db.from("follows").delete().eq("follower", me.id).eq("following", userId)
    : await db.from("follows").insert({ follower: me.id, following: userId });
  if (error) return toast(error.message, "err");
  if (on) following.delete(userId);
  else following.add(userId);
  if (currentView === "profile") showProfile(currentProfile);
  else if (currentView === "home" && tab === "following") loadFeed();
  else redraw();
}

function mediaPath(url) {
  const marker = "/object/public/media/";
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}

async function deletePost(p) {
  const ok = await confirmBox("Delete this post?", "This cannot be undone.");
  if (!ok) return;
  const { error } = await db.from("posts").delete().eq("id", p.id);
  if (error) return toast("Could not delete: " + error.message, "err");
  const path = p.media_url ? mediaPath(p.media_url) : null;
  if (path) db.storage.from("media").remove([path]);
  posts = posts.filter((x) => x.id !== p.id);
  profilePosts = profilePosts.filter((x) => x.id !== p.id);
  toast("Post deleted");
  if (currentView === "post") {
    location.hash = "";
    return;
  }
  redraw();
}

/* ---------- Post page and comments ---------- */

async function showPost(id) {
  setView("post");
  currentPostId = id;
  currentPost = null;
  comments = [];
  window.scrollTo({ top: 0 });
  updateCommentForm();
  $("commentList").innerHTML = "";

  const box = $("postDetail");
  showSkeleton(box);

  const { data, error } = await db.from("posts").select(POST_FIELDS).eq("id", id).maybeSingle();
  if (error) return renderState(box, "Couldn't load post", error.message, "Try again", () => showPost(id));
  if (!data) return renderState(box, "Post not found", "It may have been deleted.");
  currentPost = data;
  await fetchLikes([data]);

  const c = await db
    .from("comments")
    .select(COMMENT_FIELDS)
    .eq("post_id", data.id)
    .order("created_at", { ascending: true });
  if (c.error) toast("Could not load comments: " + c.error.message, "err");
  comments = c.data || [];
  commentCounts[data.id] = comments.length;
  redraw();
}

function updateCommentForm() {
  $("commentForm").hidden = !me;
  $("commentLogin").hidden = !!me;
  if (me) {
    $("commentAvatar").innerHTML = "";
    $("commentAvatar").append(avatar(me.username, "sm", false, me.avatar_url));
  }
}

function renderComments() {
  const box = $("commentList");
  box.innerHTML = "";
  if (!comments.length) {
    const s = document.createElement("div");
    s.className = "state";
    const h = document.createElement("h3");
    h.textContent = "No comments yet";
    const p = document.createElement("p");
    p.textContent = "Be the first to reply.";
    s.append(h, p);
    box.append(s);
    return;
  }

  comments.forEach((c) => {
    const prof = profOf(c);
    const row = document.createElement("div");
    row.className = "comment";
    row.append(avatar(prof.username, "sm", true, prof.avatar_url));

    const main = document.createElement("div");
    main.className = "comment-main";
    const head = document.createElement("div");
    head.className = "comment-head";
    const { name, handle } = nameParts(prof);
    head.append(name);
    if (handle) head.append(handle);
    const time = document.createElement("span");
    time.className = "post-time";
    time.textContent = "· " + timeAgo(c.created_at);
    head.append(time);

    const text = document.createElement("p");
    text.className = "comment-text";
    text.textContent = c.body;
    main.append(head, text);
    row.append(main);

    const canDelete = me && (me.id === c.user_id || (currentPost && me.id === currentPost.user_id));
    if (canDelete) {
      const del = document.createElement("button");
      del.className = "act del";
      del.setAttribute("aria-label", "Delete comment");
      del.innerHTML = ICON.trash;
      del.onclick = () => deleteComment(c);
      row.append(del);
    }
    box.append(row);
  });
}

$("commentInput").addEventListener("input", () => {
  $("commentBtn").disabled = !$("commentInput").value.trim();
});

$("commentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!me || !currentPost) return;
  const body = $("commentInput").value.trim();
  if (!body) return;

  const btn = $("commentBtn");
  btn.disabled = true;
  const { data, error } = await db
    .from("comments")
    .insert({ post_id: currentPost.id, user_id: me.id, body })
    .select(COMMENT_FIELDS)
    .single();
  if (error) {
    toast("Could not comment: " + error.message, "err");
    btn.disabled = false;
    return;
  }
  comments.push(data);
  commentCounts[currentPost.id] = comments.length;
  $("commentInput").value = "";
  redraw();
});

async function deleteComment(c) {
  const ok = await confirmBox("Delete this comment?", "This cannot be undone.");
  if (!ok) return;
  const { error } = await db.from("comments").delete().eq("id", c.id);
  if (error) return toast("Could not delete: " + error.message, "err");
  comments = comments.filter((x) => x.id !== c.id);
  if (currentPost) commentCounts[currentPost.id] = comments.length;
  redraw();
  toast("Comment deleted");
}

/* ---------- Profile photo ---------- */

function resizeToSquare(file, size = 400) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const sx = (img.width - s) / 2;
      const sy = (img.height - s) / 2;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      canvas.getContext("2d").drawImage(img, sx, sy, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Could not process that picture."))),
        "image/jpeg",
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that picture. Try a JPG or PNG."));
    };
    img.src = url;
  });
}

async function changeAvatar(file) {
  if (!me || !file) return;
  if (!file.type.startsWith("image/")) return toast("Please choose a photo.", "err");
  if (file.size > 10 * 1024 * 1024) return toast("That photo is too big. Choose one under 10 MB.", "err");

  toast("Uploading your photo...");
  try {
    const blob = await resizeToSquare(file);
    const path = `${me.id}/avatar-${Date.now()}.jpg`;
    const up = await db.storage.from("media").upload(path, blob, {
      contentType: "image/jpeg",
      upsert: false,
    });
    if (up.error) throw up.error;

    const url = db.storage.from("media").getPublicUrl(path).data.publicUrl;
    const { data, error } = await db
      .from("profiles")
      .update({ avatar_url: url })
      .eq("id", me.id)
      .select("id");
    if (error) throw error;
    if (!data || !data.length) {
      throw new Error("Not allowed. Please run the profile SQL step in Supabase.");
    }

    const old = me.avatar_url ? mediaPath(me.avatar_url) : null;
    if (old) db.storage.from("media").remove([old]);

    me.avatar_url = url;
    renderChrome();
    refreshCurrent();
    toast("Profile photo updated");
  } catch (err) {
    toast("Could not update photo: " + (err.message || err), "err");
  }
}

/* ---------- Edit profile ---------- */

function setEditMsg(text) {
  $("editMsg").textContent = text;
  $("editMsg").hidden = !text;
}

function openEdit() {
  if (!me) return;
  $("editName").value = me.display_name || "";
  $("editBio").value = me.bio || "";
  $("bioCount").textContent = String(160 - $("editBio").value.length);
  setEditMsg("");
  showModal("editModal");
  setTimeout(() => $("editName").focus(), 60);
}

$("editBio").addEventListener("input", () => {
  $("bioCount").textContent = String(160 - $("editBio").value.length);
});

$("editForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!me) return;
  const display_name = $("editName").value.trim();
  const bio = $("editBio").value.trim();
  const btn = $("editBtn");
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    const { data, error } = await db
      .from("profiles")
      .update({ display_name: display_name || null, bio: bio || null })
      .eq("id", me.id)
      .select("id");
    if (error) throw error;
    if (!data || !data.length) throw new Error("Not allowed. Please run the profile SQL step in Supabase.");
    me.display_name = display_name;
    me.bio = bio;
    hideModal("editModal");
    toast("Profile updated");
    renderChrome();
    refreshCurrent();
  } catch (err) {
    setEditMsg(err.message || "Could not save. Try again.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save";
  }
});

/* ---------- Profile ---------- */

async function showProfile(username) {
  setView("profile");
  currentProfile = username;
  window.scrollTo({ top: 0 });

  const card = $("profileCard");
  const feed = $("profileFeed");
  card.innerHTML = "";
  showSkeleton(feed);

  const { data: prof, error } = await db
    .from("profiles")
    .select("id, username, created_at, avatar_url, display_name, bio")
    .eq("username", username)
    .maybeSingle();
  if (error) return renderState(feed, "Couldn't load profile", error.message, "Try again", () => showProfile(username));
  if (!prof) return renderState(feed, "User not found", "There is no one called @" + username + ".");

  const [fr, fg, pr] = await Promise.all([
    db.from("follows").select("*", { count: "exact", head: true }).eq("following", prof.id),
    db.from("follows").select("*", { count: "exact", head: true }).eq("follower", prof.id),
    db.from("posts").select(POST_FIELDS).eq("user_id", prof.id).order("created_at", { ascending: false }).limit(50),
  ]);

  profilePosts = pr.data || [];
  await Promise.all([fetchLikes(profilePosts), fetchCounts(profilePosts)]);

  card.innerHTML = "";
  card.append(avatar(prof.username, "lg", false, prof.avatar_url));

  const h = document.createElement("h2");
  h.textContent = prof.display_name || "@" + prof.username;
  card.append(h);

  if (prof.display_name) {
    const hd = document.createElement("div");
    hd.className = "handle";
    hd.textContent = "@" + prof.username;
    card.append(hd);
  }

  if (prof.bio) {
    const bio = document.createElement("p");
    bio.className = "bio";
    bio.textContent = prof.bio;
    card.append(bio);
  }

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent =
    "Joined " + new Date(prof.created_at).toLocaleDateString("en-NG", { month: "long", year: "numeric" });
  card.append(meta);

  const stats = document.createElement("div");
  stats.className = "stats";
  [
    [profilePosts.length, "Posts"],
    [fr.count || 0, "Followers"],
    [fg.count || 0, "Following"],
  ].forEach(([num, label]) => {
    const d = document.createElement("div");
    const b = document.createElement("b");
    b.textContent = String(num);
    const s = document.createElement("span");
    s.textContent = label;
    d.append(b, s);
    stats.append(d);
  });
  card.append(stats);

  const row = document.createElement("div");
  row.className = "profile-actions";

  if (me && me.id === prof.id) {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "image/*";
    picker.hidden = true;
    picker.onchange = () => {
      const f = picker.files[0];
      picker.value = "";
      changeAvatar(f);
    };

    const edit = document.createElement("button");
    edit.className = "btn btn-solid";
    edit.textContent = "Edit profile";
    edit.onclick = openEdit;

    const change = document.createElement("button");
    change.className = "btn btn-outline";
    change.textContent = "Change photo";
    change.onclick = () => picker.click();

    const out = document.createElement("button");
    out.className = "btn btn-outline";
    out.textContent = "Log out";
    out.onclick = async () => {
      await db.auth.signOut();
      location.hash = "";
    };
    row.append(edit, change, out, picker);
  } else if (me) {
    const act = document.createElement("button");
    const on = following.has(prof.id);
    act.className = "btn " + (on ? "btn-outline" : "btn-solid");
    act.textContent = on ? "Following" : "Follow";
    act.onclick = () => toggleFollow(prof.id);
    row.append(act);
  } else {
    const act = document.createElement("button");
    act.className = "btn btn-solid";
    act.textContent = "Log in to follow";
    act.onclick = () => openAuth("login");
    row.append(act);
  }
  card.append(row);

  redraw();
}

/* ---------- Posting ---------- */

function openComposer() {
  if (!me) return openAuth("login");
  $("composerAvatar").innerHTML = "";
  $("composerAvatar").append(avatar(me.username, "", false, me.avatar_url));
  showModal("composerModal");
  setTimeout(() => $("postBody").focus(), 60);
}
$("fab").addEventListener("click", openComposer);

function updateComposer() {
  const left = 280 - $("postBody").value.length;
  $("count").textContent = String(left);
  $("count").classList.toggle("warn", left <= 20);
  $("postBtn").disabled = !($("postBody").value.trim() || pickedFile);
}
$("postBody").addEventListener("input", updateComposer);

function clearFile() {
  pickedFile = null;
  $("file").value = "";
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  $("preview").innerHTML = "";
  $("preview").hidden = true;
  updateComposer();
}

$("file").addEventListener("change", () => {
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
});

$("postForm").addEventListener("submit", async (e) => {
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

    if (currentView === "home" && tab === "all") {
      posts.unshift(data);
      likes[data.id] = [];
      commentCounts[data.id] = 0;
      redraw();
    } else {
      refreshCurrent();
    }
  } catch (err) {
    toast("Could not post: " + (err.message || err), "err");
  } finally {
    btn.textContent = "Post";
    updateComposer();
  }
});

/* ---------- Start ---------- */

setInterval(() => {
  if (
    currentView === "home" &&
    !document.hidden &&
    !document.querySelector(".modal:not([hidden])")
  ) {
    loadFeed(true);
  }
}, 45000);

setAuthMode("login");
showSkeleton($("feed"));