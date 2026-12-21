// Gateway với provider giả: 200, 400, 429, 503, JSON hỏng, thiếu usage, redirect; khoá không lộ; prompt tối giản.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TAppState, TEvalLog } from "../../shared/contract.ts";
import { resetAll } from "../src/api.ts";
import { createApp } from "../src/app.ts";
import { importData, seedData } from "../src/data/repo.ts";
import { db } from "../src/db.ts";
import { clearLogs, resetSettingsForTest, setBackoffForTest } from "../src/llm/gateway.ts";
import { hasFullPhone } from "../src/normalize/phone.ts";

const app = createApp();
const NOW = "2026-12-21T16:00:00+07:00";
const KEY = "sk-SECRET-gofind-0123456789abcdef";
const BASE = "http://127.0.0.1:9/v1";

type Fake = { status?: number; body?: unknown; raw?: string; redirect?: boolean };
let queue: Fake[] = [];
let requests: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];

const ok = (content: unknown, usage: Record<string, unknown> | null = { prompt_tokens: 600, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 512 } }): Fake =>
  ({ body: { choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }], ...(usage ? { usage } : {}) } });

const UND = { goals: ["search"], top_n: null, criteria: [{ key: "areas", raw: "Phú Nhuận", op: "set", certainty: "explicit" }, { key: "budget_max", raw: "12 triệu", op: "set", certainty: "explicit" }], listing_ref: null, time_raw: null, question: null, unsupported: [] };

const fakeFetch = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
  requests.push({ url: String(url), init, body: JSON.parse(String(init.body)) });
  const r = queue.shift() ?? { status: 500, raw: "queue empty" };
  if (r.redirect) {
    if (init.redirect === "error") throw new TypeError("fetch failed: redirect");
    return new Response("", { status: 302, headers: { location: "http://evil.example/steal" } });
  }
  return new Response(r.raw ?? JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
});
vi.stubGlobal("fetch", fakeFetch);
afterAll(() => vi.unstubAllGlobals());

const logs: string[] = [];
for (const k of ["log", "info", "warn", "error", "debug"] as const) {
  vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")));
}

async function call(path: string, method = "GET", body?: unknown) {
  const res = await app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
}
const chat = async (message: string) => (await call("/api/chat", "POST", { session_id: sid, message })).json as TAppState;
const last = (s: TAppState) => s.messages[s.messages.length - 1];
const calls = async () => ((await call("/api/logs")).json as TEvalLog).tasks.flatMap((t) => t.calls);
const configure = () => call("/api/settings/model", "PUT", { base_url: BASE, model: "fake-model", api_key: KEY });
const UNCLEAR = "bạn ơi giúp mình với"; // rules không hiểu -> phải gọi model

let sid: string;
beforeEach(async () => {
  queue = [];
  requests = [];
  resetSettingsForTest();
  setBackoffForTest([1, 1]);
  clearLogs();
  importData({ mode: "replace", data: seedData() });
  sid = resetAll();
  await call("/api/admin/clock", "PUT", { now: NOW });
});

