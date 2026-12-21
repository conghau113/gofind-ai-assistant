// Chạy Plan theo thứ tự topo, song song khi được. done_when là hàm code. Có retry, fallback, replan.
// Nhiệm vụ con needs_confirmation KHÔNG BAO GIỜ được chạy ở đây: chỉ chuyển sang waiting_confirmation.
import { ChatMessage, SearchBrief, Understanding, type TPlan } from "../../../shared/contract.ts";
import { hasFullPhone } from "../normalize/phone.ts";

type Subtask = TPlan["subtasks"][number];
export type Outputs = Record<string, Record<string, unknown>>;

export type HandlerResult =
  | { status: "done"; output: Record<string, unknown>; replan?: string }
  | { status: "waiting_input"; output?: Record<string, unknown> }
  | { status: "failed"; error: string; output?: Record<string, unknown>; replan?: string }
  | { status: "skipped"; error?: string; output?: Record<string, unknown> };
export type Handler = (outputs: Outputs, task: Subtask, plan: TPlan) => HandlerResult | Promise<HandlerResult>;

const SCHEMAS = { Understanding, SearchBrief, ChatMessage } as const;

export function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Hàm kiểm cho done_when. Tên hàm nằm trong kế hoạch, nên agent khác đọc là biết tiêu chí xong. */
export const CHECKS: Record<string, (out: Record<string, unknown>, args: Record<string, unknown>) => boolean> = {
  min_count: (o, a) => ((getPath(o, String(a.path)) as unknown[] | undefined)?.length ?? 0) >= Number(a.min),
  max_count: (o, a) => ((getPath(o, String(a.path)) as unknown[] | undefined)?.length ?? 0) <= Number(a.max),
  no_duplicates: (o, a) => {
    const list = (getPath(o, String(a.path)) as { id: string; duplicate_ids?: string[] }[] | undefined) ?? [];
    const ids = new Set(list.map((l) => l.id));
    return ids.size === list.length && list.every((l) => !(l.duplicate_ids ?? []).some((d) => ids.has(d)));
  },
  each_has: (o, a) => ((getPath(o, String(a.path)) as Record<string, unknown>[] | undefined) ?? []).every((r) => r[String(a.field)] !== undefined),
  has_value: (o, a) => getPath(o, String(a.path)) != null,
  non_empty: (o, a) => String(getPath(o, String(a.path)) ?? "").trim().length > 0,
  no_full_phone: (o, a) => !hasFullPhone(JSON.stringify(getPath(o, String(a.path)) ?? "")),
  zod_valid: (o, a) => SCHEMAS[a.schema as keyof typeof SCHEMAS]?.safeParse(getPath(o, String(a.path))).success ?? false,
  slot_in_options: (o, a) => ((getPath(o, String(a.options)) as string[] | undefined) ?? []).includes(String(getPath(o, String(a.path)))),
  max_questions: (o, a) => {
    const q = getPath(o, "message.question");
    return q == null || (String(q).match(/\?/g)?.length ?? 0) <= Number(a.max);
  },
  confirmation_created: (o, a) => ((getPath(o, String(a.path)) as unknown[] | undefined)?.length ?? 0) >= 1,
  confirmation_executed: () => false, // chỉ cổng xác nhận đánh dấu được
};

const SETTLED = new Set(["done", "skipped", "failed"]);
const WAITING = new Set(["waiting_input", "waiting_confirmation"]);

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`quá thời gian ${ms} ms`)), ms))]);
}

export type ExecOpts = {
  /** Trả kế hoạch mới (version + 1) khi một lý do replan xảy ra; null để giữ kế hoạch cũ. Tối đa 1 lần mỗi lượt. */
  onReplan?: (reason: string, plan: TPlan) => TPlan | null;
};

export async function execute(input: TPlan, handlers: Record<string, Handler>, opts: ExecOpts = {}):
  Promise<{ plan: TPlan; outputs: Outputs; replans: string[] }> {
  let plan = structuredClone(input);
  let outputs: Outputs = {};
  const replans: string[] = [];

  for (;;) {
    const byId = new Map(plan.subtasks.map((t) => [t.id, t]));
    // pending mà có tổ tiên đang chờ người dùng thì coi như "bị chặn"
    const blocked = (t: Subtask): boolean => t.status === "pending" && t.depends_on.some((d) => {
      const x = byId.get(d)!;
      return WAITING.has(x.status) || blocked(x);
    });
    const ready = plan.subtasks.filter((t) => {
      if (t.status !== "pending") return false;
      const deps = t.depends_on.map((d) => byId.get(d)!);
      if (isFinal(t, plan)) {
        // điểm đồng bộ cuối: chạy khi mọi nhánh xong, bỏ qua, thất bại hoặc đang chờ người dùng
        return deps.every((d) => SETTLED.has(d.status) || WAITING.has(d.status) || blocked(d));
      }
      return deps.every((d) => SETTLED.has(d.status));
    });
    if (!ready.length) break;

    let replanTo = null as TPlan | null;
    await Promise.all(ready.map(async (t) => {
      if (t.needs_confirmation) {
        t.status = "waiting_confirmation";
        return;
      }
      const handler = handlers[t.id];
      if (!handler) {
        t.status = "skipped";
        t.error = "chưa có handler";
        return;
      }
      for (let attempt = 0; attempt <= t.on_failure.max_retries; attempt++) {
        t.status = "running";
        let res: HandlerResult;
        try {
          res = await withTimeout(Promise.resolve(handler(outputs, t, plan)), t.budget.timeout_ms);
        } catch (e) {
          res = { status: "failed", error: e instanceof Error ? e.message : "lỗi" };
        }
        if (res.output) outputs[t.id] = res.output;
        if (res.status === "done") {
          const bad = t.done_when.find((c) => !(CHECKS[c.check]?.(res.output, c.args) ?? false));
          if (!bad) {
            t.status = "done";
            t.error = null;
            return;
          }
          t.status = "failed";
          t.error = `chưa đạt ${bad.check}; dự phòng: ${t.on_failure.fallback}`;
        } else {
          t.status = res.status;
          t.error = res.status === "failed" ? `${res.error}; dự phòng: ${t.on_failure.fallback}` : (res.status === "skipped" ? res.error ?? null : null);
        }
        const reason = "replan" in res ? res.replan : undefined;
        if (t.status === "failed" && reason && t.on_failure.replan_when.includes(reason) && opts.onReplan && replans.length === 0) {
          const next = opts.onReplan(reason, plan);
          if (next) {
            replans.push(reason);
            replanTo = next;
          }
          return;
        }
        if (t.status !== "failed") return;
      }
    }));
    if (replanTo) {
      plan = structuredClone(replanTo);
      outputs = {};
    }
  }
  return { plan, outputs, replans };
}

function isFinal(t: Subtask, plan: TPlan): boolean {
  return plan.sync_points[plan.sync_points.length - 1] === t.id;
}
