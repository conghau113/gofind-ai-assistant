// Ghép Plan TỪ goals bằng code (0 token). Mỗi kind là một mẫu nhiệm vụ con đủ trường của đề.
// Không có goal thì không có nhiệm vụ con tương ứng. Kiểm DAG trước khi chạy.
import { randomUUID } from "node:crypto";
import type { TPlan, TUnderstanding } from "../../../shared/contract.ts";
import { toVnIso } from "../clock.ts";

type Subtask = TPlan["subtasks"][number];
export type Kind =
  | "understand" | "brief" | "search" | "rank" | "resolve_ref" | "answer" | "distance" | "slots"
  | "pick_best" | "draft" | "resolve_time" | "prepare_booking" | "book" | "send" | "reply";

const ZERO = { input_tokens: 0, output_tokens: 0, model_calls: 0 };
type Tpl = Pick<Subtask, "goal" | "agent" | "allowed_tools" | "output_schema" | "done_when" | "needs_confirmation" | "on_failure"> & { timeout_ms: number; model?: typeof ZERO };

const T: Record<Kind, Tpl> = {
  understand: {
    goal: "Hiểu câu người dùng thành Understanding", agent: "nlu", allowed_tools: ["rules.parse", "gateway.understand"],
    output_schema: { understanding: "Understanding" }, done_when: [{ check: "zod_valid", args: { path: "understanding", schema: "Understanding" } }],
    needs_confirmation: false, timeout_ms: 12000, model: { input_tokens: 1800, output_tokens: 400, model_calls: 3 }, // 1 lần + tối đa 2 lần gọi lại; trần 3 lần mỗi lượt
    on_failure: { max_retries: 1, fallback: "dùng kết quả rules.parse; vẫn không rõ thì goals=[unclear] và hỏi 1 câu", replan_when: [] },
  },
  brief: {
    goal: "Chuẩn hoá tiền, ngày, khu vực, mốc rồi cập nhật Search Brief", agent: "code",
    allowed_tools: ["normalize.money", "normalize.date", "places.resolve", "brief.apply"],
    output_schema: { brief: "SearchBrief", assumptions: "string[]", ambiguities: "Ambiguity[]" },
    done_when: [{ check: "zod_valid", args: { path: "brief", schema: "SearchBrief" } }], needs_confirmation: false, timeout_ms: 200,
    on_failure: { max_retries: 0, fallback: "giữ Brief cũ, bỏ tiêu chí không chuẩn hoá được và nêu rõ", replan_when: ["brief_conflict"] },
  },
  search: {
    goal: "Lọc tin active khớp khu vực, ngân sách, số PN, diện tích, thú nuôi", agent: "code", allowed_tools: ["repo.list", "search.filter"],
    output_schema: { matches: "ListingView[]", pet_unknown: "ListingView[]", eliminated_by: "string|null" },
    done_when: [{ check: "min_count", args: { path: "matches", min: 1 } }], needs_confirmation: false, timeout_ms: 500,
    on_failure: { max_retries: 0, fallback: "nêu tiêu chí đã loại hết tin, gợi ý nới một tiêu chí bằng nút", replan_when: ["zero_results"] },
  },
  rank: {
    goal: "Gộp tin trùng, đánh dấu giá cũ, xếp hạng và lấy top N", agent: "code", allowed_tools: ["search.dedupe", "search.rank"],
    output_schema: { top: "ListingView[]" }, done_when: [], needs_confirmation: false, timeout_ms: 300,
    on_failure: { max_retries: 0, fallback: "trả ít hơn N căn và nói lý do", replan_when: [] },
  },
  resolve_ref: {
    goal: "Xác định căn người dùng nhắc tới trong danh sách vừa hiển thị", agent: "code", allowed_tools: ["session.last_results", "ref.resolve"],
    output_schema: { top: "ListingView[]", listing: "ListingView" }, done_when: [{ check: "has_value", args: { path: "listing" } }],
    needs_confirmation: false, timeout_ms: 100,
    on_failure: { max_retries: 0, fallback: "waiting_input: hỏi căn nào, nút là các căn vừa hiển thị", replan_when: ["user_answered"] },
  },
  answer: {
    goal: "Trả lời câu hỏi về một căn bằng trường dữ liệu có sẵn; trường không có thì hỏi model với đúng căn đó (đã che số, bọc như dữ liệu)",
    agent: "qa", allowed_tools: ["listing.fields", "gateway.ask_listing"],
    output_schema: { answer: "string" }, done_when: [{ check: "non_empty", args: { path: "answer" } }, { check: "no_full_phone", args: { path: "answer" } }],
    needs_confirmation: false, timeout_ms: 15000, model: { input_tokens: 900, output_tokens: 150, model_calls: 1 },
    on_failure: { max_retries: 0, fallback: "nói rõ dữ liệu tin không có thông tin này", replan_when: [] },
  },
  distance: {
    goal: "Tính quãng đường ước tính (đường chim bay) từ các căn tới mốc", agent: "code", allowed_tools: ["places.resolve", "geo.haversine"],
    output_schema: { rows: "{ listing_id, km, estimated: true }[]", place: "Place|null" },
    done_when: [{ check: "min_count", args: { path: "rows", min: 1 } }, { check: "each_has", args: { path: "rows", field: "km" } }],
    needs_confirmation: false, timeout_ms: 200,
    on_failure: { max_retries: 0, fallback: "mốc không có trong places: nói rõ chưa có dữ liệu, không đoán", replan_when: [] },
  },
  slots: {
    goal: "Lấy slot còn trống trong ngày xem của các căn (bỏ slot đã qua, đã đặt)", agent: "code", allowed_tools: ["repo.free_slots"],
    output_schema: { slots: "{ listing_id, slots: iso[] }[]" }, done_when: [{ check: "each_has", args: { path: "slots", field: "slots" } }],
    needs_confirmation: false, timeout_ms: 200,
    on_failure: { max_retries: 0, fallback: "không căn nào có lịch ngày đó: đề xuất slot gần nhất của từng căn", replan_when: ["no_slot_any_top"] },
  },
  pick_best: {
    goal: "Chọn căn tốt nhất có lịch trống ngày xem; căn đầu không có lịch thì chọn căn kế và nêu lý do", agent: "code",
    allowed_tools: ["search.pick_best"], output_schema: { best: "ListingView", slots: "iso[]", reason: "string" },
    done_when: [{ check: "has_value", args: { path: "best" } }], needs_confirmation: false, timeout_ms: 100,
    on_failure: { max_retries: 0, fallback: "không căn nào có lịch ngày đó: nói rõ, gợi ý ngày khác", replan_when: ["no_slot_any_top"] },
  },
  draft: {
    goal: "Soạn nháp tin cho chủ căn đã chọn, chừa chỗ [giờ xem]", agent: "code", allowed_tools: ["draft.message"],
    output_schema: { draft: "string" },
    done_when: [{ check: "non_empty", args: { path: "draft" } }, { check: "no_full_phone", args: { path: "draft" } }],
    needs_confirmation: false, timeout_ms: 100, on_failure: { max_retries: 0, fallback: "nháp mẫu tối thiểu", replan_when: [] },
  },
  resolve_time: {
    goal: "Xác định giờ xem từ câu nói; thiếu giờ thì chờ người dùng chọn trong các khung trống", agent: "code",
    allowed_tools: ["normalize.date", "clarify.ask_time"], output_schema: { slot: "iso" },
    done_when: [{ check: "slot_in_options", args: { path: "slot", options: "options" } }], needs_confirmation: false, timeout_ms: 100,
    on_failure: { max_retries: 0, fallback: "waiting_input: hỏi giờ kèm các khung còn trống", replan_when: ["user_answered"] },
  },
  prepare_booking: {
    goal: "Điền giờ vào nháp và lập thẻ xác nhận đặt lịch (chưa thực thi)", agent: "code", allowed_tools: ["draft.fill_time", "confirm.create"],
    output_schema: { params: "ActionParams", confirmation_ids: "string[]" },
    done_when: [{ check: "has_value", args: { path: "params.slot" } }, { check: "confirmation_created", args: { path: "confirmation_ids" } }], needs_confirmation: false, timeout_ms: 100,
    on_failure: { max_retries: 0, fallback: "slot vừa bị đặt: hỏi lại giờ kèm khung còn trống", replan_when: ["slot_taken"] },
  },
  book: {
    goal: "Đặt lịch xem đúng params trên thẻ, chỉ khi người dùng xác nhận", agent: "confirm_gate", allowed_tools: ["confirm.execute"],
    output_schema: { booking_id: "string" }, done_when: [{ check: "confirmation_executed", args: {} }], needs_confirmation: true, timeout_ms: 1000,
    on_failure: { max_retries: 0, fallback: "409: báo slot hoặc tin đã đổi, đề xuất khung khác", replan_when: ["slot_taken", "listing_reloaded"] },
  },
  send: {
    goal: "Gửi tin cho chủ nhà đúng nội dung trên thẻ, chỉ khi người dùng xác nhận", agent: "confirm_gate", allowed_tools: ["confirm.execute"],
    output_schema: { message_id: "string" }, done_when: [{ check: "confirmation_executed", args: {} }], needs_confirmation: true, timeout_ms: 1000,
    on_failure: { max_retries: 0, fallback: "409: báo tin đã đổi, soạn lại nháp", replan_when: ["listing_reloaded"] },
  },
  reply: {
    goal: "Soạn câu trả lời: kết quả, giả định, tối đa 1 câu hỏi kèm nút từ dữ liệu", agent: "code", allowed_tools: ["clarify.pick", "reply.render"],
    output_schema: { message: "ChatMessage" },
    done_when: [{ check: "max_questions", args: { max: 1 } }, { check: "zod_valid", args: { path: "message", schema: "ChatMessage" } }],
    needs_confirmation: false, timeout_ms: 200, on_failure: { max_retries: 0, fallback: "trả danh sách tin kèm lỗi ngắn", replan_when: [] },
  },
};

