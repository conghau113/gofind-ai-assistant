// Handler cho từng loại nhiệm vụ con. Toàn bộ là code; chưa gọi model ở bước B2.
// Nội dung tin đăng (mô tả...) chỉ là dữ liệu: không handler nào đọc nó như chỉ dẫn.
import type { TPlan, TSearchBrief, TUnderstanding } from "../../../shared/contract.ts";
import { formatSlot, vnDate } from "../clock.ts";
import { createConfirmation, GateError } from "../actions/confirm.ts";
import { viewById } from "../data/repo.ts";
import { askListing } from "../llm/ask.ts";
import { ready as modelReady, subMeter, type TurnMeter } from "../llm/gateway.ts";
import { maskPhones } from "../normalize/phone.ts";
import { fold, formatVnd } from "../normalize/text.ts";
import { normalizeCriteria, type Ambiguity } from "../nlu/normalize.ts";
import { applyUpdates, getLastChecked, saveBrief, usable } from "./brief.ts";
import { KEY_LABEL, showValue } from "./clarify.ts";
import type { Handler, Outputs } from "./executor.ts";
import type { Kind } from "./planner.ts";
import { topNFor } from "./planner.ts";
import { freeSlots, PET_LABEL, pickBest, rank, search, type SearchResult, type View } from "./search.ts";

export type TurnCtx = {
  userId: string;
  sessionId: string;
  refused: string[];              // việc tài chính/pháp lý người dùng vừa yêu cầu: luôn từ chối
  agreeInChat: boolean;           // "ok", "đồng ý" trong chat khi đang có thẻ chờ: KHÔNG phải xác nhận
  messageId: string;
  understanding: TUnderstanding;
  brief: TSearchBrief;
  apply: TUnderstanding["criteria"]; // tiêu chí của lượt này cần áp vào Brief (chạy tiếp thì chỉ phần mới)
  resume: boolean;
  chosen: { slot?: string; listing_id?: string; time?: string; dates?: string[] | null };
  lastResults: string[];
  turn: number;                   // số lượt trong nhiệm vụ (CallLog.turn)
  meter: TurnMeter;               // trần số lần gọi model của cả lượt
  render: (outputs: Outputs, plan: TPlan, kinds: Record<string, Kind>) => Record<string, unknown>;
};

const PLACEHOLDER = "[giờ xem]";
const idOf = (kinds: Record<string, Kind>, k: Kind) => Object.keys(kinds).find((id) => kinds[id] === k);

/** "căn thứ 2", "căn đầu", "căn rẻ nhất", "L005" -> id trong danh sách vừa hiển thị. */
export function resolveRef(ref: string, last: string[]): string | null {
  const f = fold(ref);
  const id = ref.match(/\b[Ll]\d{3,}\b/)?.[0]?.toUpperCase();
  if (id) return viewById(id) ? id : null;
  if (!last.length) return null;
  const words: Record<string, number> = { nhat: 1, mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5 };
  const n = f.match(/\b(?:thu|so) ?(\d+|nhat|hai|ba|bon|tu|nam)\b/)?.[1];
  if (n) {
    const i = (/\d/.test(n) ? Number(n) : words[n]) - 1;
    return last[i] ?? null;
  }
  if (/\bdau\b/.test(f)) return last[0];
  if (/\bcuoi\b/.test(f)) return last[last.length - 1];
  const views = last.map((x) => viewById(x)).filter((v): v is View => !!v);
  if (/re nhat/.test(f)) return [...views].sort((a, b) => a.price_vnd - b.price_vnd)[0]?.id ?? null;
  if (/dat nhat/.test(f)) return [...views].sort((a, b) => b.price_vnd - a.price_vnd)[0]?.id ?? null;
  if (/\b(do|nay|vua roi)\b/.test(f) && last.length === 1) return last[0];
  return null;
}

const NO_FIELD = "dữ liệu tin không có thông tin này, bạn nên hỏi trực tiếp chủ nhà.";

