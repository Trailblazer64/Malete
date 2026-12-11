/* ===== Chat page: one conversation ===== */

let thread = [];
let threadWith = null;
let threadSig = "";

function sigOf(list) {
  return list.map((m) => m.id + ":" + (m.read_at ? 1 : 0)).join(",");
}

function renderThread(scrollDown) {
  const box = $("threadBox");
  box.innerHTML = "";
  if (!thread.length) {
    const s = document.createElement("div");
    s.className = "state";
    const h = document.createElement("h3");
    h.textContent = "Say hello";
    const p = document.createElement("p");
    p.textContent = "Send the first message to @" + threadWith.username + ".";
    s.append(h, p);
    box.append(s);
    return;
  }

  let lastMineId = null;
  thread.forEach((m) => {
    if (m.sender_id === me.id) lastMineId = m.id;
  });

  thread.forEach((m, i) => {
    const mine = m.sender_id === me.id;
    const bubble = document.createElement("div");
    bubble.className = "bubble " + (mine ? "me" : "them");
    bubble.textContent = m.body;
    box.append(bubble);

    const next = thread[i + 1];
    const gap = next ? new Date(next.created_at) - new Date(m.created_at) : Infinity;
    const lastInRun = !next || next.sender_id !== m.sender_id || gap > 5 * 60 * 1000;
    if (lastInRun || m.id === lastMineId) {
      const meta = document.createElement("div");
      meta.className = "bubble-meta " + (mine ? "me" : "them");
      let label = stamp(m.created_at);
      if (mine && m.id === lastMineId && m.read_at) label += " · Seen";
      meta.append(label);
      if (mine) {
        const del = document.createElement("button");
        del.className = "mini-link";
        del.textContent = " Delete";
        del.onclick = () => deleteMessage(m);
        meta.append(del);
      }
      box.append(meta);
    }
  });

  if (scrollDown) window.scrollTo({ top: document.body.scrollHeight });
}

async function deleteMessage(m) {
  const ok = await confirmBox("Delete this message?", "It will be removed for both of you.");
  if (!ok) return;
  const { error } = await db.from("messages").delete().eq("id", m.id);
  if (error) return toast("Could not delete: " + error.message, "err");
  thread = thread.filter((x) => x.id !== m.id);
  threadSig = sigOf(thread);
  renderThread(false);
}

async function loadThread(quiet) {
  if (!threadWith || !me) return;
  const other = threadWith.id;
  const { data, error } = await db
    .from("messages")
    .select(MSG_FIELDS)
    .or(`and(sender_id.eq.${me.id},recipient_id.eq.${other}),and(sender_id.eq.${other},recipient_id.eq.${me.id})`)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) {
    if (!quiet) toast("Could not load messages: " + error.message, "err");
    return;
  }

  const sig = sigOf(data);
  const changed = sig !== threadSig;
  const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 180;
  threadSig = sig;
  thread = data;
  if (changed || !quiet) renderThread(!quiet || nearBottom);

  const unread = data.filter((m) => m.recipient_id === me.id && !m.read_at).map((m) => m.id);
  if (unread.length) {
    await db.from("messages").update({ read_at: new Date().toISOString() }).in("id", unread);
    refreshBadges();
  }
}

async function openThread(username) {
  const box = $("threadBox");
  showSkeleton(box);

  const { data: prof, error } = await db
    .from("profiles")
    .select("id, username, display_name, avatar_url")
    .eq("username", username)
    .maybeSingle();
  if (error) return renderState(box, "Couldn't open chat", error.message, "Try again", () => openThread(username));
  if (!prof) return renderState(box, "User not found", "There is no one called @" + username + ".");
  if (prof.id === me.id) return renderState(box, "That's you", "You can't send a message to yourself.");

  threadWith = prof;
  const head = $("threadHead");
  head.innerHTML = "";
  head.append(avatar(prof.username, "sm", true, prof.avatar_url));
  const { name, handle } = nameParts(prof);
  head.append(name);
  if (handle) head.append(handle);

  $("threadForm").hidden = false;
  $("threadSend").disabled = true;

  await loadThread(false);
  setInterval(() => {
    if (!document.hidden) loadThread(true);
  }, 4000);
  setTimeout(() => $("threadInput").focus(), 60);
}

ready.then(() => {
  const box = $("threadBox");
  if (!me) return needLogin(box, "Log in to send and read messages.");

  const u = new URLSearchParams(location.search).get("u");
  if (!u) {
    renderState(box, "Who do you want to message?", "Pick a conversation from your messages.", "Open messages", () => (location.href = "messages.html"));
    return;
  }

  $("threadInput").addEventListener("input", () => {
    $("threadSend").disabled = !$("threadInput").value.trim();
  });

  $("threadForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!me || !threadWith) return;
    const body = $("threadInput").value.trim();
    if (!body) return;

    const btn = $("threadSend");
    btn.disabled = true;
    const { data, error } = await db
      .from("messages")
      .insert({ sender_id: me.id, recipient_id: threadWith.id, body })
      .select(MSG_FIELDS)
      .single();
    if (error) {
      toast("Could not send: " + error.message, "err");
      btn.disabled = !$("threadInput").value.trim();
      return;
    }
    thread.push(data);
    threadSig = sigOf(thread);
    $("threadInput").value = "";
    renderThread(true);
  });

  openThread(u);
});
