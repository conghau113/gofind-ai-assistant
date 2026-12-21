// Route đã làm ở B2. Vai và user_id chỉ lấy từ state ở server; mọi role/user_id client gửi kèm đều bị bỏ qua.
import type { Context, Hono } from "hono";
import { z } from "zod";
import { ActionParams, BriefKey, BriefValues, ChatBody, ImportBody, ModelSettingsBody, Role, type TAppState } from "../../shared/contract.ts";
import { auditLog, cancelConfirmation, confirmConfirmation, editConfirmation, GateError, listConfirmations } from "./actions/confirm.ts";
import { isOverridden, setNow, setOffset, toVnIso } from "./clock.ts";
import { editKey, loadBrief, removeKey, saveBrief } from "./core/brief.ts";
import { messages, sessionState } from "./core/session.ts";
import { handleChat } from "./core/turn.ts";
import { ensureSeed, importData, ownerExists, owners, placeById, places, resolvePlace, views } from "./data/repo.ts";
import { db, kvSet } from "./db.ts";
import { checkBaseUrl, clearKey, clearLogs, saveSettings, settingsView, testConnection } from "./llm/gateway.ts";
import { evalLog } from "./llm/logs.ts";
import { newSession, resolveSession, saveClock, setTaskId, setViewer, taskId, viewer } from "./state.ts";

type ErrStatus = 400 | 403 | 404 | 409 | 500 | 501;
const err = (c: Context, status: ErrStatus, code: string, message: string) => c.json({ error: { code, message } }, status);

/** Đọc JSON body và kiểm bằng Zod. Lỗi thì trả 400, KHÔNG lặp lại dữ liệu gửi lên. */
async function parse<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | Response> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return err(c, 400, "bad_json", "Body không phải JSON hợp lệ.");
  }
  const r = schema.safeParse(raw);
  if (!r.success) return err(c, 400, "invalid_body", `Dữ liệu gửi lên không hợp lệ (${r.error.issues.slice(0, 3).map((i) => i.path.join(".") || "body").join(", ")}).`);
  return r.data;
}

export function appState(sessionId: string): TAppState {
  const v = viewer();
  return {
    session_id: sessionId, role: v.role, user_id: v.user_id, task_id: taskId(),
    now: toVnIso(), clock_overridden: isOverridden(), brief: loadBrief(v.user_id),
    messages: messages(sessionId), plan: sessionState(sessionId).plan,
    confirmations: listConfirmations(sessionId),
    settings: settingsView(),
  };
}

/** Reset: xoá brief, chat, plan, xác nhận, lịch đã đặt, audit; giờ thật, vai renter, bỏ mã nhiệm vụ.
 *  Giữ tin đã nạp (kho rỗng thì nạp seed), cấu hình model và nhật ký token. */
export function resetAll(): string {
  db.transaction(() => {
    for (const t of ["users", "sessions", "messages", "bookings", "confirmations", "sent_messages", "audit"]) db.prepare(`DELETE FROM ${t}`).run();
    for (const k of ["role", "user_id", "task_id", "clock_offset", "session_id"]) kvSet(k, null);
  })();
  setOffset(null);
  ensureSeed();
  return newSession();
}

