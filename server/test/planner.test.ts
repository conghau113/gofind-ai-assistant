import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TPlan, TUnderstanding } from "../../shared/contract.ts";
import { Plan } from "../../shared/contract.ts";
import { setNow } from "../src/clock.ts";
import { execute, type Handler } from "../src/core/executor.ts";
import { buildPlan, validatePlan } from "../src/core/planner.ts";

beforeEach(() => setNow("2026-12-21T16:00:00+07:00"));

const U = (goals: TUnderstanding["goals"], extra: Partial<TUnderstanding> = {}): TUnderstanding =>
  ({ goals, top_n: null, criteria: [], listing_ref: null, time_raw: null, question: null, unsupported: [], ...extra });

const sample = () => buildPlan({ understanding: U(["search", "compare", "distance", "book_viewing", "draft_message"], { top_n: 3 }), request: "mẫu", taskId: "T1", hasRef: false });

describe("planner", () => {
  it("nhiệm vụ mẫu: DAG đúng phụ thuộc, đủ trường, chọn căn tốt nhất sau quãng đường và lịch trống", () => {
    const { plan, kinds } = sample();
    expect(Plan.safeParse(plan).success).toBe(true);
    const id = (k: string) => Object.keys(kinds).find((x) => kinds[x] === k)!;
    const dep = (k: string) => plan.subtasks.find((t) => t.id === id(k))!.depends_on;
    expect(Object.values(kinds)).toEqual(["understand", "brief", "search", "rank", "distance", "slots", "pick_best", "draft", "resolve_time", "prepare_booking", "book", "reply"]);
    expect(dep("distance")).toEqual([id("rank")]);
    expect(dep("slots")).toEqual([id("rank")]);
    expect(dep("pick_best")).toEqual([id("distance"), id("slots")]);
    expect(dep("draft")).toEqual([id("pick_best")]);
    expect(dep("resolve_time")).toEqual([id("pick_best")]);
    expect(dep("prepare_booking")).toEqual([id("draft"), id("resolve_time")]);
    expect(dep("book")).toEqual([id("prepare_booking")]);
    expect(dep("reply")).not.toContain(id("book"));
    const book = plan.subtasks.find((t) => t.id === id("book"))!;
    expect(book.needs_confirmation).toBe(true);
    expect(plan.subtasks.filter((t) => t.needs_confirmation)).toHaveLength(1);
    expect(plan.parallel_groups).toEqual(expect.arrayContaining([[id("distance"), id("slots")], [id("draft"), id("resolve_time")]]));
    expect(plan.sync_points).toEqual([id("pick_best"), id("prepare_booking"), id("reply")]);
    expect(plan.total_budget.model_calls).toBe(3); // chỉ S1 gọi model: 1 lần + tối đa 2 lần gọi lại
    expect(validatePlan(plan)).toEqual([]);
  });

  it("không có goal quãng đường thì không sinh task quãng đường; không có đặt lịch thì không có thẻ", () => {
    const { kinds } = buildPlan({ understanding: U(["search"]), request: "x", taskId: "", hasRef: false });
    expect(Object.values(kinds)).toEqual(["understand", "brief", "search", "rank", "reply"]);
    const chat = buildPlan({ understanding: U(["smalltalk"]), request: "x", taskId: "", hasRef: false });
    expect(Object.values(chat.kinds)).toEqual(["understand", "brief", "reply"]);
  });

  it("validator bắt lỗi của bản nháp B1: đọc S6.slots mà S6 không phải tổ tiên", () => {
    const { plan, kinds } = sample();
    const draft = plan.subtasks.find((t) => kinds[t.id] === "draft")!;
    const slots = plan.subtasks.find((t) => kinds[t.id] === "slots")!;
    const rank = plan.subtasks.find((t) => kinds[t.id] === "rank")!;
    draft.depends_on = [rank.id];
    draft.inputs = [`${rank.id}.top`, `${slots.id}.slots`];
    expect(validatePlan(plan).join(" ")).toContain(`đọc ${slots.id}.slots nhưng ${slots.id} không phải tổ tiên`);
  });

  it("validator bắt vòng phụ thuộc và phụ thuộc vào hành động cam kết", () => {
    const { plan } = sample();
    plan.subtasks[0].depends_on = [plan.subtasks[3].id];
    expect(validatePlan(plan).join(" ")).toContain("vòng");
    const p2 = sample().plan;
    const gate = p2.subtasks.find((t) => t.needs_confirmation)!;
    p2.subtasks[p2.subtasks.length - 1].depends_on.push(gate.id);
    expect(validatePlan(p2).join(" ")).toContain("hành động cam kết");
  });
});

