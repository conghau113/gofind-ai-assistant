// Một lượt chat: hiểu câu -> dựng kế hoạch -> chạy -> trả lời.
// Hiểu câu: rules trước (0 token). Rules không hiểu và đã cấu hình model thì gọi model qua gateway (một lần, retry có trần).
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { ChatBody, TChatMessage, TPlan, TUnderstanding } from "../../../shared/contract.ts";
import { toVnIso } from "../clock.ts";
import { audit, listConfirmations } from "../actions/confirm.ts";
import { decide, financeLegalRequests } from "../actions/policy.ts";
import { maskPhones } from "../normalize/phone.ts";
import { fold } from "../normalize/text.ts";
import { parseRules } from "../nlu/rules.ts";
import { newTurnMeter, nextTurn, ready as modelReady, recordTurn, subMeter } from "../llm/gateway.ts";
import { understandWithModel } from "../llm/understand.ts";
import { taskId, viewer } from "../state.ts";
import { confirmKey, editKey, KEYS, loadBrief, removeKey, saveBrief, setLastChecked, type Key } from "./brief.ts";
import { execute } from "./executor.ts";
import { buildPlan, UNDERSTAND_BUDGET } from "./planner.ts";
import { renderReply } from "./reply.ts";
import { saveLastResults, saveMessage, savePlan, sessionState, type Pending } from "./session.ts";
import { makeHandlers, type TurnCtx } from "./tasks.ts";
import type { View } from "./search.ts";

type Body = z.infer<typeof ChatBody>;

const U = (goals: TUnderstanding["goals"], extra: Partial<TUnderstanding> = {}): TUnderstanding =>
  ({ goals, top_n: null, criteria: [], listing_ref: null, time_raw: null, question: null, unsupported: [], ...extra });

const AGREE = /^(ok|oke|okay|dong y|xac nhan|chot|dat di|gui di|yes|duoc|uh|u)\b/;

/** Model là nguồn chính khi luật chưa phủ hết câu, nhưng không được làm mất phần luật đã hiểu chắc:
 * tiêu chí luật tìm được mà model không nhắc tới thì giữ; goals hợp lại (bỏ "unclear" nếu còn goal khác). */
export function mergeUnderstanding(model: TUnderstanding, rules: TUnderstanding): TUnderstanding {
  const keys = new Set(model.criteria.map((c) => c.key));
  const all = [...new Set([...model.goals, ...rules.goals])].filter((g) => g !== "unclear");
  const goals = all.length > 1 ? all.filter((g) => g !== "smalltalk") : all;
  return {
    ...model,
    goals: goals.length ? goals : ["unclear"],
    top_n: model.top_n ?? rules.top_n,
    criteria: [...model.criteria, ...rules.criteria.filter((c) => !keys.has(c.key))],
    listing_ref: model.listing_ref ?? rules.listing_ref,
    time_raw: model.time_raw ?? rules.time_raw,
    question: model.question ?? rules.question,
    unsupported: [...new Set([...model.unsupported, ...rules.unsupported])].slice(0, 6),
  };
}

// Cả câu chỉ là lời đồng ý ("ok", "đồng ý nhé", "ok đặt đi", "được rồi"): không có tiêu chí, không có ý định mới.
const AGREE_ONLY = /^(?:ok|oke|okay|dong y|xac nhan|chot|yes|duoc|uh|u|vang|chuan)(?: (?:nhe|nha|luon|di|roi|ban|a|thoi|lam|dat|gui|vay|the|duoc|lich))*$/;
const agreeOnly = (t: string) => AGREE_ONLY.test(fold(t).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim());

const isKey = (k: unknown): k is Key => typeof k === "string" && (KEYS as readonly string[]).includes(k);