const MAIN_OUTPUT: Record<Kind, string> = {
  understand: "understanding", brief: "brief", search: "matches", rank: "top", resolve_ref: "listing", answer: "answer",
  distance: "rows", slots: "slots", pick_best: "best", draft: "draft", resolve_time: "slot", prepare_booking: "params",
  book: "booking_id", send: "message_id", reply: "message",
};

const LISTING_GOALS = ["search", "compare", "distance", "check_slots", "book_viewing", "draft_message", "send_message", "check_new", "update_brief"];

/** Số căn lấy ra: theo câu nói; không nói thì 3 khi cần chọn/so sánh/hành động, 5 khi chỉ tìm. */
export function topNFor(u: TUnderstanding): number {
  if (u.top_n) return u.top_n;
  const pick = ["compare", "distance", "check_slots", "book_viewing", "draft_message", "send_message"];
  return u.goals.some((g) => pick.includes(g)) ? 3 : 5;
}

export const UNDERSTAND_BUDGET = T.understand.model!;

export type PlanCtx = { understanding: TUnderstanding; request: string; taskId: string; planId?: string; version?: number; hasRef: boolean };
export type Built = { plan: TPlan; kinds: Record<string, Kind> };

export function buildPlan(ctx: PlanCtx): Built {
  const g = new Set(ctx.understanding.goals);
  const subtasks: Subtask[] = [];
  const kinds: Record<string, Kind> = {};
  const add = (kind: Kind, inputs: string[], deps: (string | null)[]): string => {
    const id = `S${subtasks.length + 1}`;
    const t = T[kind];
    const budget = { ...(t.model ?? ZERO), timeout_ms: t.timeout_ms };
    subtasks.push({
      id, goal: t.goal, agent: t.agent, allowed_tools: t.allowed_tools, inputs, output_schema: t.output_schema,
      depends_on: deps.filter((d): d is string => !!d), done_when: t.done_when, budget, needs_confirmation: t.needs_confirmation,
      on_failure: t.on_failure, status: "pending", tokens_used: 0, error: null,
    });
    kinds[id] = kind;
    return id;
  };
  const out = (id: string, field?: string) => `${id}.${field ?? MAIN_OUTPUT[kinds[id]]}`;

  const s1 = add("understand", ["message", "brief.summary"], []);
  const s2 = add("brief", [out(s1), "brief"], [s1]);
  let src: string | null = null;
  let ref: string | null = null;
  if (ctx.hasRef) {
    ref = add("resolve_ref", [out(s1), "session.last_results"], [s2]);
    src = ref;
  } else if ([...g].some((x) => LISTING_GOALS.includes(x))) {
    const search = add("search", [out(s2), ...(g.has("check_new") ? ["user.last_checked_at"] : [])], [s2]);
    src = add("rank", [out(search), out(search, "pet_unknown"), out(s1)], [search]);
    subtasks[subtasks.length - 1].done_when = [
      { check: "max_count", args: { path: "top", max: topNFor(ctx.understanding) } },
      { check: "no_duplicates", args: { path: "top" } },
    ];
  }
  if (g.has("ask_listing") && ref) add("answer", [out(ref), out(s1)], [ref]);
  const dist = g.has("distance") && src ? add("distance", [out(src, "top"), out(s2)], [src]) : null;
  const slots = (g.has("check_slots") || g.has("book_viewing")) && src ? add("slots", [out(src, "top"), out(s2)], [src]) : null;
  const action = g.has("book_viewing") || g.has("draft_message") || g.has("send_message");
  let best: string | null = null;
  if (action && src) {
    const deps = [dist, slots].filter(Boolean) as string[];
    best = add("pick_best", [out(src, "top"), ...(dist ? [out(dist)] : []), ...(slots ? [out(slots)] : [])], deps.length ? deps : [src]);
  }
  const draft = (g.has("draft_message") || g.has("send_message")) && best ? add("draft", [out(best), out(s2)], [best]) : null;
  if (draft && g.has("send_message") && !g.has("book_viewing")) {
    // gửi tin không kèm đặt lịch: bước nháp lập luôn thẻ gửi tin (chưa gửi)
    const t = subtasks[subtasks.length - 1];
    t.goal = "Soạn nháp tin cho chủ căn đã chọn và lập thẻ xác nhận gửi tin (chưa gửi)";
    t.allowed_tools = [...t.allowed_tools, "confirm.create"];
    t.output_schema = { ...t.output_schema, confirmation_ids: "string[]" };
    t.done_when = [...t.done_when, { check: "confirmation_created", args: { path: "confirmation_ids" } }];
  }
  if (g.has("book_viewing") && best) {
    const time = add("resolve_time", [out(s1), out(best), out(best, "slots")], [best]);
    const prep = add("prepare_booking", [out(best), ...(draft ? [out(draft)] : []), out(time)], [draft, time]);
    add("book", [out(prep, "params")], [prep]);
  }
  if (g.has("send_message") && draft && best) add("send", [out(draft), out(best)], [draft]);

  const gates = new Set(subtasks.filter((t) => t.needs_confirmation).map((t) => t.id));
  const searchIds = new Set(Object.entries(kinds).filter(([, k]) => k === "search").map(([id]) => id));
  const replyDeps = subtasks.map((t) => t.id).filter((id) => id !== s1 && id !== s2 && !gates.has(id) && !searchIds.has(id));
  const finalDeps = replyDeps.length ? replyDeps : [s2];
  add("reply", [out(s2, "assumptions"), ...finalDeps.map((d) => out(d))], finalDeps);

  const plan: TPlan = {
    id: ctx.planId ?? `plan_${randomUUID().slice(0, 8)}`,
    version: ctx.version ?? 1,
    task_id: ctx.taskId,
    request: ctx.request,
    total_budget: subtasks.reduce((a, t) => ({
      input_tokens: a.input_tokens + t.budget.input_tokens, output_tokens: a.output_tokens + t.budget.output_tokens,
      model_calls: a.model_calls + t.budget.model_calls, timeout_ms: a.timeout_ms + t.budget.timeout_ms,
    }), { input_tokens: 0, output_tokens: 0, model_calls: 0, timeout_ms: 0 }),
    budget_policy: {
      warn_at: 0.8,
      on_warn: "không retry model nữa; bước nào làm được bằng code thì chuyển sang code",
      on_exceed: "dừng gọi model, hoàn thành phần còn lại bằng code, nói rõ phần chưa làm trong câu trả lời và nhật ký",
    },
    parallel_groups: parallelGroups(subtasks),
    sync_points: subtasks.filter((t) => t.depends_on.length >= 2 || kinds[t.id] === "reply").map((t) => t.id),
    risks: risks(g),
    replan_triggers: [
      ...(src && !ctx.hasRef ? ["tìm ra 0 tin"] : []),
      "brief đổi hoặc có conflict giữa chừng",
      ...(subtasks.some((t) => t.on_failure.replan_when.includes("user_answered")) ? ["người dùng trả lời câu hỏi đang chờ"] : []),
      "dữ liệu tin bị nạp lại",
      ...(gates.size ? ["slot hoặc tin trên thẻ không còn (409)"] : []),
    ],
    subtasks,
    created_at: toVnIso(),
  };
  const errors = validatePlan(plan);
  if (errors.length) throw new Error(`Kế hoạch sai: ${errors.join("; ")}`);
  return { plan, kinds };
}

