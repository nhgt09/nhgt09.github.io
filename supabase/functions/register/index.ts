import { db, json, serve } from "../_shared/common.ts";

serve(async (req, body) => {
  const username = String(body.username ?? "").trim().toLowerCase();
  const display = String(body.displayName ?? "").trim();
  const password = String(body.password ?? "");
  const code = String(body.code ?? "");
  if (!/^[a-z0-9_]{3,20}$/.test(username) || display.length < 2 || display.length > 40 ||
      password.length < 8 || password.length > 72 || !code) {
    return json({ error: "invalid_input" }, 400);
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const ipHash = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  const rate = await db.rpc("check_register_rate", { p_ip: ipHash });
  if (rate.error) throw rate.error;
  if (!rate.data) return json({ error: "too_many_requests" }, 429);

  const created = await db.auth.admin.createUser({
    email: `${username}@users.invalid`, password, email_confirm: true,
  });
  if (created.error) {
    if (created.error.code === "email_exists") return json({ error: "username_taken" }, 409);
    throw created.error;
  }
  const id = created.data.user.id;
  const res = await db.rpc("create_member", { p_user: id, p_username: username, p_display: display, p_code: code });
  if (res.error) {
    await db.auth.admin.deleteUser(id); // không để lại tài khoản mồ côi
    if (res.error.message.includes("invalid_code")) return json({ error: "invalid_code" }, 403);
    throw res.error;
  }
  return json({ ok: true }, 201);
});