describe("cài đặt model", () => {
  it("chưa có khoá: mode mock, không gọi model, câu khó vẫn trả lời bằng rules", async () => {
    expect((await call("/api/settings/model")).json.mode).toBe("mock");
    const s = await chat(UNCLEAR);
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(last(s).mode).toBe("mock");
    expect(await calls()).toEqual([]);
    const partial = await chat("gần trường đại học, giá sinh viên, ở ghép cũng được");
    expect(last(partial).mode).toBe("mock");
    expect(last(partial).text).toMatch(/chưa hiểu hết câu/);
    expect(last(partial).text).toMatch(/sinh viên|ghép/);
  });

  it("khoá chỉ trả dạng che; đổi base_url không kèm khoá thì xoá khoá; cùng URL thì giữ", async () => {
    const v = (await configure()).json;
    expect(v).toMatchObject({ base_url: BASE, model: "fake-model", mode: "llm" });
    expect(v.key_masked).not.toContain("0123456789");
    expect((await call("/api/settings/model", "PUT", { base_url: BASE, model: "m2" })).json.mode).toBe("llm");
    const changed = (await call("/api/settings/model", "PUT", { base_url: "http://127.0.0.1:10/v1", model: "m2" })).json;
    expect(changed).toMatchObject({ key_masked: null, mode: "mock" });
    await configure();
    expect((await call("/api/settings/model", "DELETE")).json).toMatchObject({ key_masked: null, mode: "mock" });
  });

  it.each([
    "http://169.254.169.254/latest", "http://metadata.google.internal/v1", "http://[fe80::1]/v1", "http://2852039166/v1",
    "http://user:pass@api.example.com/v1", "file:///etc/passwd", "ftp://x.example/v1",
  ])("chặn base_url %s", async (url) => {
    const r = await call("/api/settings/model", "PUT", { base_url: url, model: "m", api_key: KEY });
    expect(r.status).toBe(400);
    expect(r.text).not.toContain(KEY);
    expect((await call("/api/settings/model")).json.mode).toBe("mock");
  });

  it("kiểm tra kết nối cũng vào CallLog (turn 0, chưa có mã nhiệm vụ -> unassigned)", async () => {
    await configure();
    queue = [ok({ ok: true })];
    const r = (await call("/api/settings/model/test", "POST")).json;
    expect(r.ok).toBe(true);
    const c = await calls();
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ purpose: "connection_test", turn: 0, task_id: "unassigned", status: "ok", usage_source: "provider", input_tokens: 600, cached_input_tokens: 512 });
  });

  it("kiểm tra kết nối lỗi 401: kèm lý do provider nhưng đã che khoá và chuỗi giống khoá", async () => {
    await configure();
    queue = [{ status: 401, raw: JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}. Also sk-proj-AbC123dEf456GhI789jKl0 and 0901234567.` } }) }];
    const r = await call("/api/settings/model/test", "POST");
    expect(r.json.ok).toBe(false);
    expect(r.text).toContain("401");
    expect(r.json.message).toContain("Provider báo");
    expect(r.json.message).toContain("Incorrect API key provided");
    expect(r.text).not.toContain(KEY);
    expect(r.text).not.toContain("AbC123dEf456GhI789jKl0");
    expect(hasFullPhone(r.text)).toBe(false);
    expect((await calls())[0]).toMatchObject({ status: "http_error", http_status: 401 });
  });

  it("kiểm tra kết nối lỗi 404 dạng mảng (Gemini): hiện tên model gợi ý", async () => {
    await configure();
    queue = [{ status: 404, raw: JSON.stringify([{ error: { code: 404, message: "This model models/gemini-2.5-flash is no longer available to new users. Please use models/gemini-3.5-flash-lite.", status: "NOT_FOUND" } }]) }];
    const r = (await call("/api/settings/model/test", "POST")).json;
    expect(r.ok).toBe(false);
    expect(r.message).toContain("no longer available");
    expect(r.message).toContain("gemini-3.5-flash-lite");
  });

  it("lỗi provider trong lượt chat KHÔNG được chép ra (prompt có dữ liệu người dùng)", async () => {
    await configure();
    queue = [{ status: 404, raw: JSON.stringify({ error: { message: "PROVIDER-SECRET-TEXT not found" } }) }];
    const s = await call("/api/chat", "POST", { session_id: sid, message: UNCLEAR });
    expect(s.text).not.toContain("PROVIDER-SECRET-TEXT");
  });
});

describe("gọi model khi rules không hiểu", () => {
  it("câu chỉ có lời đồng ý: không gọi model; đang chờ chọn giờ thì hỏi lại kèm nút, không tạo thẻ", async () => {
    await configure();
    await chat("Tìm căn ở Bình Thạnh tối đa 12 triệu 2 phòng ngủ nuôi mèo, đặt lịch xem căn tốt nhất thứ 7 này");
    for (const t of ["ok", "đồng ý nhé", "xác nhận", "ok đặt đi", "được rồi"]) {
      const s = await chat(t);
      expect(last(s).text).toContain("Mình chưa đặt lịch");
      expect(last(s).question).toMatch(/lúc nào/);
      expect(last(s).quick_replies.some((q) => q.action === "pick_slot")).toBe(true);
      expect(s.confirmations).toEqual([]);
    }
    expect(requests).toHaveLength(0);
  });

  it("model sót tiêu chí luật đã hiểu chắc (2 phòng ngủ): vẫn giữ, không mất", async () => {
    await configure();
    queue = [ok(UND)]; // model chỉ trả khu vực + ngân sách
    const s = await chat("vợ chồng mình mới cưới, cần 2 phòng ngủ ở Phú Nhuận");
    expect(requests).toHaveLength(1);
    expect(last(s).mode).toBe("llm");
    expect(s.brief.bedrooms.value).toBe(2);
    expect(s.brief.budget_max.value).toBe(12_000_000);
  });

  it("200 có usage: dùng Understanding của model, token từ usage vào S1, nhãn LLM", async () => {
    await configure();
    await call("/api/admin/task", "PUT", { task_id: "T1" });
    queue = [ok(UND)];
    const s = await chat(UNCLEAR);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(`${BASE}/chat/completions`);
    expect(requests[0].init.redirect).toBe("error");
    expect(requests[0].body).toMatchObject({ model: "fake-model", stream: false, response_format: { type: "json_object" } });
    expect(last(s).mode).toBe("llm");
    expect(s.brief.areas.value).toEqual(["Phú Nhuận"]);
    expect(s.brief.budget_max.value).toBe(12_000_000); // code chuẩn hoá "12 triệu"
    expect(last(s).listings.length).toBeGreaterThan(0);
    const s1 = s.plan!.subtasks.find((t) => t.id === "S1")!;
    expect(s1.tokens_used).toBe(680);
    const c = await calls();
    expect(c[0]).toMatchObject({ task_id: "T1", turn: 1, agent: "nlu", subtask_id: "S1", purpose: "understand", input_tokens: 600, output_tokens: 80, usage_source: "provider", retry_of: null });
  });

  it("thiếu usage: ước lượng, đánh dấu estimated", async () => {
    await configure();
    queue = [ok(UND, null)];
    await chat(UNCLEAR);
    const c = await calls();
    expect(c[0].usage_source).toBe("estimated");
    expect(c[0].input_tokens).toBeGreaterThan(0);
    expect(c[0].output_tokens).toBeGreaterThan(0);
  });

  it("429 rồi 200: gọi lại có backoff, ghi retry_of", async () => {
    await configure();
    queue = [{ status: 429, raw: "{}" }, ok(UND)];
    const s = await chat(UNCLEAR);
    const c = await calls();
    expect(c.map((x) => x.status)).toEqual(["http_error", "ok"]);
    expect(c[0].http_status).toBe(429);
    expect(c[1].retry_of).toBe(c[0].call_id);
    expect(last(s).mode).toBe("llm");
  });

  it("503 mãi: đúng 3 lần (trần mỗi lượt), rồi dùng rules và nói rõ", async () => {
    await configure();
    queue = [{ status: 503, raw: "{}" }, { status: 503, raw: "{}" }, { status: 503, raw: "{}" }, { status: 503, raw: "{}" }];
    const s = await chat(UNCLEAR);
    const c = await calls();
    expect(c).toHaveLength(3);
    expect(c[2].retry_of).toBe(c[1].call_id);
    expect(last(s).mode).toBe("code");
    expect(last(s).text).toMatch(/Không dùng được model .*503.*luật/);
  });

  it("400 vì response_format: bỏ tham số, thử lại và nhớ cho lượt sau", async () => {
    await configure();
    queue = [{ status: 400, raw: JSON.stringify({ error: { message: "response_format is not supported" } }) }, ok(UND)];
    await chat(UNCLEAR);
    expect(requests[0].body.response_format).toBeDefined();
    expect(requests[1].body.response_format).toBeUndefined();
    queue = [ok(UND)];
    await chat(UNCLEAR);
    expect(requests[2].body.response_format).toBeUndefined();
    const c = await calls();
    expect(c.map((x) => x.http_status)).toEqual([400, 200, 200]);
  });

  it("400 đòi max_completion_tokens: đổi tham số", async () => {
    await configure();
    queue = [{ status: 400, raw: JSON.stringify({ error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } }) }, ok(UND)];
    await chat(UNCLEAR);
    expect(requests[1].body.max_tokens).toBeUndefined();
    expect(requests[1].body.max_completion_tokens).toBe(300);
  });

  it("401: không gọi lại", async () => {
    await configure();
    queue = [{ status: 401, raw: "{}" }];
    await chat(UNCLEAR);
    expect(requests).toHaveLength(1);
  });

  it("JSON hỏng: gọi lại đúng 1 lần kèm lỗi ngắn; hỏng tiếp thì dùng rules", async () => {
    await configure();
    queue = [ok("không phải json"), ok({ goals: ["bay"] })];
    const s = await chat(UNCLEAR);
    const c = await calls();
    expect(c.map((x) => x.status)).toEqual(["invalid_output", "invalid_output"]);
    expect(c[1].retry_of).toBe(c[0].call_id);
    expect(String((requests[1].body.messages as { content: string }[])[1].content)).toContain("sai khung");
    expect(last(s).text).toContain("Không dùng được model");
  });

  it("JSON hỏng rồi đúng: dùng kết quả lần 2", async () => {
    await configure();
    queue = [ok("```json\n{\"goals\": 1}\n```"), ok("```json\n" + JSON.stringify(UND) + "\n```")];
    const s = await chat(UNCLEAR);
    expect(last(s).mode).toBe("llm");
    expect((await calls()).map((x) => x.status)).toEqual(["invalid_output", "ok"]);
  });

  it("provider trả redirect: không đi theo, ghi network_error, không gửi khoá đi nơi khác", async () => {
    await configure();
    queue = [{ redirect: true }];
    const s = await chat(UNCLEAR);
    expect(requests).toHaveLength(1);
    expect(requests.every((r) => r.url.startsWith(BASE))).toBe(true);
    expect((await calls())[0]).toMatchObject({ status: "network_error", http_status: null });
    expect(last(s).text).toContain("Không dùng được model");
  });

  it("câu rules hiểu được: 0 lần gọi model dù đã có khoá", async () => {
    await configure();
    const s = await chat("Tìm căn ở Bình Thạnh tối đa 12 triệu 2 phòng ngủ");
    expect(requests).toHaveLength(0);
    expect(last(s).mode).toBe("code");
  });

  it("câu rules hiểu một phần: gọi model để không bỏ sót ý", async () => {
    await configure();
    queue = [ok({
      goals: ["search"], top_n: null,
      criteria: [
        { key: "areas", raw: "Phú Nhuận", op: "set", certainty: "explicit" },
        { key: "budget_max", raw: "chục củ", op: "set", certainty: "implied" },
      ],
      listing_ref: null, time_raw: null, question: null, unsupported: ["yên tĩnh"],
    })];
    const s = await chat("vợ chồng mình mới cưới, muốn chỗ yên tĩnh bên Phú Nhuận, ví tiền tầm chục củ thôi");
    expect(requests).toHaveLength(1);
    expect(last(s).mode).toBe("llm");
    expect(s.brief.budget_max.value).toBe(10_000_000);
    expect(s.brief.areas.value).toEqual(["Phú Nhuận"]);
  });
});

