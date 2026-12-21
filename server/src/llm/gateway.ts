// Điểm DUY NHẤT gọi model (OpenAI Chat Completions tương thích). Không file nào khác được gọi fetch tới model.
// - Cấu hình (kể cả API Key) chỉ nằm trong biến của module này: không DB, không file, không log, không lỗi trả về.
// - Mọi lần gọi (kể cả lỗi, retry, kiểm tra kết nối) đều ghi một CallLog. Không ghi body hay header.
// - Lỗi provider không bao giờ được chép nguyên văn ra ngoài: chỉ trả câu tiếng Việt do code soạn.
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { toVnIso } from "../clock.ts";
import { db, kvGet, kvSet } from "../db.ts";
import { maskPhones } from "../normalize/phone.ts";
import { taskId } from "../state.ts";

type Settings = { base_url: string; model: string; api_key: string | null };
let settings: Settings | null = null;
/** Tham số provider đã từ chối (400), nhớ theo base_url + model. Chỉ RAM. */
const quirks = new Map<string, Set<string>>();

export const TURN_MAX_CALLS = 3;
const MAX_BODY = 1_000_000;
let backoffMs = [600, 1800];
/** Chỉ cho test: rút ngắn thời gian chờ giữa các lần retry. */
export function setBackoffForTest(ms: number[]): void {
  backoffMs = ms;
}

db.exec(`
CREATE TABLE IF NOT EXISTS call_logs (seq INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS turn_logs (seq INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, turn INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL, plan TEXT, at TEXT NOT NULL);
`);

// ---------- Cấu hình ----------

export type SettingsView = { base_url: string | null; model: string | null; key_masked: string | null; mode: "mock" | "llm" };

const maskKey = (k: string) => (k.length >= 12 ? `${k.slice(0, 3)}…${k.slice(-4)}` : "••••");

export function settingsView(): SettingsView {
  return {
    base_url: settings?.base_url ?? null, model: settings?.model ?? null,
    key_masked: settings?.api_key ? maskKey(settings.api_key) : null, mode: ready() ? "llm" : "mock",
  };
}

export const ready = () => !!(settings && settings.api_key);

const META_HOSTS = new Set(["metadata.google.internal", "metadata", "metadata.azure.com", "instance-data", "instance-data.ec2.internal"]);

/** Địa chỉ metadata cloud và link-local: không bao giờ gửi khoá tới đó. */
function blockedAddress(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (META_HOSTS.has(h)) return true;
  if (/^169\.254\./.test(h) || h === "100.100.100.200" || h === "192.0.0.192") return true; // AWS/GCP/Azure, Alibaba, Oracle
  if (/^fe[89ab][0-9a-f]:/.test(h) || h === "fd00:ec2::254") return true;               // IPv6 link-local, AWS IPv6
  if (/^::ffff:(a9fe:|169\.254\.)/.test(h)) return true;                                   // IPv4-mapped 169.254.x.x
  return false;
}

/** null nếu base_url dùng được; ngược lại là lý do (tiếng Việt, không lặp lại URL). */
export function checkBaseUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Base URL không hợp lệ.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Base URL chỉ được dùng http hoặc https.";
  if (u.username || u.password) return "Base URL không được chứa tên đăng nhập hay mật khẩu.";
  if (u.search || u.hash) return "Base URL không được có query hay #.";
  if (blockedAddress(u.hostname)) return "Không được dùng địa chỉ metadata của cloud hay địa chỉ link-local.";
  return null;
}

/** Lưu cấu hình. Bỏ trống khoá: giữ khoá cũ CHỈ KHI base_url không đổi; đổi base_url thì xoá khoá. */
export function saveSettings(body: { base_url: string; model: string; api_key?: string }): SettingsView {
  const base = body.base_url.trim().replace(/\/+$/, "");
  const sameUrl = settings?.base_url === base;
  const key = body.api_key?.trim() || (sameUrl ? settings!.api_key : null);
  if (!sameUrl || settings?.model !== body.model.trim()) quirks.clear();
  settings = { base_url: base, model: body.model.trim(), api_key: key || null };
  return settingsView();
}

