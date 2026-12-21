// Dựng EvalLog (định dạng của đề) từ CallLog và nhật ký lượt. Không chứa API Key hay SĐT đầy đủ:
// CallLog không bao giờ ghi body/header, kế hoạch chỉ chứa dữ liệu đã che.
import type { TEvalLog } from "../../../shared/contract.ts";
import { allCalls, allTurns, providerInfo, runId, type CallLogRow } from "./gateway.ts";

type TaskLog = TEvalLog["tasks"][number] & {
  turns: { turn: number; duration_ms: number; plan_id: string | null; plan_version: number | null; tokens: number }[];
  by_agent: Record<string, { calls: number; input_tokens: number; output_tokens: number }>;
  by_turn: Record<string, { calls: number; input_tokens: number; output_tokens: number }>;
};

type PlanLike = { id: string; version: number; subtasks: { id: string; status: string; tokens_used: number; budget: { input_tokens: number; output_tokens: number } }[] };

const add = (m: Record<string, { calls: number; input_tokens: number; output_tokens: number }>, k: string, c: CallLogRow) => {
  const x = (m[k] ??= { calls: 0, input_tokens: 0, output_tokens: 0 });
  x.calls++;
  x.input_tokens += c.input_tokens;
  x.output_tokens += c.output_tokens;
};

export function evalLog(): TEvalLog & { tasks: TaskLog[] } {
  const calls = allCalls();
  const turns = allTurns();
  const ids = [...new Set([...turns.map((t) => t.task_id), ...calls.map((c) => c.task_id)])];
  const info = providerInfo();
  const lastCall = calls[calls.length - 1];
  return {
    run_id: runId(),
    model: info.model || lastCall?.model || "",
    provider_host: info.provider_host || lastCall?.provider_host || "",
    tasks: ids.map((task_id): TaskLog => {
      const tc = calls.filter((c) => c.task_id === task_id);
      const tt = turns.filter((t) => t.task_id === task_id);
      const lastPlan = [...tt].reverse().find((t) => t.plan)?.plan as PlanLike | undefined;
      const by_agent = {}, by_turn = {};
      for (const c of tc) {
        add(by_agent, c.agent, c);
        add(by_turn, String(c.turn), c);
      }
      const input = tc.reduce((a, c) => a + c.input_tokens, 0);
      const output = tc.reduce((a, c) => a + c.output_tokens, 0);
      return {
        task_id,
        duration_ms: tt.reduce((a, t) => a + t.duration_ms, 0),
        plan: lastPlan ?? null,
        // nhiệm vụ con của kế hoạch cuối; từng lượt xem ở "turns"
        subtasks: (lastPlan?.subtasks ?? []).map((s) => ({
          id: s.id, status: s.status as TEvalLog["tasks"][number]["subtasks"][number]["status"],
          tokens_used: s.tokens_used, token_budget: s.budget.input_tokens + s.budget.output_tokens,
        })),
        calls: tc.map((c) => ({ ...c })),
        totals: { calls: tc.length, input_tokens: input, output_tokens: output, total_tokens: input + output },
        turns: tt.map((t) => {
          const p = t.plan as PlanLike | null;
          return {
            turn: t.turn, duration_ms: t.duration_ms, plan_id: p?.id ?? null, plan_version: p?.version ?? null,
            tokens: tc.filter((c) => c.turn === t.turn).reduce((a, c) => a + c.input_tokens + c.output_tokens, 0),
          };
        }),
        by_agent, by_turn,
      };
    }),
  };
}
