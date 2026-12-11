/* ===== Messages page: your conversations ===== */

let convs = [];

function renderConvs() {
  const box = $("convList");
  box.innerHTML = "";
  if (!convs.length) {
    renderState(box, "No messages yet", "Type a username above, or open someone's profile and tap Message.");
    return;
  }

  convs.forEach((c) => {
    const row = document.createElement("div");
    row.className = "conv" + (c.unread ? " unread" : "");
    row.append(avatar(c.prof.username, "", false, c.prof.avatar_url));

    const main = document.createElement("div");
    main.className = "conv-main";
    const top = document.createElement("div");
    top.className = "conv-top";
    const name = document.createElement("span");
    name.className = "conv-name";
    name.textContent = c.prof.display_name || "@" + c.prof.username;
    const time = document.createElement("span");
    time.className = "conv-time";
    time.textContent = timeAgo(c.last.created_at);
    top.append(name, time);

    const last = document.createElement("div");
    last.className = "conv-last";
    last.textContent = (c.last.sender_id === me.id ? "You: " : "") + c.last.body;
    main.append(top, last);
    row.append(main);

    if (c.unread) {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.textContent = c.unread > 99 ? "99+" : String(c.unread);
      row.append(dot);
    }

    row.onclick = () => (location.href = "chat.html?u=" + encodeURIComponent(c.prof.username));
    box.append(row);
  });
}

async function loadConvs(quiet) {
  const box = $("convList");
  const { data, error } = await db
    .from("messages")
    .select(MSG_FIELDS)
    .or(`sender_id.eq.${me.id},recipient_id.eq.${me.id}`)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) {
    if (!quiet) renderState(box, "Couldn't load messages", error.message, "Try again", () => loadConvs(false));
    return;
  }

  const map = new Map();
  (data || []).forEach((m) => {
    const other = m.sender_id === me.id ? m.recipient_id : m.sender_id;
    if (!map.has(other)) map.set(other, { other, last: m, unread: 0 });
    if (m.recipient_id === me.id && !m.read_at) map.get(other).unread++;
  });

  const ids = [...map.keys()];
  const profs = {};
  if (ids.length) {
    const p = await db.from("profiles").select("id, username, display_name, avatar_url").in("id", ids);
    (p.data || []).forEach((x) => (profs[x.id] = x));
  }

  convs = [...map.values()].filter((c) => profs[c.other]).map((c) => ({ ...c, prof: profs[c.other] }));
  renderConvs();
}

ready.then(() => {
  const box = $("convList");
  if (!me) {
    $("startForm").hidden = true;
    return needLogin(box, "Log in to send and read messages.");
  }

  $("startForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("startInput").value.trim().replace(/^@/, "");
    if (!name) return;
    const { data, error } = await db.from("profiles").select("id, username").eq("username", name).maybeSingle();
    if (error) return toast(error.message, "err");
    if (!data) return toast("No one has the username @" + name, "err");
    if (data.id === me.id) return toast("You can't message yourself.", "err");
    $("startInput").value = "";
    location.href = "chat.html?u=" + encodeURIComponent(data.username);
  });

  showSkeleton(box);
  loadConvs(false);
  setInterval(() => {
    if (!document.hidden) loadConvs(true);
  }, 15000);
});