export function clearKey(): SettingsView {
  if (settings) settings = { ...settings, api_key: null };
  return settingsView();
}

/** Chỉ cho test: xoá toàn bộ cấu hình. */
export function resetSettingsForTest(): void {
  settings = null;
  quirks.clear();
}

const host = () => {
  try {
    return settings ? new URL(settings.base_url).host : "";
  } catch {
    return "";
  }
};

// ---------- CallLog ----------

export type CallLogRow = {
  call_id: string; turn: number; agent: string; subtask_id: string | null; purpose: string;
  input_tokens: number; cached_input_tokens: number; output_tokens: number; usage_source: "provider" | "estimated";
  retry_of: string | null; latency_ms: number; status: "ok" | "http_error" | "network_error" | "invalid_output"; http_status: number | null;
  // trường thêm (đề cho phép thêm, không bớt)
  task_id: string; model: string; provider_host: string; at: string; note: string | null;
};

export const currentTask = () => taskId() || "unassigned";

function saveCall(row: CallLogRow): void {
  db.prepare("INSERT INTO call_logs (task_id, data) VALUES (?, ?)").run(row.task_id, JSON.stringify(row));
}

/** Số thứ tự lượt chat trong nhiệm vụ hiện tại (bắt đầu từ 1). */
export function nextTurn(): number {
  const r = db.prepare("SELECT MAX(turn) AS m FROM turn_logs WHERE task_id = ?").get(currentTask()) as { m: number | null };
  return (r.m ?? 0) + 1;
}

export function recordTurn(turn: number, durationMs: number, plan: unknown): void {
  db.prepare("INSERT INTO turn_logs (task_id, turn, duration_ms, plan, at) VALUES (?, ?, ?, ?, ?)")
    .run(currentTask(), turn, Math.round(durationMs), plan ? JSON.stringify(plan) : null, toVnIso());
}

export function allCalls(): CallLogRow[] {
  return (db.prepare("SELECT data FROM call_logs ORDER BY seq").all() as { data: string }[]).map((r) => JSON.parse(r.data));
}

export function allTurns(): { task_id: string; turn: number; duration_ms: number; plan: unknown }[] {
  return (db.prepare("SELECT task_id, turn, duration_ms, plan FROM turn_logs ORDER BY seq").all() as { task_id: string; turn: number; duration_ms: number; plan: string | null }[])
    .map((r) => ({ ...r, plan: r.plan ? JSON.parse(r.plan) : null }));
}

export function runId(): string {
  let id = kvGet("run_id");
  if (!id) {
    id = `${toVnIso().slice(0, 10)}-${randomUUID().slice(0, 6)}`;
    kvSet("run_id", id);
  }
  return id;
}

export function clearLogs(): void {
  db.prepare("DELETE FROM call_logs").run();
  db.prepare("DELETE FROM turn_logs").run();
  kvSet("run_id", null);
}

export const providerInfo = () => ({ model: settings?.model ?? "", provider_host: host() });

// ---------- Gọi model ----------

/** Đếm lần gọi và token. `turn` dùng chung cả lượt (trần 3 lần); phần còn lại là ngân sách của một nhiệm vụ con. */
export type TurnMeter = { calls: number; deadline: number };
export type Meter = { turn: TurnMeter; calls: number; maxCalls: number; tokens: number; tokenBudget: number };
export const newTurnMeter = (ms = 30000): TurnMeter => ({ calls: 0, deadline: Date.now() + ms });
export const subMeter = (turn: TurnMeter, budget: { input_tokens: number; output_tokens: number; model_calls: number }): Meter =>
  ({ turn, calls: 0, maxCalls: budget.model_calls, tokens: 0, tokenBudget: budget.input_tokens + budget.output_tokens });

