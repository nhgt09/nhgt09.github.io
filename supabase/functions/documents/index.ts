import { db, json, serve } from "../_shared/common.ts";

const MAGIC: Record<string, number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46], png: [0x89, 0x50, 0x4e, 0x47],
  jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff],
  doc: [0xd0, 0xcf, 0x11, 0xe0], docx: [0x50, 0x4b, 0x03, 0x04],
};

async function caller(req: Request) {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  const { data } = await db.auth.getUser(token);
  if (!data.user) return null;
  const id = data.user.id;
  const [p, s, r] = await Promise.all([
    db.from("profiles").select("must_change_password").eq("id", id).single(),
    db.from("account_status").select("status").eq("user_id", id).single(),
    db.from("user_roles").select("role").eq("user_id", id).single(),
  ]);
  if (s.data?.status !== "active" || p.data?.must_change_password !== false) return null;
  return { id, admin: r.data?.role === "admin" };
}

serve(async (req, body) => {
  const me = await caller(req);
  if (!me) return json({ error: "unauthorized" }, 401);
  const { data: doc } = await db.from("documents").select("*")
    .eq("id", String(body.id)).is("deleted_at", null).maybeSingle();
  if (!doc) return json({ error: "not_found" }, 404);
  if (doc.owner_id !== me.id && !me.admin) return json({ error: "forbidden" }, 403);

  const log = (action: string) =>
    db.from("activity_logs").insert({ actor_id: me.id, action, target_id: doc.id });

  if (body.action === "delete") {
    const rm = await db.storage.from("documents").remove([doc.path]);
    if (rm.error) throw rm.error;
    const up = await db.from("documents").update({ deleted_at: new Date().toISOString() }).eq("id", doc.id);
    if (up.error) throw up.error;
    await log("document.delete");
    return json({ ok: true });
  }

  if (body.action !== "verify") return json({ error: "invalid_input" }, 400);
  if (doc.status === "ready") return json({ ok: true }); // gọi lặp vẫn an toàn
  if (doc.status !== "pending") return json({ error: "invalid_file" }, 422);

  const file = await db.storage.from("documents").download(doc.path);
  if (file.error) return json({ error: "not_uploaded" }, 409);
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  let ok = bytes.length <= doc.size && MAGIC[doc.ext].every((b, i) => bytes[i] === b);
  // DOCX là file zip, phải chứa word/document.xml
  if (ok && doc.ext === "docx") ok = new TextDecoder("latin1").decode(bytes).includes("word/document.xml");

  if (!ok) await db.storage.from("documents").remove([doc.path]);
  const up = await db.from("documents")
    .update(ok ? { status: "ready", size: bytes.length } : { status: "rejected" }).eq("id", doc.id);
  if (up.error) throw up.error;
  if (!ok) return json({ error: "invalid_file" }, 422);
  await log("document.create");
  return json({ ok: true });
});
