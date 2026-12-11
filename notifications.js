/* ===== Notifications page ===== */

const NOTIF_FIELDS =
  "id, type, is_read, created_at, post_id, actor_id, profiles!notifications_actor_id_fkey(username, display_name, avatar_url), posts(id, body)";
const NOTIF_TEXT = {
  like: "liked your post",
  comment: "commented on your post",
  follow: "started following you",
};

let notifs = [];

function renderNotifs() {
  const box = $("notifList");
  box.innerHTML = "";
  if (!notifs.length) {
    renderState(box, "No notifications yet", "When someone likes, comments on or follows you, it shows up here.");
    return;
  }

  notifs.forEach((n) => {
    const prof = profOf(n);
    const row = document.createElement("div");
    row.className = "notif" + (n.is_read ? "" : " unread");
    row.append(avatar(prof.username, "sm", false, prof.avatar_url));

    const main = document.createElement("div");
    main.className = "notif-main";
    const text = document.createElement("p");
    text.className = "notif-text";
    const b = document.createElement("b");
    b.textContent = prof.display_name || "@" + prof.username;
    text.append(b, " " + (NOTIF_TEXT[n.type] || "sent you a notification") + " · " + timeAgo(n.created_at));
    main.append(text);

    const post = Array.isArray(n.posts) ? n.posts[0] : n.posts;
    if (n.type !== "follow" && post && post.body) {
      const snip = document.createElement("p");
      snip.className = "notif-snippet";
      snip.textContent = post.body;
      main.append(snip);
    }
    row.append(main);

    row.onclick = () => {
      if (n.type === "follow") location.href = profileUrl(prof.username);
      else if (n.post_id) location.href = "post.html?id=" + n.post_id;
    };
    box.append(row);
  });
}

async function loadNotifs(quiet) {
  const box = $("notifList");
  const { data, error } = await db
    .from("notifications")
    .select(NOTIF_FIELDS)
    .eq("user_id", me.id)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) {
    if (!quiet) renderState(box, "Couldn't load notifications", error.message, "Try again", () => loadNotifs(false));
    return;
  }
  notifs = data || [];
  renderNotifs();

  const unread = notifs.filter((n) => !n.is_read).map((n) => n.id);
  if (unread.length) {
    db.from("notifications")
      .update({ is_read: true })
      .in("id", unread)
      .then(() => refreshBadges());
  }
}

ready.then(() => {
  const box = $("notifList");
  if (!me) return needLogin(box, "Log in to see who liked, commented on or followed you.");
  showSkeleton(box);
  loadNotifs(false);
  setInterval(() => {
    if (!document.hidden) loadNotifs(true);
  }, 20000);
});