export type Validate<T> = (obj: unknown) => { ok: true; value: T } | { ok: false; hint: string };

export type CallSpec<T> = {
  purpose: string; agent: string; subtaskId: string | null; turn: number;
  system: string; user: string; maxTokens: number; timeoutMs: number;
  json: boolean;          // cần đầu ra JSON
  validate: Validate<T>;
  meter: Meter;
  /** Chỉ cho kiểm tra kết nối (prompt "ping", không có dữ liệu người dùng): kèm lý do provider đã làm sạch. */
  showProviderError?: boolean;
};

export type CallResult<T> =
  | { ok: true; value: T; tokens: number; latency_ms: number }
  | { ok: false; reason: "not_configured" | "budget" | "http" | "network" | "invalid_output"; message: string; tokens: number; latency_ms: number; detail?: string };

const estimate = (s: string) => Math.ceil(s.length / 3);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Once = {
  status: CallLogRow["status"]; http: number | null; content: string | null; errText: string; latency: number;
  usage: { in: number; cached: number; out: number } | null;
};

async function once(system: string, user: string, maxTokens: number, timeoutMs: number, json: boolean): Promise<Once> {
  const s = settings!;
  const q = quirks.get(`${s.base_url}|${s.model}`) ?? new Set<string>();
  const body: Record<string, unknown> = { model: s.model, messages: [{ role: "system", content: system }, { role: "user", content: user }], stream: false };
  if (!q.has("no_temperature")) body.temperature = 0;
  if (q.has("use_max_completion_tokens")) body.max_completion_tokens = maxTokens;
  else if (!q.has("no_max_tokens")) body.max_tokens = maxTokens;
  if (json && !q.has("no_response_format")) body.response_format = { type: "json_object" };
  const t0 = Date.now();
  try {
    const u = new URL(s.base_url);
    // tên miền trỏ về địa chỉ metadata (DNS) cũng bị chặn
    if (!isIP(u.hostname.replace(/^\[|\]$/g, ""))) {
      const addrs = await lookup(u.hostname, { all: true }).catch(() => []);
      if (addrs.some((a) => blockedAddress(a.address))) return { status: "network_error", http: null, content: null, errText: "blocked", latency: Date.now() - t0, usage: null };
    }
    const res = await fetch(`${s.base_url}/chat/completions`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", authorization: `Bearer ${s.api_key}` },
      body: JSON.stringify(body),
    });
    const text = (await res.text()).slice(0, MAX_BODY);
    const latency = Date.now() - t0;
    if (!res.ok) return { status: "http_error", http: res.status, content: null, errText: text, latency, usage: null };
    let data: { choices?: { message?: { content?: unknown } }[]; usage?: Record<string, unknown> };
    try {
      data = JSON.parse(text);
    } catch {
      return { status: "invalid_output", http: res.status, content: null, errText: "", latency, usage: null };
    }
    const content = data.choices?.[0]?.message?.content;
    const u2 = data.usage;
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x) : null);
    const pin = num(u2?.prompt_tokens), pout = num(u2?.completion_tokens);
    const cached = num((u2?.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens) ?? 0;
    return {
      status: typeof content === "string" ? "ok" : "invalid_output", http: res.status,
      content: typeof content === "string" ? content : null, errText: "", latency,
      usage: pin !== null && pout !== null ? { in: pin, cached, out: pout } : null,
    };
  } catch {
    // lỗi mạng, timeout, hoặc provider trả redirect (redirect: "error"): không chép nội dung lỗi
    return { status: "network_error", http: null, content: null, errText: "", latency: Date.now() - t0, usage: null };
  }
}