/** Trả lời bằng trường dữ liệu có cấu trúc. Không bao giờ chép mô tả tin vào câu trả lời. */
function answerFromFields(l: View, question: string | null): string {
  const q = fold(question ?? "");
  const head = `${l.id} · ${l.title}`;
  if (!q) return `${head}: ${l.area}, ${formatVnd(l.price_vnd)}/tháng, ${l.bedrooms} PN, ${l.size_m2} m², thú nuôi: ${petPolicy(l.pet_policy)}.`;
  if (/\b(meo|cho|thu|pet|nuoi)\b/.test(q)) return `${head}: thú nuôi ${petPolicy(l.pet_policy)}.`;
  if (/\b(gia|bao nhieu tien|tien thue|bao nhieu)\b/.test(q)) return `${head}: ${formatVnd(l.price_vnd)}/tháng${l.price_stale ? " (giá cũ, nên hỏi lại chủ)" : ""}.`;
  if (/\b(phong ngu|pn|may phong)\b/.test(q)) return `${head}: ${l.bedrooms} phòng ngủ.`;
  if (/\b(dien tich|rong|m2)\b/.test(q)) return `${head}: ${l.size_m2} m².`;
  if (/\b(o dau|dia chi|khu nao|cho nao)\b/.test(q)) return `${head}: ${l.area}${l.address_hint ? `, ${l.address_hint}` : ""}.`;
  if (/\b(lich|xem|gio|khi nao)\b/.test(q)) return `${head}: ${l.viewing_slots.length ? `còn trống ${l.viewing_slots.slice(0, 5).map(formatSlot).join(", ")}` : "chưa có lịch trống"}.`;
  return `${head}: ${NO_FIELD}`;
}

const petPolicy = (p: string) => ({ none: "không cho nuôi", cat_ok: "cho nuôi mèo", dog_ok: "cho nuôi chó", all_ok: "cho nuôi chó và mèo", unknown: "chưa rõ, cần hỏi chủ" } as Record<string, string>)[p] ?? p;

function draftFor(l: View, brief: TSearchBrief): string {
  const pet = usable(brief, "pet");
  const petLine = pet && pet !== "none" ? ` Em có nuôi ${PET_LABEL[pet]}, anh/chị xác nhận giúp em là nuôi được nhé.` : "";
  return maskPhones(`Chào ${l.contact.name}, em thấy tin "${l.title}" (${l.area}, ${formatVnd(l.price_vnd)}/tháng). Em muốn hẹn xem nhà vào ${PLACEHOLDER}.${petLine} Em cảm ơn ạ.`);
}

/** Chưa có giờ thì thay chỗ trống bằng câu hỏi giờ, để tin gửi đi không còn "[giờ xem]". */
export function fillTime(draft: string, slot: string | null): string {
  return draft.replace(PLACEHOLDER, slot ? formatSlot(slot) : "thời gian anh/chị tiện");
}