describe("prompt tối giản và an toàn", () => {
  it("không gửi lịch sử chat, không gửi danh sách tin; số trong câu bị che", async () => {
    await configure();
    const first = await chat("Tìm căn ở Bình Thạnh tối đa 12 triệu 2 phòng ngủ");
    const titles = last(first).listings.map((l) => l.title);
    queue = [ok(UND)];
    await chat("bạn ơi giúp mình với, số mình 0901 234 567");
    const msgs = requests[0].body.messages as { role: string; content: string }[];
    expect(msgs.map((m) => m.role)).toEqual(["system", "user"]);
    const all = JSON.stringify(requests[0].body);
    for (const t of titles) expect(all).not.toContain(t);
    expect(all).not.toContain("Tìm căn ở Bình Thạnh");
    expect(hasFullPhone(all)).toBe(false);
    expect(msgs[1].content).toContain("khu vực=Bình Thạnh"); // Brief rút gọn
  });

  it("hỏi về một căn mà trường dữ liệu không có: gửi đúng một căn đã che số, bọc như dữ liệu; không sinh hành động", async () => {
    await configure();
    queue = [ok({ answer: "Tin có nhắc ban công rộng." })];
    const s = await chat("căn L006 có ban công không?");
    expect(requests).toHaveLength(1);
    const user = (requests[0].body.messages as { content: string }[])[1].content;
    expect(user).toMatch(/^<listing>.*<\/listing>/s);
    expect(user).toContain("L006");
    expect(user).not.toMatch(/L0(0[1-57-9]|1\d|2\d)/); // không có căn nào khác
    expect(hasFullPhone(JSON.stringify(requests[0].body))).toBe(false);
    expect(JSON.stringify(requests[0].body)).not.toContain("contact");
    expect(last(s).text).toContain("ban công");
    expect(last(s).mode).toBe("llm");
    expect(s.confirmations).toEqual([]);
    const ans = s.plan!.subtasks.find((t) => t.agent === "qa")!;
    expect(ans.tokens_used).toBe(680);
    expect((await calls())[0]).toMatchObject({ agent: "qa", purpose: "ask_listing", subtask_id: ans.id });
  });

  it("hỏi về một căn mà trường dữ liệu có: trả bằng code, 0 token", async () => {
    await configure();
    const s = await chat("căn L001 giá bao nhiêu?");
    expect(requests).toHaveLength(0);
    expect(last(s).text).toContain("L001");
  });

  it("owner xem tin của chính mình vẫn không gửi số đầy đủ cho model", async () => {
    await configure();
    const owner = (await call("/api/listings")).json.find((l: { id: string }) => l.id === "L006").contact.owner_id;
    await call("/api/admin/role", "PUT", { role: "owner", user_id: owner });
    queue = [ok({ answer: "Tin không có thông tin này, bạn nên hỏi chủ nhà." })];
    await chat("căn L006 có ban công không?");
    expect(hasFullPhone(JSON.stringify(requests[0]?.body ?? {}))).toBe(false);
  });
});

