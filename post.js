/* ===== Post page: one post and its comments ===== */

let currentPost = null;
let comments = [];

function redraw() {
  if (currentPost) {
    $("postDetail").innerHTML = "";
    $("postDetail").append(
      postEl(currentPost, {
        showFollow: true,
        detail: true,
        onChange: redraw,
        onDelete: () => (location.href = "index.html"),
      })
    );
  }
  renderComments();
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

async function loadPost(id) {
  updateCommentForm();
  $("commentList").innerHTML = "";
  const box = $("postDetail");
  showSkeleton(box, 1);

  const { data, error } = await db.from("posts").select(POST_FIELDS).eq("id", id).maybeSingle();
  if (error) return renderState(box, "Couldn't load post", error.message, "Try again", () => loadPost(id));
  if (!data) return renderState(box, "Post not found", "It may have been deleted.", "Go home", () => (location.href = "index.html"));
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

ready.then(() => {
  $("commentLoginBtn").addEventListener("click", () => openAuth("login"));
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

  const id = new URLSearchParams(location.search).get("id");
  if (!id || !/^\d+$/.test(id)) {
    renderState($("postDetail"), "Post not found", "This link is not a valid post.", "Go home", () => (location.href = "index.html"));
    return;
  }
  loadPost(id);
});
