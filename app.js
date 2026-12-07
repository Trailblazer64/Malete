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
  "id, body, media_type, media_url, created_at, user_id, profiles!posts_user_id_fkey(username, avatar_url)";
const MAX_IMAGE_MB = 5;
const MAX_VIDEO_MB = 20;

const svg = (inner) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  heart: svg('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'),
};

let me = null;
let posts = [];
let profilePosts = [];
let likes = {};
let following = new Set();
let tab = "all";
let authMode = "login";
let pickedFile = null;
let previewUrl = null;
let currentView = "home";
let currentProfile = null;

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
      .select("id, username, created_at, avatar_url")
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

function route() {
  const h = decodeURIComponent(location.hash || "");
  if (h.startsWith("#@") && h.length > 2) showProfile(h.slice(2));
  else showHome();
}
window.addEventListener("hashchange", route);

$("brand").addEventListener("click", () => {
  if (!location.hash || location.hash === "#") loadFeed();
});
$("backBtn").addEventListener("click", () => {
  location.hash = "";
});

function showHome() {
  currentView = "home";
  $("homeView").hidden = false;
  $("profileView").hidden = true;
  $("hero").hidden = !!me;
  loadFeed();
}

function refreshCurrent() {
  if (currentView === "profile") showProfile(currentProfile);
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
  await fetchLikes(posts);
  redraw();
}

function redraw() {
  if (currentView === "profile") {
    renderPosts($("profileFeed"), profilePosts, { showFollow: false, emptyTitle: "No posts yet", emptyText: "Nothing here so far." });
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

function postEl(p, opts) {
  const prof = Array.isArray(p.profiles) ? p.profiles[0] : p.profiles;
  const username = prof ? prof.username : "unknown";
  const mine = me && me.id === p.user_id;

  const el = document.createElement("article");
  el.className = "post";
  el.append(avatar(username, "", true, prof ? prof.avatar_url : ""));

  const main = document.createElement("div");
  main.className = "post-main";

  const head = document.createElement("div");
  head.className = "post-head";
  const name = document.createElement("a");
  name.className = "post-name";
  name.href = "#@" + encodeURIComponent(username);
  name.textContent = "@" + username;
  const time = document.createElement("span");
  time.className = "post-time";
  time.textContent = "· " + timeAgo(p.created_at);
  head.append(name, time);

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
    body.className = "post-body";
    body.textContent = p.body;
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
  else if (tab === "following") loadFeed();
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
  redraw();
  toast("Post deleted");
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
      throw new Error("Not allowed. Please run the profile photo SQL step in Supabase.");
    }

    const old = me.avatar_url ? mediaPath(me.avatar_url) : null;
    if (old) db.storage.from("media").remove([old]);

    me.avatar_url = url;
    renderChrome();
    if (currentView === "profile") showProfile(currentProfile);
    else loadFeed(true);
    toast("Profile photo updated");
  } catch (err) {
    toast("Could not update photo: " + (err.message || err), "err");
  }
}

/* ---------- Profile ---------- */

async function showProfile(username) {
  currentView = "profile";
  currentProfile = username;
  $("homeView").hidden = true;
  $("profileView").hidden = false;
  $("hero").hidden = true;
  window.scrollTo({ top: 0 });

  const card = $("profileCard");
  const feed = $("profileFeed");
  card.innerHTML = "";
  showSkeleton(feed);

  const { data: prof, error } = await db
    .from("profiles")
    .select("id, username, created_at, avatar_url")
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
  await fetchLikes(profilePosts);

  card.innerHTML = "";
  card.append(avatar(prof.username, "lg", false, prof.avatar_url));
  const h = document.createElement("h2");
  h.textContent = "@" + prof.username;
  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent =
    "Joined " + new Date(prof.created_at).toLocaleDateString("en-NG", { month: "long", year: "numeric" });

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
  card.append(h, meta, stats);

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

    const change = document.createElement("button");
    change.className = "btn btn-solid";
    change.textContent = "Change photo";
    change.onclick = () => picker.click();

    const out = document.createElement("button");
    out.className = "btn btn-outline";
    out.textContent = "Log out";
    out.onclick = async () => {
      await db.auth.signOut();
      location.hash = "";
    };
    row.append(change, out, picker);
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