import { db, json, serve } from "../_shared/common.ts";

serve(async (req, body) => {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return json({ error: "unauthorized" }, 401);
  const me = data.user.id;

  const [role, status, profile] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", me).single(),
    db.from("account_status").select("status").eq("user_id", me).single(),
    db.from("profiles").select("must_change_password").eq("id", me).single(),
  ]);
  if (role.data?.role !== "admin" || status.data?.status !== "active" ||
      profile.data?.must_change_password !== false) return json({ error: "forbidden" }, 403);

  const target = String(body.userId ?? "");
  if (!target || target === me) return json({ error: "invalid_input" }, 400);
  const temp = crypto.randomUUID().replaceAll("-", "").slice(0, 14);

  const upd = await db.auth.admin.updateUserById(target, { password: temp });
  if (upd.error) throw upd.error;
  // đặt cờ SAU khi đổi mật khẩu, vì trigger đổi mật khẩu sẽ gỡ cờ
  const flag = await db.from("profiles").update({ must_change_password: true }).eq("id", target);
  if (flag.error) throw flag.error;
  const log = await db.from("activity_logs").insert({ actor_id: me, action: "password.reset", target_id: target });
  if (log.error) throw log.error;
  return json({ temporaryPassword: temp }); // hiện một lần, không lưu
});