export function makeHandlers(ctx: TurnCtx, plan: TPlan, kinds: Record<string, Kind>): Record<string, Handler> {
  const o = (outputs: Outputs, k: Kind) => {
    const id = idOf(kinds, k);
    return id ? outputs[id] : undefined;
  };
  /** Lập một thẻ xác nhận gắn với nhiệm vụ con cam kết tương ứng trong kế hoạch. */
  const makeCard = (action: "book_viewing" | "send_message", params: { listing_id: string; slot: string | null; message: string | null }, options: string[]) => {
    try {
      const c = createConfirmation({ sessionId: ctx.sessionId, action, params, slotOptions: options, planId: plan.id, subtaskId: idOf(kinds, action === "book_viewing" ? "book" : "send") });
      return { ids: [c.id], error: null as string | null };
    } catch (e) {
      if (e instanceof GateError) return { ids: [] as string[], error: e.message };
      throw e;
    }
  };
  const listSrc = (outputs: Outputs): View[] => ((o(outputs, "rank") ?? o(outputs, "resolve_ref"))?.top as View[] | undefined) ?? [];

  const H: Record<Kind, Handler> = {
    understand: () => ({ status: "done", output: { understanding: ctx.understanding } }),

    brief: () => {
      const n = normalizeCriteria({ ...ctx.understanding, criteria: ctx.apply }, ctx.messageId);
      const r = applyUpdates(ctx.brief, n.updates);
      ctx.brief = r.brief;
      const { conflicts, kept, replaced } = r;
      if (n.updates.length) saveBrief(ctx.userId, ctx.brief);
      // chạy tiếp: tiêu chí mơ hồ đã có giá trị (người dùng vừa chọn) thì không hỏi lại
      const ambiguities: Ambiguity[] = n.ambiguities.filter((a) => !(ctx.resume && ctx.brief[a.key].status !== "missing"));
      // khoảng ngày ("cuối tuần") giữ qua lượt chạy tiếp; câu mới có ngày cụ thể thì bỏ khoảng cũ
      if (n.dates) ctx.chosen.dates = n.dates;
      else if (n.updates.some((u) => u.key === "view_date")) ctx.chosen.dates = null;
      return {
        status: "done",
        output: {
          brief: ctx.brief,
          // giá trị ước chừng không ghi đè giá trị đã chốt: nói rõ là vẫn giữ giá trị cũ
          assumptions: [
            ...n.assumptions.filter((a) => !kept.includes(a.key)).map((a) => a.text),
            ...(replaced.length ? [`Câu này đổi nhiều tiêu chí đã chốt nên mình dùng giá trị mới: ${replaced.map((x) => `${KEY_LABEL[x.key]} ${showValue(x.key, x.from)} → ${showValue(x.key, ctx.brief[x.key].value)}`).join("; ")}. Muốn giữ giá trị cũ thì sửa ở Search Brief.`] : []),
            ...kept.map((k) => `Vẫn giữ ${showValue(k, ctx.brief[k].value)} đã chốt cho ${k === "budget_max" ? "ngân sách" : "tiêu chí này"}; câu vừa rồi chưa đủ rõ để đổi. Sửa ở Search Brief nếu muốn.`),
          ],
          notes: n.notes, ambiguities, conflicts, kept, time: ctx.chosen.time ?? n.time,
        },
      };
    },

    search: () => {
      const checkNew = ctx.understanding.goals.includes("check_new");
      const since = checkNew ? getLastChecked(ctx.userId) : null;
      const r = search(ctx.brief, { newSince: since });
      const output = { ...r, check_new: checkNew, since };
      return r.matches.length ? { status: "done", output } : { status: "failed", error: "0 tin khớp", output, replan: "zero_results" };
    },

    rank: (outputs) => {
      const s = o(outputs, "search") as SearchResult | undefined;
      if (!s) return { status: "skipped", error: "không có kết quả tìm" };
      const top = rank(s.matches, ctx.brief, topNFor(ctx.understanding));
      return { status: "done", output: { top, pet_unknown: s.pet_unknown } };
    },

    resolve_ref: () => {
      const ref = ctx.chosen.listing_id ?? ctx.understanding.listing_ref ?? "";
      // Phiên chưa hiện danh sách nào: tự tìm theo Brief đã lưu (code, 0 token) rồi mới lấy "căn thứ N" từ đó
      let list = ctx.lastResults;
      let fromBrief = false;
      if (!list.length) {
        list = rank(search(ctx.brief).matches, ctx.brief, 5).map((v) => v.id);
        fromBrief = list.length > 0;
      }
      const id = resolveRef(ref, list);
      const l = id ? viewById(id, { landmarkId: usable(ctx.brief, "landmark") }) : null;
      if (!l) {
        const options = list.map((x) => viewById(x)).filter((v): v is View => !!v);
        return { status: "waiting_input", output: { options, raw: ref } };
      }
      const note = fromBrief && !/^l\d/i.test(ref.trim()) ? `Chưa có danh sách nào trong phiên này nên mình tìm theo nhu cầu đã lưu; "${ref}" là ${l.id}.` : null;
      return { status: "done", output: { top: [l], listing: l, note } };
    },

    answer: async (outputs, task) => {
      const l = o(outputs, "resolve_ref")?.listing as View | undefined;
      if (!l) return { status: "skipped", error: "chưa rõ căn nào" };
      const byFields = answerFromFields(l, ctx.understanding.question);
      // Có trường dữ liệu thì trả bằng code. Không có thì hỏi model với đúng một căn (đã che số); không cấu hình model thì thôi.
      if (!byFields.endsWith(NO_FIELD) || !ctx.understanding.question || !modelReady()) return { status: "done", output: { answer: byFields } };
      const r = await askListing(l, ctx.understanding.question, task.id, ctx.turn, subMeter(ctx.meter, task.budget));
      task.tokens_used += r.tokens;
      if (r.ok) return { status: "done", output: { answer: `${l.id} · ${l.title}: ${r.value} (model đọc mô tả tin, nên kiểm lại với chủ nhà)`, model: true } };
      const why = r.reason === "budget" ? "đã hết ngân sách gọi model của lượt này" : r.message;
      return { status: "done", output: { answer: `${byFields} (Chưa đọc được mô tả tin: ${why}.)` } };
    },

    distance: (outputs) => {
      const top = listSrc(outputs);
      const rows = top.filter((l) => l.distance).map((l) => ({ listing_id: l.id, km: l.distance!.km, estimated: true }));
      const place = top.find((l) => l.distance)?.distance ?? null;
      if (!rows.length) return { status: "failed", error: top.length ? "chưa có mốc trong dữ liệu" : "không có căn nào", output: { rows, place } };
      return { status: "done", output: { rows, place } };
    },

    slots: (outputs) => {
      const dates = viewDates(ctx);
      const slots = listSrc(outputs).map((l) => ({ listing_id: l.id, slots: freeSlots(l, dates) }));
      return { status: "done", output: { slots, dates } };
    },

    pick_best: (outputs) => {
      const top = listSrc(outputs);
      if (!top.length) return { status: "skipped", error: "không có căn nào để chọn" };
      const dates = viewDates(ctx);
      const slots = (o(outputs, "slots")?.slots as { listing_id: string; slots: string[] }[] | undefined) ??
        top.map((l) => ({ listing_id: l.id, slots: freeSlots(l, null) }));
      const needSlot = idOf(kinds, "slots") !== undefined;
      const r = needSlot ? pickBest(top, slots, dates) : { best: top[0], slots: freeSlots(top[0], null), reason: `${top[0].id} xếp đầu.` };
      if (!r.best) return { status: "failed", error: r.reason, output: { ...r, dates }, replan: "no_slot_any_top" };
      return { status: "done", output: { ...r, dates } };
    },

    draft: (outputs) => {
      const best = o(outputs, "pick_best")?.best as View | undefined;
      if (!best) return { status: "skipped", error: "chưa chọn được căn" };
      const draft = draftFor(best, ctx.brief);
      // "gửi tin" mà không đặt lịch: lập thẻ gửi tin ngay (chưa gửi). Có đặt lịch thì đợi có giờ, thẻ lập ở prepare_booking.
      const wantSend = ctx.understanding.goals.includes("send_message") && !ctx.understanding.goals.includes("book_viewing");
      if (!wantSend) return { status: "done", output: { draft, listing_id: best.id } };
      const card = makeCard("send_message", { listing_id: best.id, slot: null, message: fillTime(draft, null) }, []);
      return { status: "done", output: { draft, listing_id: best.id, confirmation_ids: card.ids, card_error: card.error } };
    },

    resolve_time: (outputs) => {
      const pb = o(outputs, "pick_best");
      const best = pb?.best as View | undefined;
      if (!best) return { status: "skipped", error: "chưa chọn được căn" };
      const options = (pb?.slots as string[] | undefined)?.length ? (pb!.slots as string[]) : freeSlots(best, null);
      const time = o(outputs, "brief")?.time as string | null | undefined;
      const chosen = ctx.chosen.slot && options.includes(ctx.chosen.slot) ? ctx.chosen.slot
        : time ? options.find((s) => formatSlot(s).endsWith(time)) : undefined;
      if (chosen) return { status: "done", output: { slot: chosen, options, listing_id: best.id } };
      return { status: "waiting_input", output: { options, listing_id: best.id, requested: time ?? null } };
    },

    prepare_booking: (outputs) => {
      const best = o(outputs, "pick_best")?.best as View | undefined;
      const slot = o(outputs, "resolve_time")?.slot as string | undefined;
      if (!best || !slot) return { status: "skipped", error: "thiếu căn hoặc giờ" };
      const draft = o(outputs, "draft")?.draft as string | undefined;
      const message = draft ? fillTime(draft, slot) : null;
      const options = (o(outputs, "resolve_time")?.options as string[] | undefined) ?? [];
      // Lập thẻ qua cổng xác nhận, KHÔNG thực thi. Đặt lịch và gửi tin là hai thẻ riêng.
      const book = makeCard("book_viewing", { listing_id: best.id, slot, message: null }, options);
      const send = ctx.understanding.goals.includes("send_message") && message
        ? makeCard("send_message", { listing_id: best.id, slot, message }, options) : { ids: [], error: null };
      const output = { params: { listing_id: best.id, slot, message }, confirmation_ids: [...book.ids, ...send.ids], card_error: book.error ?? send.error };
      if (book.error) return { status: "failed", error: book.error, output, replan: "slot_taken" };
      return { status: "done", output };
    },

    book: () => ({ status: "waiting_input" }), // không bao giờ được gọi: executor chặn needs_confirmation
    send: () => ({ status: "waiting_input" }),

    reply: (outputs, _t, current) => ({ status: "done", output: ctx.render(outputs, current, kinds) }), // trạng thái lấy từ kế hoạch đang chạy
  };
  return Object.fromEntries(plan.subtasks.map((t) => [t.id, H[kinds[t.id]]]));
}

/** Ngày xem dùng được: view_date đã qua (stale vì quá ngày) thì không dùng, phải hỏi lại. */
export function viewDate(brief: TSearchBrief): string | null {
  const v = usable(brief, "view_date");
  return v && v >= vnDate() ? v : null;
}

/** Các ngày xem của lượt này: khoảng "cuối tuần" nếu có, không thì view_date của Brief. */
function viewDates(ctx: TurnCtx): string[] | null {
  if (ctx.chosen.dates?.length) return ctx.chosen.dates.filter((d) => d >= vnDate());
  const d = viewDate(ctx.brief);
  return d ? [d] : null;
}
