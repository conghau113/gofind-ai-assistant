// Gọi API backend. Lỗi luôn theo ApiError của contract → ném ApiFail có message tiếng Việt.
import type { TAppState, TChatMessage, TConfirmation, TEvalLog, TSearchBrief } from "../../../shared/contract.ts";

export class ApiFail extends Error {}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFail("Không kết nối được máy chủ.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiFail(data?.error?.message ?? `Máy chủ trả lỗi ${res.status}.`);
  return data as T;
}

// session_id không phải bí mật: giữ ở localStorage để tải lại trang vẫn đúng phiên.
const SID = "gofind_session_id";
export const sessionId = () => localStorage.getItem(SID) ?? "";
const setSessionId = (id: string) => localStorage.setItem(SID, id);

export type QR = TAppState["messages"][number]["quick_replies"][number];
export type Owner = { owner_id: string; name: string };
export type Place = { id: string; name: string; aliases: string[] };
export type ImportResult = { listings: number; places: number; duplicates: number; skipped: { index: number; id: string; reason: string }[] };
export type AuditRow = { id: string; at: string; real_at: string; actor: string; action: string; params: unknown; result: string };
export type Agg = Record<string, { calls: number; input_tokens: number; output_tokens: number }>;
// /api/logs trả EvalLog của đề, thêm turns / by_agent / by_turn cho mỗi nhiệm vụ
export type LogTask = TEvalLog["tasks"][number] & {
  turns: { turn: number; duration_ms: number; plan_id: string | null; plan_version: number | null; tokens: number }[];
  by_agent: Agg; by_turn: Agg;
};
export type Logs = Omit<TEvalLog, "tasks"> & { tasks: LogTask[] };

export const api = {
  async state(): Promise<TAppState> {
    const s = await call<TAppState>("GET", `/api/state?session_id=${encodeURIComponent(sessionId())}`);
    setSessionId(s.session_id);
    return s;
  },
  chat: (body: { message: string } | { quick_reply: QR }) =>
    call<TAppState>("POST", "/api/chat", { session_id: sessionId(), ...body }),
  editBrief: (key: string, value: unknown) =>
    call<TSearchBrief>("PATCH", `/api/brief/${key}`, { value, session_id: sessionId() }),
  removeBrief: (key: string) =>
    call<TSearchBrief>("DELETE", `/api/brief/${key}?session_id=${encodeURIComponent(sessionId())}`),
  owners: () => call<Owner[]>("GET", "/api/owners"),
  places: () => call<Place[]>("GET", "/api/places"),
  editConfirmation: (id: string, params: TConfirmation["params"]) =>
    call<TConfirmation>("PATCH", `/api/confirmations/${id}`, { params, session_id: sessionId() }),
  confirm: (id: string, token: string) =>
    call<{ confirmation: TConfirmation; message: TChatMessage }>("POST", `/api/confirmations/${id}/confirm`, { token, session_id: sessionId() }),
  cancelConfirmation: (id: string) => call<TConfirmation>("POST", `/api/confirmations/${id}/cancel`, { session_id: sessionId() }),
  async newSession() {
    setSessionId((await call<{ session_id: string }>("POST", "/api/admin/session")).session_id);
  },
  async reset() {
    setSessionId((await call<{ session_id: string }>("POST", "/api/admin/reset")).session_id);
  },
  setRole: (role: string, user_id?: string) => call<TAppState>("PUT", "/api/admin/role", { role, user_id }),
  setClock: (now: string | null) => call<{ now: string }>("PUT", "/api/admin/clock", { now }),
  setTask: (task_id: string) => call<{ task_id: string }>("PUT", "/api/admin/task", { task_id }),
  saveModel: (body: { base_url: string; model: string; api_key?: string }) => call<TAppState["settings"]>("PUT", "/api/settings/model", body),
  clearModelKey: () => call<TAppState["settings"]>("DELETE", "/api/settings/model"),
  importData: (mode: "append" | "replace", data: unknown) => call<ImportResult>("POST", "/api/admin/import", { mode, data }),
  logs: () => call<Logs>("GET", "/api/logs"),
  clearLogs: () => call<{ ok: true }>("DELETE", "/api/logs"),
  audit: () => call<AuditRow[]>("GET", "/api/audit"),
  testModel: () => call<{ ok: boolean; message: string; latency_ms: number }>("POST", "/api/settings/model/test"),
};
