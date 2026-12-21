// Search Brief theo user, bền qua phiên. Chỉ module này ghi Brief.
import type { z } from "zod";
import { BriefKey, SearchBrief, type TSearchBrief } from "../../../shared/contract.ts";
import { daysBetween, toVnIso, vnDate, vnDateOf } from "../clock.ts";
import { db } from "../db.ts";

export type Key = z.infer<typeof BriefKey>;
export const KEYS = BriefKey.options;
type Source = TSearchBrief[Key]["source"];

export type BriefUpdate = {
  key: Key;
  value: unknown;
  op: "set" | "change" | "remove";
  certainty: "explicit" | "implied";
  source: Source;
  source_ref: string | null;
};

export function emptyBrief(): TSearchBrief {
  const c = () => ({ value: null, status: "missing" as const, source: "none" as const, source_ref: null, updated_at: null, confirmed_at: null, conflict: null });
  return Object.fromEntries(KEYS.map((k) => [k, c()])) as TSearchBrief;
}

/** confirmed thành stale khi view_date đã qua hoặc chốt quá 30 ngày. Tính lúc đọc, không lưu. */
function withStale(b: TSearchBrief): TSearchBrief {
  const today = vnDate();
  const out = structuredClone(b);
  for (const k of KEYS) {
    const c = out[k];
    if (c.status !== "confirmed") continue;
    const passed = k === "view_date" && typeof c.value === "string" && c.value < today;
    const old = c.confirmed_at !== null && daysBetween(vnDateOf(c.confirmed_at), today) > 30;
    if (passed || old) c.status = "stale";
  }
  return out;
}

export function loadBrief(userId: string): TSearchBrief {
  const row = db.prepare("SELECT brief FROM users WHERE user_id = ?").get(userId) as { brief: string | null } | undefined;
  const parsed = row?.brief ? SearchBrief.safeParse(JSON.parse(row.brief)) : null;
  return withStale(parsed?.success ? parsed.data : emptyBrief());
}

export function saveBrief(userId: string, b: TSearchBrief): void {
  // stale chỉ sinh ra từ confirmed, nên lưu lại là confirmed
  const store = structuredClone(b);
  for (const k of KEYS) if (store[k].status === "stale") store[k].status = "confirmed";
  db.prepare("INSERT INTO users (user_id, brief) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET brief = excluded.brief")
    .run(userId, JSON.stringify(store));
}

export function getLastChecked(userId: string): string | null {
  const row = db.prepare("SELECT last_checked_at FROM users WHERE user_id = ?").get(userId) as { last_checked_at: string | null } | undefined;
  return row?.last_checked_at ?? null;
}

export function setLastChecked(userId: string, iso: string): void {
  db.prepare("INSERT INTO users (user_id, last_checked_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET last_checked_at = excluded.last_checked_at")
    .run(userId, iso);
}

const same = (a: unknown, b: unknown) => {
  const norm = (v: unknown) => (Array.isArray(v) ? [...v].map(String).sort() : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};

export type ApplyResult = { brief: TSearchBrief; conflicts: Key[]; changed: Key[]; kept: Key[]; replaced: { key: Key; from: unknown }[] };

/**
 * Áp các giá trị đã chuẩn hoá vào Brief.
 * - inferred không bao giờ tự thành confirmed, và không ghi đè confirmed.
 * - explicit khác giá trị confirmed: op=change thì cập nhật; op=set thì ghi conflict, giữ giá trị cũ.
 * - MỘT câu mâu thuẫn với từ 2 tiêu chí đã chốt trở lên: coi là yêu cầu tìm mới, dùng giá trị mới và trả
 *   về `replaced` (kèm giá trị cũ) để câu trả lời nói rõ đã đổi gì. Một mâu thuẫn đơn lẻ vẫn phải hỏi.
 */
export function applyUpdates(input: TSearchBrief, updates: BriefUpdate[]): ApplyResult {
  const b = structuredClone(input);
  const res: ApplyResult = { brief: b, conflicts: [], changed: [], kept: [], replaced: [] };
  const at = toVnIso();
  const clash = (u: BriefUpdate) => u.op === "set" && u.certainty !== "implied" && b[u.key].status === "confirmed" && !same(b[u.key].value, u.value);
  const newRequest = new Set(updates.filter(clash).map((u) => u.key)).size >= 2;
  for (const u of updates) {
    const c = b[u.key];
    if (u.op === "remove") {
      Object.assign(c, { value: null, status: "missing", source: u.source, source_ref: u.source_ref, updated_at: at, confirmed_at: null, conflict: null });
      res.changed.push(u.key);
      continue;
    }
    const confirmed = c.status === "confirmed";
    if (u.certainty === "implied") {
      // "tầm 15 triệu" đứng một mình không ghi đè giá trị đã chốt; nhưng "đổi sang tầm 15 triệu" (op=change) thì đổi, để là suy ra
      if (confirmed && u.op !== "change") {
        if (!same(c.value, u.value)) res.kept.push(u.key);
        continue;
      }
      Object.assign(c, { value: u.value, status: "inferred", source: u.source, source_ref: u.source_ref, updated_at: at, confirmed_at: null, conflict: null });
      res.changed.push(u.key);
      continue;
    }
    if (confirmed && same(c.value, u.value)) {
      Object.assign(c, { confirmed_at: at, updated_at: at, conflict: null });
      continue;
    }
    if (confirmed && u.op === "set" && newRequest) {
      res.replaced.push({ key: u.key, from: c.value });
    } else if (confirmed && u.op === "set") {
      c.conflict = { value: u.value as never, source_ref: u.source_ref ?? "", detected_at: at };
      res.conflicts.push(u.key);
      continue;
    }
    Object.assign(c, { value: u.value, status: "confirmed", source: u.source, source_ref: u.source_ref, updated_at: at, confirmed_at: at, conflict: null });
    res.changed.push(u.key);
  }
  return res;
}

/** Người dùng sửa trên màn Brief hoặc bấm nhanh: confirmed, xoá conflict. */
export function editKey(b: TSearchBrief, key: Key, value: unknown, source: "user_edit" | "quick_reply", ref: string | null = null): TSearchBrief {
  const out = structuredClone(b);
  const at = toVnIso();
  Object.assign(out[key], { value, status: "confirmed", source, source_ref: ref, updated_at: at, confirmed_at: at, conflict: null });
  return out;
}

/** "Đúng rồi" cho giá trị inferred */
export function confirmKey(b: TSearchBrief, key: Key, ref: string | null = null): TSearchBrief {
  return b[key].value === null ? b : editKey(b, key, b[key].value, "quick_reply", ref);
}

export function removeKey(b: TSearchBrief, key: Key): TSearchBrief {
  const out = structuredClone(b);
  Object.assign(out[key], { value: null, status: "missing", source: "user_edit", source_ref: null, updated_at: toVnIso(), confirmed_at: null, conflict: null });
  return out;
}

/** Giá trị dùng để tìm: confirmed, inferred và stale đều dùng; missing thì bỏ. */
export function usable<K extends Key>(b: TSearchBrief, key: K): TSearchBrief[K]["value"] {
  return b[key].status === "missing" ? null : b[key].value;
}