export async function handleChat(sessionId: string, body: Body): Promise<void> {
  const { user_id: userId } = viewer();
  const t0 = Date.now();
  const turn = nextTurn();
  const meter = newTurnMeter();
  let s1Tokens = 0;
  let usedModel = false;   // lượt này hiểu câu bằng model
  let mockMode = false;    // rules không hiểu, chưa cấu hình model
  let modelNote: string | null = null;
  let agreeResume = false; // "ok" khi đang chờ trả lời: chỉ nhắc lại câu hỏi, không lặp cả danh sách
  const st = sessionState(sessionId);
  let brief = loadBrief(userId);
  const userText = maskPhones(body.message ?? body.quick_reply!.label).slice(0, 4000);
  const userMsg: TChatMessage = {
    id: `m_${randomUUID()}`, role: "user", text: userText, assumptions: [], question: null, quick_replies: [],
    listings: [], confirmation_ids: [], plan_id: null, mode: "code", created_at: toVnIso(),
  };
  saveMessage(sessionId, userMsg);

  // Tài chính/pháp lý: hỏi cổng policy, luôn bị từ chối, ghi audit. Phần còn lại của câu vẫn làm bình thường.
  const refused = body.message ? financeLegalRequests(userText).filter((r) => decide(r.action) === "refuse") : [];
  for (const r of refused) audit(`${r.action}.request`, { request: r.label }, "refused");
  // "ok", "đồng ý" gõ trong chat không bao giờ là xác nhận: chỉ nút trên thẻ
  const agreeInChat = !!body.message && AGREE.test(fold(userText)) && listConfirmations(sessionId).some((c) => c.status === "pending");

  let understanding: TUnderstanding;
  let pending: Pending | null = null; // != null: chạy tiếp kế hoạch đang chờ
  let apply: TUnderstanding["criteria"] = []; // tiêu chí của lượt này cần áp vào Brief
  const waiting = st.pending;

  if (body.quick_reply) {
    const { action, payload } = body.quick_reply;
    if ((action === "set_brief" || action === "resolve_conflict") && isKey(payload.key)) {
      brief = editKey(brief, payload.key, payload.value, "quick_reply", userMsg.id);
      saveBrief(userId, brief);
      pending = waiting;
      understanding = waiting?.understanding ?? U(["search"]);
    } else if (action === "remove_brief" && isKey(payload.key)) {
      brief = removeKey(brief, payload.key);
      saveBrief(userId, brief);
      pending = waiting;
      understanding = waiting?.understanding ?? U(["search"]);
    } else if (action === "confirm_inferred" && isKey(payload.key)) {
      brief = confirmKey(brief, payload.key, userMsg.id);
      saveBrief(userId, brief);
      understanding = U(["search"]);
    } else if (action === "pick_slot" && typeof payload.slot === "string" && typeof payload.listing_id === "string") {
      if (waiting) pending = { ...waiting, chosen: { ...waiting.chosen, slot: payload.slot, listing_id: waiting.chosen.listing_id } };
      understanding = waiting?.understanding ?? U(["book_viewing"], { listing_ref: payload.listing_id });
      if (!waiting) pending = { understanding, request: userText, plan_id: "", version: 0, chosen: { slot: payload.slot, listing_id: payload.listing_id } };
    } else if (action === "pick_listing" && typeof payload.listing_id === "string") {
      if (waiting) pending = { ...waiting, chosen: { ...waiting.chosen, listing_id: payload.listing_id } };
      understanding = waiting?.understanding ?? U(["ask_listing"], { listing_ref: payload.listing_id });
    } else if (action === "intent" && typeof payload.goal === "string") {
      understanding = U([payload.goal as TUnderstanding["goals"][number]]);
    } else {
      understanding = U(["unclear"]);
    }
  } else if (agreeOnly(userText)) {
    // Câu chỉ có lời đồng ý: không mang tiêu chí mới, không gọi model, không bao giờ là xác nhận.
    if (!agreeInChat && waiting) {
      pending = waiting; // hỏi lại câu đang chờ (vd khung giờ) kèm nút
      agreeResume = true;
      understanding = waiting.understanding;
      modelNote = "Mình chưa đặt lịch hay gửi tin nào. Bạn trả lời câu hỏi bên dưới (bấm nút hoặc gõ) để mình làm tiếp.";
    } else {
      understanding = U([agreeInChat ? "smalltalk" : "unclear"]);
    }
  } else {
    const rules = parseRules(userText);
    understanding = rules.understanding;
    if (!rules.complete && modelReady() && refused.length === 0) {
      const r = await understandWithModel(userText, brief, turn, subMeter(meter, UNDERSTAND_BUDGET));
      s1Tokens = r.tokens;
      if (r.ok) {
        understanding = mergeUnderstanding(r.value, rules.understanding);
        usedModel = true;
      } else {
        modelNote = `Không dùng được model (${r.message}), mình đọc câu bằng luật sẵn có nên có thể sót ý.`;
      }
    } else if (!rules.complete) {
      mockMode = !modelReady(); // có model nhưng không gọi (vd câu tài chính bị từ chối) thì vẫn là "code"
      if (rules.leftover.length && refused.length === 0) {
        modelNote = `Mình chưa hiểu hết câu (còn: ${rules.leftover.join(", ")}). Đang dùng phần luật đọc được.`;
      }
    }
    // Câu nói rõ ý đổi ("đổi sang", "chuyển sang", "đổi thành"): mọi tiêu chí trong câu là op=change, không phụ thuộc model gắn nhãn
    if (/\b(doi|chuyen) (sang|thanh|qua)\b/.test(fold(userText))) {
      understanding = { ...understanding, criteria: understanding.criteria.map((c) => (c.op === "set" ? { ...c, op: "change" } : c)) };
    }
    // Hỏi về một căn ("căn thứ 2 có nuôi chó được không") không phải nhu cầu mới: không đổi Brief, không sinh mâu thuẫn
    if (understanding.listing_ref && understanding.question && understanding.goals.every((g) => g === "ask_listing")) {
      understanding = { ...understanding, criteria: [] };
    }
    // Câu trả lời ngắn cho câu hỏi đang chờ: "9h", "căn thứ 2"
    const onlyTime = understanding.time_raw && understanding.goals.every((g) => g === "book_viewing") &&
      understanding.criteria.every((c) => c.key === "view_date") && !understanding.listing_ref;
    const onlyRef = understanding.listing_ref && understanding.goals.every((g) => g === "ask_listing") && !understanding.question;
    if (waiting && onlyTime) {
      // chạy tiếp kế hoạch gốc; chỉ áp tiêu chí mới của câu này (ngày xem nếu có), giờ lấy từ câu này
      apply = understanding.criteria;
      pending = waiting;
      understanding = { ...waiting.understanding, time_raw: understanding.time_raw };
    } else if (waiting && onlyRef) {
      apply = [];
      pending = { ...waiting, chosen: { ...waiting.chosen, listing_id: understanding.listing_ref! } };
      understanding = waiting.understanding;
    } else {
      apply = understanding.criteria;
    }
  }

  const resume = pending !== null && pending.plan_id !== "";
  const hasRef = !!(understanding.listing_ref || pending?.chosen.listing_id);
  const { plan, kinds } = buildPlan({
    understanding,
    request: resume ? pending!.request : userText,
    taskId: taskId(),
    planId: resume ? pending!.plan_id : undefined,
    version: resume ? pending!.version + 1 : 1,
    hasRef,
  });

  plan.subtasks[0].tokens_used = s1Tokens; // S1 luôn là bước hiểu câu

  const ctx: TurnCtx = {
    userId, sessionId, refused: refused.map((r) => r.label), agreeInChat, messageId: userMsg.id, understanding, brief, apply, resume,
    chosen: pending?.chosen ?? {},
    lastResults: st.lastResults,
    turn, meter,
    render: (outputs, p, k) => renderReply(ctx, outputs, p, k),
  };
  const result = await execute(plan, makeHandlers(ctx, plan, kinds));
  const out = result.outputs[result.plan.subtasks.find((t) => kinds[t.id] === "reply")!.id];
  const msg = (out?.message as TChatMessage | undefined) ?? fallbackMessage(result.plan);
  const answerByModel = Object.entries(kinds).some(([id, k]) => k === "answer" && result.outputs[id]?.model === true);
  msg.mode = usedModel || answerByModel ? "llm" : mockMode ? "mock" : "code";
  if (modelNote) msg.text = `${modelNote}
${msg.text}`;
  if (agreeResume && msg.question) {
    msg.text = modelNote!;
    msg.listings = [];
  }

  saveMessage(sessionId, msg);
  const shown = msg.listings.map((l: View) => l.id);
  if (shown.length && !kindsHas(kinds, "resolve_ref")) saveLastResults(sessionId, shown);
  if (Object.values(kinds).includes("search")) setLastChecked(userId, toVnIso());
  recordTurn(turn, Date.now() - t0, result.plan);
  const stillWaiting = result.plan.subtasks.some((t) => t.status === "waiting_input");
  savePlan(sessionId, result.plan, stillWaiting ? {
    understanding, request: plan.request, plan_id: result.plan.id, version: result.plan.version, chosen: ctx.chosen,
  } : null);
}

const kindsHas = (kinds: Record<string, string>, k: string) => Object.values(kinds).includes(k);

function fallbackMessage(plan: TPlan): TChatMessage {
  return {
    id: `m_${randomUUID()}`, role: "assistant", text: "Có lỗi khi soạn câu trả lời. Bạn thử lại giúp mình.", assumptions: [], question: null,
    quick_replies: [], listings: [], confirmation_ids: [], plan_id: plan.id, mode: "code", created_at: toVnIso(),
  };
}
