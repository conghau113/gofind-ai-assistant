// Cổng xác nhận: tạo thẻ, sửa thẻ (token mới), xác nhận (thực thi ĐÚNG params lưu ở server), huỷ. Mọi lần thử đều vào audit.
// Token ngẫu nhiên, gắn hash(token, action, params, session, user, phiên bản tin). Dùng một lần, hạn tính theo giờ thật.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { z } from "zod";
import type { ActionParams, TChatMessage, TConfirmation, TPlan } from "../../../shared/contract.ts";
import { formatSlot, now, toVnIso } from "../clock.ts";
import { gateListing, viewById } from "../data/repo.ts";
import { db } from "../db.ts";
import { maskPhones } from "../normalize/phone.ts";
import { viewer } from "../state.ts";
import { decide } from "./policy.ts";

type Params = z.infer<typeof ActionParams>;
type Action = TConfirmation["action"];

export const TOKEN_TTL_MS = 15 * 60_000;
const MESSAGE_MAX = 2000;

export class GateError extends Error {
  status: 400 | 404 | 409;
  code: string;
  constructor(status: 400 | 404 | 409, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Row = {
  id: string; session_id: string; user_id: string; action: Action; params: string; token: string; token_hash: string;
  listing_version: string; status: TConfirmation["status"]; slot_options: string; listing_title: string; expires_at: string;
  plan_id: string | null; subtask_id: string | null;
};


function hashOf(token: string, action: string, p: Params, sessionId: string, userId: string, version: string): string {
  return createHash("sha256").update(JSON.stringify([token, action, p.listing_id, p.slot, p.message, sessionId, userId, version])).digest("hex");
}

const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const realExpired = (r: Row) => Date.now() > Date.parse(r.expires_at);

/** Ghi audit. Tham số luôn qua maskPhones. actor là user_id lưu ở server. */
export function audit(action: string, params: unknown, result: string): void {
  db.prepare("INSERT INTO audit (id, at, real_at, actor, action, params, result) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(`a_${randomUUID()}`, toVnIso(), toVnIso(new Date(Date.now())), viewer().user_id, action, maskPhones(JSON.stringify(params ?? {})), result);
}

export function auditLog(): { id: string; at: string; real_at: string; actor: string; action: string; params: unknown; result: string }[] {
  const rows = db.prepare("SELECT id, at, real_at, actor, action, params, result FROM audit ORDER BY seq").all() as
    { id: string; at: string; real_at: string; actor: string; action: string; params: string; result: string }[];
  return rows.map((r) => ({ ...r, params: JSON.parse(r.params) }));
}

function toView(r: Row): TConfirmation {
  return {
    id: r.id, action: r.action, params: JSON.parse(r.params), token: r.token,
    status: r.status === "pending" && realExpired(r) ? "expired" : r.status,
    slot_options: JSON.parse(r.slot_options), listing_title: r.listing_title, expires_at: r.expires_at,
  };
}

const getRow = (id: string) => db.prepare("SELECT * FROM confirmations WHERE id = ?").get(id) as Row | undefined;

export function listConfirmations(sessionId: string): TConfirmation[] {
  return (db.prepare("SELECT * FROM confirmations WHERE session_id = ? ORDER BY created_at, rowid").all(sessionId) as Row[]).map(toView);
}

/** Slot còn đặt được: có trong tin gốc, chưa qua (giờ nghiệp vụ), chưa ai đặt. */
function slotFree(listingId: string, slot: string, gateSlots: string[]): boolean {
  const t = Date.parse(slot);
  if (!gateSlots.some((s) => Date.parse(s) === t) || t <= now().getTime()) return false;
  const booked = db.prepare("SELECT slot FROM bookings WHERE listing_id = ?").all(listingId) as { slot: string }[];
  return !booked.some((b) => Date.parse(b.slot) === t);
}

function issue(): { token: string; expires_at: string } {
  return { token: randomBytes(24).toString("base64url"), expires_at: toVnIso(new Date(Date.now() + TOKEN_TTL_MS)) };
}

/** Kiểm và chuẩn hoá params theo loại hành động. Ném GateError 400/409. */
function cleanParams(action: Action, p: Params, gateSlots: string[]): Params {
  if (action === "book_viewing") {
    if (!p.slot) throw new GateError(400, "missing_slot", "Thẻ đặt lịch cần giờ xem.");
    if (!slotFree(p.listing_id, p.slot, gateSlots)) throw new GateError(409, "slot_taken", "Khung giờ này không còn trống. Chọn khung khác.");
    return { listing_id: p.listing_id, slot: p.slot, message: null };
  }
  const message = maskPhones((p.message ?? "").trim()).slice(0, MESSAGE_MAX);
  if (!message) throw new GateError(400, "missing_message", "Thẻ gửi tin cần nội dung tin nhắn.");
  return { listing_id: p.listing_id, slot: p.slot, message };
}

/** Lập thẻ xác nhận. KHÔNG thực thi. */
export function createConfirmation(input: { sessionId: string; action: Action; params: Params; slotOptions: string[]; planId?: string; subtaskId?: string }): TConfirmation {
  const { sessionId, action } = input;
  if (decide(action) !== "confirm") throw new GateError(409, "policy", "Hành động này không được tạo thẻ.");
  const gate = gateListing(input.params.listing_id);
  if (!gate?.active) throw new GateError(409, "listing_inactive", "Tin không còn hiệu lực.");
  const params = cleanParams(action, input.params, gate.slots);
  const { user_id } = viewer();
  const { token, expires_at } = issue();
  const id = `c_${randomUUID()}`;
  const title = viewById(params.listing_id)?.title ?? params.listing_id;
  db.prepare(`INSERT INTO confirmations (id, session_id, user_id, action, params, token, token_hash, listing_version, status, slot_options,
    listing_title, expires_at, plan_id, subtask_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`)
    .run(id, sessionId, user_id, action, JSON.stringify(params), token, hashOf(token, action, params, sessionId, user_id, gate.version), gate.version,
      JSON.stringify(input.slotOptions), title, expires_at, input.planId ?? null, input.subtaskId ?? null, toVnIso());
  audit(`${action}.create`, { confirmation_id: id, ...params }, "created");
  return toView(getRow(id)!);
}

/** Bước kiểm chung cho sửa / xác nhận / huỷ. */
function loadPending(id: string, sessionId: string, op: string): Row {
  const r = getRow(id);
  if (!r) throw new GateError(404, "not_found", "Không có thẻ xác nhận này.");
  if (r.session_id !== sessionId) throw new GateError(409, "wrong_session", "Thẻ này thuộc phiên khác.");
  if (r.status === "executed") throw new GateError(409, "already_used", "Thẻ này đã được xác nhận rồi.");
  if (r.status === "cancelled") throw new GateError(409, "cancelled", "Thẻ này đã huỷ.");
  if (r.status === "expired" || realExpired(r)) {
    db.prepare("UPDATE confirmations SET status = 'expired' WHERE id = ? AND status = 'pending'").run(id);
    throw new GateError(409, "expired", `Thẻ đã hết hạn, không ${op} được. Bạn yêu cầu lại để tạo thẻ mới.`);
  }
  return r;
}

/** Ghi audit cho cả lần bị từ chối, rồi ném tiếp. */
function audited<T>(action: string, params: unknown, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof GateError) audit(action, params, `rejected:${e.code}`);
    throw e;
  }
}

/** Sửa params trên thẻ: token mới, token cũ chết. Không đổi được căn. */
export function editConfirmation(id: string, sessionId: string, params: Params): TConfirmation {
  const existing = getRow(id);
  const action = existing?.action ?? "unknown";
  return audited(`${action}.edit`, { confirmation_id: id, ...params }, () => {
    const r = loadPending(id, sessionId, "sửa");
    const old = JSON.parse(r.params) as Params;
    if (params.listing_id !== old.listing_id) throw new GateError(400, "listing_changed", "Không đổi căn trên thẻ được. Hãy yêu cầu thẻ mới cho căn khác.");
    const gate = gateListing(old.listing_id);
    if (!gate?.active) throw new GateError(409, "listing_inactive", "Tin không còn hiệu lực.");
    const clean = cleanParams(r.action, params, gate.slots);
    const { token, expires_at } = issue();
    db.prepare("UPDATE confirmations SET params = ?, token = ?, token_hash = ?, listing_version = ?, expires_at = ? WHERE id = ?")
      .run(JSON.stringify(clean), token, hashOf(token, r.action, clean, r.session_id, viewer().user_id, gate.version), gate.version, expires_at, id);
    audit(`${r.action}.edit`, { confirmation_id: id, ...clean }, "edited");
    return toView(getRow(id)!);
  });
}

export function cancelConfirmation(id: string, sessionId: string): TConfirmation {
  const action = getRow(id)?.action ?? "unknown";
  return audited(`${action}.cancel`, { confirmation_id: id }, () => {
    const r = loadPending(id, sessionId, "huỷ");
    db.prepare("UPDATE confirmations SET status = 'cancelled' WHERE id = ?").run(id);
    audit(`${r.action}.cancel`, { confirmation_id: id, ...JSON.parse(r.params) }, "cancelled");
    return toView(getRow(id)!);
  });
}

/**
 * Xác nhận: kiểm token, phiên, hạn, phiên bản tin, tin còn active, slot còn trống, rồi thực thi params LƯU Ở SERVER.
 * Kiểm và thực thi trong cùng một transaction. Params client gửi kèm (nếu có) bị bỏ qua.
 */
export function confirmConfirmation(id: string, sessionId: string, token: string): { confirmation: TConfirmation; message: TChatMessage } {
  const r0 = getRow(id);
  const action = r0?.action ?? "unknown";
  const stored = r0 ? (JSON.parse(r0.params) as Params) : {};
  return audited(`${action}.confirm`, { confirmation_id: id, ...stored }, () => {
    loadPending(id, sessionId, "xác nhận"); // hết hạn thì đánh dấu expired ngoài transaction
    const result = db.transaction(() => {
      const r = loadPending(id, sessionId, "xác nhận");
      const p = JSON.parse(r.params) as Params;
      const gate = gateListing(p.listing_id);
      if (!gate) throw new GateError(409, "listing_gone", "Tin không còn trong dữ liệu.");
      if (gate.version !== r.listing_version) throw new GateError(409, "listing_reloaded", "Tin vừa được nạp lại và có thay đổi. Bạn yêu cầu lại để tạo thẻ mới.");
      if (!gate.active) throw new GateError(409, "listing_inactive", "Tin không còn hiệu lực.");
      if (!sameHash(hashOf(token, r.action, p, sessionId, viewer().user_id, gate.version), r.token_hash)) {
        throw new GateError(409, "invalid_token", "Mã xác nhận không đúng hoặc đã cũ (thẻ vừa được sửa). Bấm xác nhận trên thẻ mới nhất.");
      }
      if (r.action === "book_viewing") {
        if (!p.slot || !slotFree(p.listing_id, p.slot, gate.slots)) throw new GateError(409, "slot_taken", "Khung giờ này vừa có người đặt hoặc đã qua. Chọn khung khác trên thẻ.");
        db.prepare("INSERT INTO bookings (id, listing_id, slot, user_id, created_at) VALUES (?, ?, ?, ?, ?)")
          .run(`b_${randomUUID()}`, p.listing_id, p.slot, r.user_id, toVnIso());
      } else {
        db.prepare("INSERT INTO sent_messages (id, listing_id, user_id, message, created_at) VALUES (?, ?, ?, ?, ?)")
          .run(`sm_${randomUUID()}`, p.listing_id, r.user_id, p.message ?? "", toVnIso());
      }
      db.prepare("UPDATE confirmations SET status = 'executed' WHERE id = ?").run(id);
      markPlanDone(r);
      return { r, p };
    })();
    audit(`${action}.confirm`, { confirmation_id: id, ...result.p }, "executed");
    const { r, p } = result;
    const text = r.action === "book_viewing"
      ? `Đã đặt lịch xem ${p.listing_id} · ${r.listing_title} lúc ${formatSlot(p.slot!)}.`
      : `Đã gửi tin cho chủ nhà ${p.listing_id} · ${r.listing_title}.`;
    const message: TChatMessage = {
      id: `m_${randomUUID()}`, role: "assistant", text: maskPhones(text), assumptions: [], question: null, quick_replies: [],
      listings: [], confirmation_ids: [id], plan_id: r.plan_id, mode: "code", created_at: toVnIso(),
    };
    db.prepare("INSERT INTO messages (session_id, data) VALUES (?, ?)").run(sessionId, JSON.stringify(message));
    return { confirmation: toView(getRow(id)!), message };
  });
}

/** Nhiệm vụ con cam kết trong kế hoạch đang lưu: chỉ cổng xác nhận được chuyển sang done. */
function markPlanDone(r: Row): void {
  if (!r.plan_id || !r.subtask_id) return;
  const row = db.prepare("SELECT plan FROM sessions WHERE session_id = ?").get(r.session_id) as { plan: string | null } | undefined;
  if (!row?.plan) return;
  const plan = JSON.parse(row.plan) as TPlan;
  if (plan.id !== r.plan_id) return;
  const t = plan.subtasks.find((s) => s.id === r.subtask_id);
  if (!t) return;
  t.status = "done";
  t.error = null;
  db.prepare("UPDATE sessions SET plan = ? WHERE session_id = ?").run(JSON.stringify(plan), r.session_id);
}