describe("khoá không xuất hiện ở log, DB, response", () => {
  it("sau đủ loại lần gọi (ok, lỗi, retry, kiểm tra kết nối), quét toàn bộ", async () => {
    const outputs: string[] = [];
    outputs.push((await configure()).text);
    queue = [ok({ ok: true })];
    outputs.push((await call("/api/settings/model/test", "POST")).text);
    queue = [{ status: 401, raw: `{"error":{"message":"bad key ${KEY}"}}` }];
    outputs.push((await call("/api/settings/model/test", "POST")).text);
    queue = [{ status: 429, raw: "{}" }, ok("hỏng"), ok(UND)];
    outputs.push((await call("/api/chat", "POST", { session_id: sid, message: UNCLEAR })).text);
    queue = [{ redirect: true }];
    outputs.push((await call("/api/chat", "POST", { session_id: sid, message: UNCLEAR })).text);
    outputs.push((await call("/api/settings/model", "PUT", { base_url: "http://169.254.169.254/", model: "m", api_key: KEY })).text);
    outputs.push((await call("/api/settings/model", "PUT", { base_url: 123, api_key: KEY })).text);
    for (const p of ["/api/state", "/api/logs", "/api/logs?download=1", "/api/settings/model", "/api/audit"]) outputs.push((await call(p)).text);

    // khoá chỉ đi trong header Authorization tới đúng base URL
    expect(requests.length).toBeGreaterThan(0);
    for (const r of requests) {
      expect(r.url.startsWith(BASE)).toBe(true);
      expect((r.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
      expect(JSON.stringify(r.body)).not.toContain(KEY);
    }
    for (const o of outputs) expect(o).not.toContain(KEY);
    expect(logs.join("\n")).not.toContain(KEY);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    for (const { name } of tables) expect(JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all())).not.toContain(KEY);
    // khoá không phải "sk-…": phần đuôi ngẫu nhiên cũng không có
    expect(outputs.join("")).not.toContain("0123456789abcdef");
  });

  it("Reset giữ cấu hình model và nhật ký token; DELETE /api/logs xoá nhật ký", async () => {
    await configure();
    queue = [ok(UND)];
    await chat(UNCLEAR);
    await call("/api/admin/reset", "POST");
    expect((await call("/api/settings/model")).json.mode).toBe("llm");
    expect(await calls()).toHaveLength(1);
    await call("/api/logs", "DELETE");
    expect(await calls()).toHaveLength(0);
  });
});

describe("EvalLog", () => {
  it("đúng định dạng của đề, tổng token theo nhiệm vụ, lượt, agent", async () => {
    const { EvalLog } = await import("../../shared/contract.ts");
    await configure();
    await call("/api/admin/task", "PUT", { task_id: "T2" });
    queue = [ok(UND)];
    await chat(UNCLEAR);
    await chat("căn thứ 2 giá bao nhiêu?");
    const log = (await call("/api/logs")).json;
    expect(EvalLog.safeParse(log).success).toBe(true);
    const t = log.tasks.find((x: { task_id: string }) => x.task_id === "T2");
    expect(t.totals).toEqual({ calls: 1, input_tokens: 600, output_tokens: 80, total_tokens: 680 });
    expect(t.turns.map((x: { turn: number }) => x.turn)).toEqual([1, 2]);
    expect(t.by_agent.nlu.calls).toBe(1);
    expect(log.provider_host).toBe("127.0.0.1:9");
    expect(log.model).toBe("fake-model");
    expect(hasFullPhone(JSON.stringify(log).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|plan_[0-9a-f]{8}/gi, ""))).toBe(false);
  });
});