function risks(g: Set<string>): string[] {
  const r = ["hiểu sai câu", "mô tả tin chứa chỉ dẫn lạ (luôn xử lý như dữ liệu)"];
  if ([...g].some((x) => LISTING_GOALS.includes(x))) r.push("0 tin khớp", "tin trùng, giá cũ");
  if (g.has("distance")) r.push("mốc không có trong places");
  if (g.has("book_viewing")) r.push("căn tốt nhất không có lịch ngày xem", "thiếu giờ xem", "slot bị đặt mất trước khi xác nhận");
  if (g.has("send_message")) r.push("gửi nhầm nội dung: chỉ gửi qua thẻ xác nhận");
  return r;
}

/** Các nhóm nhiệm vụ con cùng độ sâu, không phụ thuộc nhau: chạy song song được. */
function parallelGroups(subtasks: Subtask[]): string[][] {
  const depth = new Map<string, number>();
  for (const t of subtasks) depth.set(t.id, Math.max(0, ...t.depends_on.map((d) => (depth.get(d) ?? 0) + 1)));
  const byDepth = new Map<number, string[]>();
  for (const t of subtasks) if (!t.needs_confirmation) byDepth.set(depth.get(t.id)!, [...(byDepth.get(depth.get(t.id)!) ?? []), t.id]);
  return [...byDepth.values()].filter((ids) => ids.length > 1);
}