describe("executor", () => {
  const done = (output: Record<string, unknown> = {}): Handler => () => ({ status: "done", output });
  const handlersFor = (plan: TPlan, kinds: Record<string, string>, over: Record<string, Handler> = {}) =>
    Object.fromEntries(plan.subtasks.map((t) => [t.id, over[kinds[t.id]] ?? done({})]));

  it("chạy topo, song song nhánh độc lập; thiếu giờ thì chờ, không tạo thẻ, không chạy cổng", async () => {
    const { plan, kinds } = sample();
    const started: string[] = [];
    let inFlight = 0, maxInFlight = 0;
    const slow = (k: string): Handler => async () => {
      started.push(k); inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return { status: "done", output: k === "distance" ? { rows: [{ km: 1 }] } : { slots: [{ slots: [] }] } };
    };
    const bookSpy = vi.fn(done({}));
    const handlers = handlersFor(plan, kinds, {
      understand: done({ understanding: U(["search"]) }),
      brief: done({ brief: undefined }),
      distance: slow("distance"),
      slots: slow("slots"),
      pick_best: done({ best: { id: "L1" } }),
      draft: done({ draft: "Chào anh, em muốn xem nhà vào [giờ xem]." }),
      resolve_time: () => ({ status: "waiting_input", output: { options: ["2026-12-26T09:00:00+07:00"] } }),
      book: bookSpy,
      reply: done({ message: null }),
    });
    const r = await execute(plan, handlers);
    const st = (k: string) => r.plan.subtasks.find((t) => kinds[t.id] === k)!.status;
    expect(maxInFlight).toBe(2);
    expect(st("resolve_time")).toBe("waiting_input");
    expect(st("prepare_booking")).toBe("pending");
    expect(st("book")).toBe("pending");
    expect(st("reply")).not.toBe("pending"); // điểm đồng bộ cuối vẫn chạy
    expect(bookSpy).not.toHaveBeenCalled();
  });

  it("có giờ: tới cổng thì dừng ở waiting_confirmation, không gọi handler của cổng", async () => {
    const { plan, kinds } = sample();
    const bookSpy = vi.fn(done({}));
    const r = await execute(plan, handlersFor(plan, kinds, {
      understand: done({ understanding: U(["search"]) }),
      resolve_time: done({ slot: "a", options: ["a"] }),
      prepare_booking: done({ params: { slot: "a" } }),
      book: bookSpy,
    }));
    expect(r.plan.subtasks.find((t) => kinds[t.id] === "book")!.status).toBe("waiting_confirmation");
    expect(bookSpy).not.toHaveBeenCalled();
  });

  it("retry theo max_retries, done_when không đạt thì failed kèm dự phòng", async () => {
    const { plan, kinds } = buildPlan({ understanding: U(["search"]), request: "x", taskId: "", hasRef: false });
    let calls = 0;
    const r = await execute(plan, handlersFor(plan, kinds, {
      understand: () => (++calls === 1 ? { status: "failed", error: "JSON hỏng" } : { status: "done", output: { understanding: U(["search"]) } }),
      search: done({ matches: [] }),
    }));
    expect(calls).toBe(2);
    const st = (k: string) => r.plan.subtasks.find((t) => kinds[t.id] === k)!;
    expect(st("understand").status).toBe("done");
    expect(st("search").status).toBe("failed");
    expect(st("search").error).toContain("min_count");
    expect(st("search").error).toContain("dự phòng");
  });

  it("replan khi lý do nằm trong replan_when", async () => {
    const first = buildPlan({ understanding: U(["search"]), request: "x", taskId: "", hasRef: false });
    const second = buildPlan({ understanding: U(["smalltalk"]), request: "x", taskId: "", hasRef: false, planId: first.plan.id, version: 2 });
    const handlers: Record<string, Handler> = Object.fromEntries(first.plan.subtasks.map((t) => [t.id, done({ understanding: U(["search"]) })]));
    handlers[first.plan.subtasks[2].id] = () => ({ status: "failed", error: "0 tin", replan: "zero_results" });
    const r = await execute(first.plan, handlers, { onReplan: () => second.plan });
    expect(r.replans).toEqual(["zero_results"]);
    expect(r.plan.version).toBe(2);
  });
});
