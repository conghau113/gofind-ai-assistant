// Tầng phiên: tin chat, danh sách tin vừa hiển thị, kế hoạch đang chạy.
import type { TChatMessage, TPlan, TUnderstanding } from "../../../shared/contract.ts";
import { viewById } from "../data/repo.ts";
import { db } from "../db.ts";

/** Ngữ cảnh để chạy tiếp kế hoạch đang chờ người dùng (chọn giờ, chọn căn). */
export type Pending = {
  understanding: TUnderstanding;
  request: string;
  plan_id: string;
  version: number;
  chosen: { slot?: string; listing_id?: string; time?: string; dates?: string[] | null };
};

export function saveMessage(sessionId: string, m: TChatMessage): void {
  db.prepare("INSERT INTO messages (session_id, data) VALUES (?, ?)").run(sessionId, JSON.stringify(m));
}

/** Tin chat của phiên. Tin đăng trong tin chat được lấy lại qua repo để che theo vai HIỆN TẠI. */
export function messages(sessionId: string): TChatMessage[] {
  const rows = db.prepare("SELECT data FROM messages WHERE session_id = ? ORDER BY seq").all(sessionId) as { data: string }[];
  return rows.map((r) => {
    const m = JSON.parse(r.data) as TChatMessage;
    m.listings = m.listings.flatMap((l) => {
      const fresh = viewById(l.id, { landmarkId: l.distance?.place_id ?? null });
      return fresh ? [{ ...fresh, match_notes: l.match_notes }] : [];
    });
    return m;
  });
}

type Row = { last_results: string | null; plan: string | null; plan_ctx: string | null };

export function sessionState(sessionId: string): { lastResults: string[]; plan: TPlan | null; pending: Pending | null } {
  const r = db.prepare("SELECT last_results, plan, plan_ctx FROM sessions WHERE session_id = ?").get(sessionId) as Row | undefined;
  return {
    lastResults: r?.last_results ? JSON.parse(r.last_results) : [],
    plan: r?.plan ? JSON.parse(r.plan) : null,
    pending: r?.plan_ctx ? JSON.parse(r.plan_ctx) : null,
  };
}

export function savePlan(sessionId: string, plan: TPlan, pending: Pending | null): void {
  db.prepare("UPDATE sessions SET plan = ?, plan_ctx = ? WHERE session_id = ?").run(JSON.stringify(plan), pending ? JSON.stringify(pending) : null, sessionId);
}

export function saveLastResults(sessionId: string, ids: string[]): void {
  db.prepare("UPDATE sessions SET last_results = ? WHERE session_id = ?").run(JSON.stringify(ids), sessionId);
}
