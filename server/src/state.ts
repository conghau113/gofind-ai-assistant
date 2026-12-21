// Trạng thái phía server: vai, user_id, mã nhiệm vụ, phiên hiện tại, giờ đặt tay.
// Vai và user_id CHỈ đọc từ đây; mọi vai/user_id client gửi kèm đều bị bỏ qua.
import { randomUUID } from "node:crypto";
import { getOffset, setOffset, toVnIso } from "./clock.ts";
import { db, kvGet, kvSet } from "./db.ts";

export type Role = "guest" | "renter" | "owner";
export type Viewer = { role: Role; user_id: string };

export const RENTER_ID = "renter-1";
export const GUEST_ID = "guest";

export function viewer(): Viewer {
  const role = (kvGet("role") as Role | null) ?? "renter";
  const user_id = kvGet("user_id") ?? (role === "guest" ? GUEST_ID : RENTER_ID);
  return { role, user_id };
}

/** Gọi sau khi route đã kiểm owner_id có trong dữ liệu. */
export function setViewer(role: Role, ownerId?: string): Viewer {
  kvSet("role", role);
  kvSet("user_id", role === "owner" ? ownerId! : role === "guest" ? GUEST_ID : RENTER_ID);
  return viewer();
}

export function taskId(): string {
  return kvGet("task_id") ?? "";
}

export function setTaskId(id: string): void {
  kvSet("task_id", id);
}

export function newSession(): string {
  const id = `s_${randomUUID()}`;
  db.prepare("INSERT INTO sessions (session_id, created_at) VALUES (?, ?)").run(id, toVnIso());
  kvSet("session_id", id);
  return id;
}

/** session_id client gửi nếu có thật, ngược lại phiên hiện tại (tạo mới nếu chưa có). */
export function resolveSession(id?: string | null): string {
  if (id && db.prepare("SELECT 1 FROM sessions WHERE session_id = ?").get(id)) return id;
  const cur = kvGet("session_id");
  if (cur && db.prepare("SELECT 1 FROM sessions WHERE session_id = ?").get(cur)) return cur;
  return newSession();
}

export function saveClock(): void {
  const o = getOffset();
  kvSet("clock_offset", o === null ? null : String(o));
}

export function loadClock(): void {
  const v = kvGet("clock_offset");
  setOffset(v === null ? null : Number(v));
}