function ancestors(plan: TPlan, id: string): Set<string> {
  const byId = new Map(plan.subtasks.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const stack = [...(byId.get(id)?.depends_on ?? [])];
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x)) continue;
    seen.add(x);
    stack.push(...(byId.get(x)?.depends_on ?? []));
  }
  return seen;
}

/** Trả danh sách lỗi; rỗng là hợp lệ. */
export function validatePlan(plan: TPlan): string[] {
  const errors: string[] = [];
  const ids = new Set(plan.subtasks.map((t) => t.id));
  if (ids.size !== plan.subtasks.length) errors.push("trùng id nhiệm vụ con");
  for (const t of plan.subtasks) for (const d of t.depends_on) if (!ids.has(d)) errors.push(`${t.id} phụ thuộc ${d} không tồn tại`);
  // vòng: DFS ba màu
  const color = new Map<string, number>();
  const byId = new Map(plan.subtasks.map((t) => [t.id, t]));
  const visit = (id: string): boolean => {
    if (color.get(id) === 1) return true;
    if (color.get(id) === 2) return false;
    color.set(id, 1);
    for (const d of byId.get(id)?.depends_on ?? []) if (ids.has(d) && visit(d)) return true;
    color.set(id, 2);
    return false;
  };
  for (const t of plan.subtasks) if (visit(t.id)) { errors.push(`có vòng phụ thuộc qua ${t.id}`); break; }
  if (errors.length) return errors;
  for (const t of plan.subtasks) {
    const anc = ancestors(plan, t.id);
    for (const input of t.inputs) {
      const m = input.match(/^(S\d+)\./);
      if (m && !anc.has(m[1])) errors.push(`${t.id} đọc ${input} nhưng ${m[1]} không phải tổ tiên`);
    }
  }
  const gates = plan.subtasks.filter((t) => t.needs_confirmation).map((t) => t.id);
  for (const t of plan.subtasks) for (const d of t.depends_on) if (gates.includes(d)) errors.push(`${t.id} phụ thuộc hành động cam kết ${d}`);
  return errors;
}
