/* ===== Profile page ===== */

let profilePosts = [];
let viewing = null;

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
    loadProfile(viewing);
    toast("Profile photo updated");
  } catch (err) {
    toast("Could not update photo: " + (err.message || err), "err");
  }
}

/* ---------- Edit profile window ---------- */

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

async function saveEdit(e) {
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
    loadProfile(viewing);
  } catch (err) {
    setEditMsg(err.message || "Could not save. Try again.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save";
  }
}

/* ---------- The profile itself ---------- */

function drawProfilePosts() {
  const feed = $("profileFeed");
  feed.innerHTML = "";
  if (!profilePosts.length) {
    renderState(feed, "No posts yet", "Nothing here so far.");
    return;
  }
  profilePosts.forEach((p) =>
    feed.append(
      postEl(p, {
        showFollow: false,
        onChange: drawProfilePosts,
        onDelete: () => loadProfile(viewing),
      })
    )
  );
}

async function loadProfile(username) {
  viewing = username;
  const card = $("profileCard");
  const feed = $("profileFeed");
  card.innerHTML = "";
  showSkeleton(feed);

  const { data: prof, error } = await db
    .from("profiles")
    .select("id, username, created_at, avatar_url, display_name, bio")
    .eq("username", username)
    .maybeSingle();
  if (error) return renderState(feed, "Couldn't load profile", error.message, "Try again", () => loadProfile(username));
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
      location.href = "index.html";
    };
    row.append(edit, change, out, picker);
  } else if (me) {
    const act = document.createElement("button");
    const on = following.has(prof.id);
    act.className = "btn " + (on ? "btn-outline" : "btn-solid");
    act.textContent = on ? "Following" : "Follow";
    act.onclick = () => toggleFollow(prof.id, () => loadProfile(username));

    const msg = document.createElement("button");
    msg.className = "btn btn-outline";
    msg.textContent = "Message";
    msg.onclick = () => (location.href = "chat.html?u=" + encodeURIComponent(prof.username));

    row.append(act, msg);
  } else {
    const act = document.createElement("button");
    act.className = "btn btn-solid";
    act.textContent = "Log in to follow";
    act.onclick = () => openAuth("login");
    row.append(act);
  }
  card.append(row);

  drawProfilePosts();
}

ready.then(() => {
  $("editBio").addEventListener("input", () => {
    $("bioCount").textContent = String(160 - $("editBio").value.length);
  });
  $("editForm").addEventListener("submit", saveEdit);

  let u = new URLSearchParams(location.search).get("u");
  if (!u && me) u = me.username;
  if (!u) {
    renderState($("profileFeed"), "No profile selected", "Search for someone to see their profile.", "Find people", () => (location.href = "search.html"));
    return;
  }
  loadProfile(u);
});
