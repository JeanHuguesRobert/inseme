import { situatedInstance } from "./civicProfile.js";

const columns = {
  groups: "id,instance_id,name,description,created_at,metadata,visibility",
  posts: "id,instance_id,group_id,content,created_at,metadata,visibility",
  comments: "id,instance_id,post_id,content,created_at,metadata",
  reactions: "id,instance_id,target_type,target_id,emoji,created_at",
};
const PAGE_SIZE = 200;

export async function readCivicSocial(client, instance, { groupId, postId, gazette } = {}) {
  const scope = situatedInstance(instance);
  async function rows(table, filter = (query) => query) {
    const result = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await filter(
        client.from(table).select(columns[table]).eq("instance_id", scope)
      )
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error || !Array.isArray(data)) throw new Error("Données sociales indisponibles");
      if (data.some((row) => row.instance_id !== scope))
        throw new Error("Données sociales incohérentes");
      result.push(
        ...data.filter((row) => row.metadata?.isDeleted !== true && row.visibility !== "private")
      );
      if (data.length < PAGE_SIZE) return result;
    }
  }
  if (postId) {
    const [post] = await rows("posts", (q) => q.eq("id", postId));
    if (!post || post.id !== postId) return { post: null, comments: [], reactions: [] };
    const comments = (await rows("comments", (q) => q.eq("post_id", postId))).filter(
      (comment) => comment.post_id === postId
    );
    const reactions = await rows("reactions", (q) =>
      q.eq("target_type", "post").eq("target_id", postId)
    );
    if (comments.length) {
      reactions.push(
        ...(await rows("reactions", (q) =>
          q.eq("target_type", "comment").in(
            "target_id",
            comments.map((c) => c.id)
          )
        ))
      );
    }
    const ids = new Set(comments.map((c) => c.id));
    return {
      post,
      comments,
      reactions: reactions.filter(
        (r) =>
          (r.target_type === "post" && r.target_id === postId) ||
          (r.target_type === "comment" && ids.has(r.target_id))
      ),
    };
  }
  const groups = await rows("groups", (q) => (groupId ? q.eq("id", groupId) : q));
  if (groupId && !groups.some((g) => g.id === groupId)) return { groups: [], posts: [] };
  const posts = await rows("posts", (q) => {
    if (groupId) q = q.eq("group_id", groupId);
    if (gazette) q = q.eq("metadata->>gazette", gazette);
    return q;
  });
  return {
    groups,
    posts: posts.filter(
      (p) =>
        p.metadata?.type !== "task" &&
        (!groupId || p.group_id === groupId) &&
        (!gazette || p.metadata?.gazette === gazette)
    ),
  };
}
