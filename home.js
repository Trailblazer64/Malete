/* ===== Home page: the feed ===== */

let tab = "all";
let homePosts = [];

function setTabs() {
  document.querySelectorAll(".tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.tab === tab)
  );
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
  homePosts = data;
  await Promise.all([fetchLikes(homePosts), fetchCounts(homePosts)]);
  redraw();
}

function redraw() {
  const box = $("feed");
  box.innerHTML = "";
  if (!homePosts.length) {
    renderState(
      box,
      tab === "following" ? "Nothing here yet" : "No posts yet",
      tab === "following" ? "Follow some people to see their posts here." : "Be the first to share something.",
      me ? "Write a post" : "Join Malete",
      () => (me ? openComposer() : openAuth("signup"))
    );
    return;
  }
  homePosts.forEach((p) =>
    box.append(
      postEl(p, {
        showFollow: true,
        onChange: redraw,
        onDelete: (d) => {
          homePosts = homePosts.filter((x) => x.id !== d.id);
          redraw();
        },
      })
    )
  );
}

// Called by shared.js after someone posts from this page.
function onPosted(data) {
  if (tab === "all") {
    homePosts.unshift(data);
    redraw();
  } else {
    loadFeed();
  }
}

ready.then(() => {
  $("hero").hidden = !!me;
  document.querySelector('[data-tab="following"]').hidden = !me;
  $("heroJoin").addEventListener("click", () => openAuth("signup"));
  $("heroLogin").addEventListener("click", () => openAuth("login"));

  document.querySelectorAll(".tab").forEach((b) =>
    b.addEventListener("click", () => {
      tab = b.dataset.tab;
      setTabs();
      loadFeed();
    })
  );

  showSkeleton($("feed"));
  loadFeed();

  setInterval(() => {
    if (!document.hidden && !document.querySelector(".modal:not([hidden])")) loadFeed(true);
  }, 45000);
});