export function registerApi(app: Hono): void {
  app.get("/api/state", (c) => c.json(appState(resolveSession(c.req.query("session_id")))));

  app.post("/api/chat", async (c) => {
    const body = await parse(c, ChatBody);
    if (body instanceof Response) return body;
    const sid = resolveSession(body.session_id);
    await handleChat(sid, body);
    return c.json(appState(sid));
  });

  app.patch("/api/brief/:key", async (c) => {
    const key = BriefKey.safeParse(c.req.param("key"));
    if (!key.success) return err(c, 404, "unknown_key", "Không có tiêu chí này.");
    const body = await parse(c, z.object({ value: BriefValues[key.data], session_id: z.string().optional() }));
    if (body instanceof Response) return body;
    const { user_id } = viewer();
    let value: unknown = body.value;
    if (key.data === "landmark") {
      // nhận mã hoặc tên/alias địa điểm đã nạp; lưu mã
      const p = placeById(String(value)) ?? resolvePlace(String(value));
      if (!p) return err(c, 400, "unknown_place", "Chưa có địa điểm này trong dữ liệu đã nạp. Chọn trong danh sách địa điểm.");
      value = p.id;
    }
    const b = editKey(loadBrief(user_id), key.data, value, "user_edit");
    saveBrief(user_id, b);
    return c.json(loadBrief(user_id));
  });

  app.delete("/api/brief/:key", (c) => {
    const key = BriefKey.safeParse(c.req.param("key"));
    if (!key.success) return err(c, 404, "unknown_key", "Không có tiêu chí này.");
    const { user_id } = viewer();
    saveBrief(user_id, removeKey(loadBrief(user_id), key.data));
    return c.json(loadBrief(user_id));
  });

  app.get("/api/listings", (c) => c.json(views()));
  app.get("/api/owners", (c) => c.json(owners()));
  app.get("/api/places", (c) => c.json(places()));

  // Cổng xác nhận. Lỗi của cổng trả đúng mã (400/404/409) và thông báo tiếng Việt, không lặp lại dữ liệu gửi lên.
  const gate = (c: Context, fn: () => unknown) => {
    try {
      return c.json(fn() as object);
    } catch (e) {
      if (e instanceof GateError) return err(c, e.status, e.code, e.message);
      throw e;
    }
  };
  app.patch("/api/confirmations/:id", async (c) => {
    const body = await parse(c, z.object({ params: ActionParams, session_id: z.string() }));
    if (body instanceof Response) return body;
    return gate(c, () => editConfirmation(c.req.param("id"), body.session_id, body.params));
  });
  app.post("/api/confirmations/:id/confirm", async (c) => {
    // chỉ đọc token và session_id; params client gửi kèm (nếu có) bị bỏ qua
    const body = await parse(c, z.object({ token: z.string().max(200), session_id: z.string() }));
    if (body instanceof Response) return body;
    return gate(c, () => confirmConfirmation(c.req.param("id"), body.session_id, body.token));
  });
  app.post("/api/confirmations/:id/cancel", async (c) => {
    const body = await parse(c, z.object({ session_id: z.string() }));
    if (body instanceof Response) return body;
    return gate(c, () => cancelConfirmation(c.req.param("id"), body.session_id));
  });
  app.get("/api/audit", (c) => c.json(auditLog()));

  // Cài đặt model. Khoá chỉ nằm trong RAM của gateway; response chỉ có khoá đã che.
  app.get("/api/settings/model", (c) => c.json(settingsView()));
  app.put("/api/settings/model", async (c) => {
    const body = await parse(c, ModelSettingsBody);
    if (body instanceof Response) return body;
    const bad = checkBaseUrl(body.base_url);
    if (bad) return err(c, 400, "bad_base_url", bad);
    return c.json(saveSettings(body));
  });
  app.delete("/api/settings/model", (c) => c.json(clearKey()));
  app.post("/api/settings/model/test", async (c) => c.json(await testConnection()));

  app.get("/api/logs", (c) => {
    const log = evalLog();
    if (c.req.query("download") === "1") {
      c.header("content-disposition", `attachment; filename="gofind-log-${log.run_id}.json"`);
    }
    return c.json(log);
  });
  app.delete("/api/logs", (c) => {
    clearLogs();
    return c.json({ ok: true });
  });

  app.post("/api/admin/import", async (c) => {
    const body = await parse(c, ImportBody);
    if (body instanceof Response) return body;
    return c.json(importData(body));
  });

  app.post("/api/admin/session", (c) => c.json({ session_id: newSession() }));
  app.post("/api/admin/reset", (c) => c.json({ session_id: resetAll() }));

  app.put("/api/admin/role", async (c) => {
    const body = await parse(c, z.object({ role: Role, user_id: z.string().max(64).optional() }));
    if (body instanceof Response) return body;
    if (body.role === "owner" && (!body.user_id || !ownerExists(body.user_id))) {
      return err(c, 400, "unknown_owner", "Owner phải là một owner có trong dữ liệu đã nạp.");
    }
    setViewer(body.role, body.user_id);
    return c.json(appState(resolveSession(null)));
  });

  app.put("/api/admin/clock", async (c) => {
    const body = await parse(c, z.object({ now: z.iso.datetime({ offset: true }).nullable() }));
    if (body instanceof Response) return body;
    setNow(body.now);
    saveClock();
    return c.json({ now: toVnIso() });
  });

  app.put("/api/admin/task", async (c) => {
    const body = await parse(c, z.object({ task_id: z.string().max(32) }));
    if (body instanceof Response) return body;
    setTaskId(body.task_id.trim());
    return c.json({ task_id: taskId() });
  });
}