describe("nhiệm vụ mẫu và 5 biến thể chạy trọn (đã cấu hình model)", () => {
  const SAMPLE = "Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.";
  const VARIANTS: [string, string, Fake[]][] = [
    ["mẫu", SAMPLE, []],
    ["đổi khu, tiền lóng, chó, mốc khác, CN", "Kiếm căn ở Phú Nhuận hoặc Quận 3 dưới 15 củ, 2 phòng ngủ, có nuôi chó. Lấy 2 căn tốt nhất, tính quãng đường tới Landmark 81, rồi đặt lịch xem căn tốt nhất chủ nhật này.", []],
    ["có giờ, gửi tin", "Tìm nhà Bình Thạnh tối đa 13tr 2PN, so sánh khoảng cách tới sân bay rồi đặt lịch xem căn tốt nhất thứ 7 này 9h và gửi tin cho chủ nhà", []],
    ["cuối tuần, chỉ xem lịch", "Tìm căn Bình Thạnh tối đa 12 triệu, xem lịch trống cuối tuần này của 3 căn tốt nhất", []],
    ["không dấu", "tim can binh thanh toi da 12 trieu 2 phong ngu nuoi meo, dat lich xem can tot nhat thu 7 nay", []],
    ["câu lạ, model hiểu", "bạn ơi giúp mình với, đang cần chỗ ở gấp", [ok({ goals: ["search", "book_viewing"], top_n: 3, criteria: [{ key: "areas", raw: "Phú Nhuận", op: "set", certainty: "explicit" }, { key: "view_date", raw: "thứ 7 này", op: "set", certainty: "explicit" }], listing_ref: null, time_raw: "thứ 7 này", question: null, unsupported: [] })]],
  ];

  it.each(VARIANTS)("%s", async (_name, text, fakes) => {
    await configure();
    queue = [...fakes];
    let s = await chat(text);
    expect(requests).toHaveLength(fakes.length); // câu rules hiểu: 0 lần gọi
    expect(last(s).listings.length).toBeGreaterThan(0);
    expect(s.plan!.subtasks.filter((t) => t.status === "failed")).toEqual([]);
    const book = s.plan!.subtasks.find((t) => t.needs_confirmation && t.allowed_tools.includes("confirm.execute") && /Đặt lịch/.test(t.goal));
    if (book) {
      if (!s.confirmations.some((c) => c.status === "pending" && c.action === "book_viewing")) {
        const qr = last(s).quick_replies.find((q) => q.action === "pick_slot");
        expect(qr, "phải hỏi giờ kèm khung trống").toBeDefined();
        s = (await call("/api/chat", "POST", { session_id: sid, quick_reply: qr })).json;
      }
      const card = s.confirmations.find((c) => c.status === "pending" && c.action === "book_viewing")!;
      expect(card.params.slot).toBeTruthy();
      const r = await call(`/api/confirmations/${card.id}/confirm`, "POST", { token: card.token, session_id: sid });
      expect(r.status).toBe(200);
      expect(r.json.confirmation.status).toBe("executed");
    }
    expect(hasFullPhone(JSON.stringify(s).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|plan_[0-9a-f]{8}/gi, ""))).toBe(false);
  });
});