/** Provider trả 400: đoán tham số nó không nhận, để bỏ đi và thử lại. Không đoán được thì null. */
function paramToDrop(errText: string, q: Set<string>, json: boolean): string | null {
  const t = errText.toLowerCase();
  if (t.includes("max_completion_tokens") && !q.has("use_max_completion_tokens")) return "use_max_completion_tokens";
  if (t.includes("max_tokens") && !q.has("no_max_tokens") && !q.has("use_max_completion_tokens")) return "no_max_tokens";
  if (t.includes("temperature") && !q.has("no_temperature")) return "no_temperature";
  if (json && !q.has("no_response_format")) return "no_response_format"; // nghi phạm thường gặp nhất
  return null;
}

/** Lấy object JSON từ nội dung model (bỏ ```json nếu có). */
export function extractJson(content: string): unknown {
  const s = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(s);
  } catch {
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(s.slice(a, b + 1));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

/** Lý do lỗi provider để hiện cho người cài đặt: chỉ lấy error.message (dạng object hoặc mảng như Gemini),
 * che khoá, mọi chuỗi dài giống khoá/token và SĐT, cắt 300 ký tự. Không đọc được thì "". */
export function providerDetail(errText: string): string {
  let data: unknown;
  try {
    data = JSON.parse(errText);
  } catch {
    return "";
  }
  const first = Array.isArray(data) ? data[0] : data;
  const msg = (first as { error?: { message?: unknown } } | null)?.error?.message;
  if (typeof msg !== "string") return "";
  let t = msg;
  const key = settings?.api_key;
  if (key) t = t.split(key).join("***");
  // chuỗi chữ+số liền ≥ 16 ký tự trông như khoá/token (tên model như "gemini-3.5-flash-lite" có gạch nên không dính)
  t = t.replace(/[A-Za-z0-9_]{16,}/g, (w) => (/\d/.test(w) && /[A-Za-z]/.test(w) ? "***" : w));
  t = maskPhones(t).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > 300 ? t.slice(0, 300) + "…" : t;
}

/** Câu báo lỗi cho người dùng theo mã HTTP. Không bao giờ chép nội dung lỗi provider. */
export function httpMessage(code: number | null): string {
  if (code === null) return "không kết nối được tới model (mạng, quá thời gian, hoặc provider chuyển hướng)";
  if (code === 401 || code === 403) return `model trả lỗi HTTP ${code}: khoá không đúng hoặc không có quyền`;
  if (code === 404) return "model trả lỗi HTTP 404: sai base URL hoặc tên model";
  if (code === 429) return "model trả lỗi HTTP 429: đang bị giới hạn tần suất";
  if (code >= 500) return `model trả lỗi HTTP ${code}: provider đang lỗi`;
  return `model trả lỗi HTTP ${code}`;
}

export async function callModel<T>(spec: CallSpec<T>): Promise<CallResult<T>> {
  const m = spec.meter;
  let tokens = 0, latency = 0, retryOf: string | null = null;
  let jsonRetried = false, rateRetries = 0, paramRetries = 0;
  let user = maskPhones(spec.user); // phòng hờ: model không bao giờ nhận số đầy đủ
  const fail = (reason: Exclude<CallResult<T>, { ok: true }>["reason"], message: string): CallResult<T> => ({ ok: false, reason, message, tokens, latency_ms: latency });
  const withDetail = (f: CallResult<T>, errText: string): CallResult<T> => {
    if (f.ok || !spec.showProviderError) return f;
    const d = providerDetail(errText);
    return d ? { ...f, detail: d } : f;
  };
  if (!ready()) return fail("not_configured", "chưa cấu hình model");

  for (;;) {
    if (m.turn.calls >= TURN_MAX_CALLS || m.calls >= m.maxCalls) return fail("budget", "đã tới trần số lần gọi model");
    if (retryOf && (tokens >= 0.8 * m.tokenBudget || Date.now() >= m.turn.deadline)) return fail("budget", "sắp vượt ngân sách token hoặc thời gian nên không gọi lại");
    m.turn.calls++;
    m.calls++;
    const r = await once(spec.system, user, spec.maxTokens, spec.timeoutMs, spec.json);
    latency += r.latency;
    const inEst = estimate(spec.system + user);
    const row: CallLogRow = {
      call_id: `c_${randomUUID().slice(0, 12)}`, turn: spec.turn, agent: spec.agent, subtask_id: spec.subtaskId, purpose: spec.purpose,
      input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, usage_source: "estimated",
      retry_of: retryOf, latency_ms: r.latency, status: r.status, http_status: r.http,
      task_id: currentTask(), ...providerInfo(), at: toVnIso(), note: null,
    };
    if (r.usage) {
      Object.assign(row, { input_tokens: r.usage.in, cached_input_tokens: r.usage.cached, output_tokens: r.usage.out, usage_source: "provider" });
    } else if (r.http !== null && r.http < 400) {
      // provider trả lời nhưng không có usage: ước lượng ~3 ký tự/token
      Object.assign(row, { input_tokens: inEst, output_tokens: estimate(r.content ?? "") });
    } else {
      row.note = "không có usage (lỗi trước khi model xử lý), ghi 0";
    }

    let value: T | undefined;
    let hint = "";
    if (r.status === "ok") {
      const obj = spec.json ? extractJson(r.content!) : r.content;
      const v = spec.validate(obj);
      if (v.ok) value = v.value;
      else {
        row.status = "invalid_output";
        hint = v.hint;
      }
    }
    saveCall(row);
    tokens += row.input_tokens + row.output_tokens;
    m.tokens += row.input_tokens + row.output_tokens;
    if (value !== undefined) return { ok: true, value, tokens, latency_ms: latency };
    retryOf = row.call_id;

    if (row.status === "invalid_output") {
      if (jsonRetried) return fail("invalid_output", "model trả JSON sai khung hai lần");
      jsonRetried = true;
      user = `${maskPhones(spec.user)}\n\nLần trước bạn trả sai khung (${hint.slice(0, 120)}). Chỉ trả đúng một object JSON theo khung.`;
      continue;
    }
    if (r.status === "http_error" && (r.http === 429 || r.http === 503)) {
      if (rateRetries >= backoffMs.length) return withDetail(fail("http", httpMessage(r.http)), r.errText);
      await sleep(backoffMs[rateRetries++]);
      continue;
    }
    if (r.status === "http_error" && r.http === 400 && paramRetries < 3) {
      const key = `${settings!.base_url}|${settings!.model}`;
      const q = quirks.get(key) ?? new Set<string>();
      const p = paramToDrop(r.errText, q, spec.json);
      if (p) {
        q.add(p);
        quirks.set(key, q);
        paramRetries++;
        continue;
      }
    }
    return withDetail(fail(r.status === "network_error" ? "network" : "http", httpMessage(r.http)), r.errText);
  }
}

/** Kiểm tra kết nối: một lần gọi nhỏ, CŨNG ghi CallLog (turn 0). */
export async function testConnection(): Promise<{ ok: boolean; message: string; latency_ms: number }> {
  if (!settings) return { ok: false, message: "Chưa nhập base URL và model.", latency_ms: 0 };
  if (!settings.api_key) return { ok: false, message: "Chưa nhập API Key.", latency_ms: 0 };
  const meter = subMeter(newTurnMeter(20000), { input_tokens: 300, output_tokens: 150, model_calls: 3 });
  const r = await callModel({
    purpose: "connection_test", agent: "gateway", subtaskId: null, turn: 0,
    system: "Trả lời đúng JSON {\"ok\":true}.", user: "ping", maxTokens: 20, timeoutMs: 15000, json: false,
    validate: () => ({ ok: true, value: true }), meter, showProviderError: true,
  });
  return r.ok
    ? { ok: true, message: `Kết nối được, model trả lời sau ${r.latency_ms} ms.`, latency_ms: r.latency_ms }
    : { ok: false, message: `Không dùng được: ${r.message}.${r.detail ? ` Provider báo: "${r.detail}"` : ""}`, latency_ms: r.latency_ms };
}
