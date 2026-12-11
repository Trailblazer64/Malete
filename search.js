/* ===== Search page: find people ===== */

let searchResults = [];
let searchTimer = null;
let searchRun = 0;

function cleanQuery(raw) {
  return raw
    .trim()
    .replace(/^@/, "")
    .replace(/[,()%*"\\]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 40)
    .trim();
}

async function runSearch(raw) {
  const q = cleanQuery(raw);
  const id = ++searchRun;
  const box = $("results");
  showSkeleton(box, 3);

  let query = db
    .from("profiles")
    .select("id, username, display_name, avatar_url, bio, created_at")
    .limit(25);

  if (q) {
    $("searchLabel").textContent = "People matching \u201C" + q + "\u201D";
    query = query.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`).order("username", { ascending: true });
  } else {
    $("searchLabel").textContent = "New on Malete";
    query = query.order("created_at", { ascending: false });
  }

  const { data, error } = await query;
  if (id !== searchRun) return;
  if (error) {
    return renderState(box, "Search didn't work", error.message, "Try again", () => runSearch(raw));
  }
  searchResults = data || [];
  renderResults(q);
}

function renderResults(q) {
  const box = $("results");
  box.innerHTML = "";
  if (!searchResults.length) {
    renderState(
      box,
      "No one found",
      q ? "Check the spelling, or try a shorter name." : "No one has joined yet."
    );
    return;
  }

  searchResults.forEach((p) => {
    const row = document.createElement("div");
    row.className = "person";
    row.append(avatar(p.username, "", false, p.avatar_url));

    const main = document.createElement("div");
    main.className = "person-main";
    const name = document.createElement("div");
    name.className = "person-name";
    name.textContent = p.display_name || "@" + p.username;
    main.append(name);
    if (p.display_name) {
      const h = document.createElement("div");
      h.className = "post-handle";
      h.textContent = "@" + p.username;
      main.append(h);
    }
    if (p.bio) {
      const b = document.createElement("div");
      b.className = "person-bio";
      b.textContent = p.bio;
      main.append(b);
    }
    row.append(main);

    if (me && me.id !== p.id) {
      const on = following.has(p.id);
      const fb = document.createElement("button");
      fb.className = "pill" + (on ? " on" : "");
      fb.textContent = on ? "Following" : "Follow";
      fb.onclick = (e) => {
        e.stopPropagation();
        toggleFollow(p.id, () => renderResults(q));
      };
      row.append(fb);
    } else if (me && me.id === p.id) {
      const you = document.createElement("span");
      you.className = "post-time";
      you.textContent = "You";
      row.append(you);
    }

    row.onclick = () => (location.href = profileUrl(p.username));
    box.append(row);
  });
}

ready.then(() => {
  const input = $("searchInput");
  const start = new URLSearchParams(location.search).get("q") || "";
  input.value = start;

  input.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(input.value), 280);
  });
  $("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    runSearch(input.value);
  });

  runSearch(start);
  setTimeout(() => input.focus(), 60);
});
