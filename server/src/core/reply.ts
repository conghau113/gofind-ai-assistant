// Soạn câu trả lời bằng template tiếng Việt (0 token). Chỉ dùng số liệu code đã tính.
// Không chép mô tả tin đăng vào câu trả lời. Văn bản luôn qua maskPhones.
import { randomUUID } from "node:crypto";
import type { TPlan, TSearchBrief } from "../../../shared/contract.ts";
import { formatDate, formatSlot, toVnIso } from "../clock.ts";
import { maskPhones } from "../normalize/phone.ts";
import { formatVnd } from "../normalize/text.ts";
import type { Ambiguity } from "../nlu/normalize.ts";
import { KEYS, type Key } from "./brief.ts";
import { pickQuestion, showValue, type Unclear } from "./clarify.ts";
import type { Outputs } from "./executor.ts";
import type { Kind } from "./planner.ts";
import type { SearchResult, View } from "./search.ts";
import type { TurnCtx } from "./tasks.ts";

const LABEL: Record<Key, string> = {
  areas: "khu vực", budget_max: "ngân sách", budget_min: "giá từ", bedrooms: "phòng ngủ",
  size_min: "diện tích", pet: "thú nuôi", landmark: "mốc", view_date: "ngày xem",
};

function line(l: View, i: number): string {
  const bits = [`${i + 1}. ${l.id} · ${l.title}`, l.area, `${formatVnd(l.price_vnd)}`, `${l.bedrooms} PN`, `${l.size_m2} m²`];
  if (l.distance) bits.push(`~${String(l.distance.km).replace(".", ",")} km tới ${l.distance.place_name}`);
  if (l.price_stale) bits.push("giá cũ");
  return bits.join(" · ");
}

export function renderReply(ctx: TurnCtx, outputs: Outputs, plan: TPlan, kinds: Record<string, Kind>) {
  const get = (k: Kind) => {
    const id = Object.keys(kinds).find((x) => kinds[x] === k);
    return id ? { out: outputs[id], task: plan.subtasks.find((t) => t.id === id)! } : null;
  };
  const brief: TSearchBrief = ctx.brief;
  const goals = ctx.understanding.goals;
  const text: string[] = [];
  const assumptions: string[] = [];
  const unclear: Unclear[] = [];
  let listings: View[] = [];
  let relax: { label: string; action: string; payload: Record<string, unknown> } | null = null;

  const b = get("brief")?.out ?? {};
  assumptions.push(...((b.assumptions as string[]) ?? []));
  const notes = (b.notes as string[]) ?? [];
  const prep = get("prepare_booking");
  const params = prep?.out?.params as { slot: string; message: string | null } | undefined;
  // Vừa chọn giờ (chạy tiếp kế hoạch) và đã lập thẻ: chỉ nói căn, giờ, nháp, thẻ; không lặp lại danh sách
  const focused = ctx.resume && !!params;

  // Mâu thuẫn, giá trị mơ hồ
  for (const k of KEYS) if (brief[k].conflict) unclear.push({ kind: "conflict", key: k, old: brief[k].value, neu: brief[k].conflict!.value });
  const min = brief.budget_min.value, max = brief.budget_max.value;
  if (min && max && brief.budget_min.status !== "missing" && brief.budget_max.status !== "missing" && min > max) unclear.push({ kind: "min_gt_max", min, max });
  for (const a of (b.ambiguities as Ambiguity[]) ?? []) unclear.push({ kind: "ambiguous", amb: a });

  // Giá trị suy ra hoặc đã cũ: luôn nói rõ
  if (!focused) for (const k of KEYS) {
    const c = brief[k];
    if (c.status === "inferred") assumptions.push(`Đang hiểu ${LABEL[k]} là ${showValue(k, c.value)} (suy ra), sửa được ở Search Brief.`);
    if (c.status === "stale" && !(k === "view_date")) assumptions.push(`${LABEL[k][0].toUpperCase()}${LABEL[k].slice(1)} ${showValue(k, c.value)} đã chốt từ lâu, vẫn dùng để tìm.`);
  }

  // Kết quả tìm
  const s = get("search");
  const r = get("rank");
  if (s && !focused) {
    const res = s.out as SearchResult & { check_new: boolean; since: string | null };
    const prefix: Partial<Record<Key, string>> = { budget_max: "tối đa ", budget_min: "từ ", size_min: "từ ", pet: "nuôi " };
    const crit = KEYS.filter((k) => brief[k].status !== "missing" && !["landmark", "view_date"].includes(k))
      .map((k) => (k === "pet" && brief.pet.value === "none" ? "không nuôi thú" : `${prefix[k] ?? ""}${showValue(k, brief[k].value)}`));
    if (res.check_new) {
      text.push(res.since ? `Tin mới từ lần xem trước (${formatSlot(res.since)}), theo nhu cầu đã lưu: ${crit.join(" · ") || "chưa có tiêu chí"}.` : `Đây là lần đầu bạn kiểm tra tin mới, mình liệt kê các căn khớp nhu cầu đã lưu.`);
    } else if (crit.length) {
      text.push(`Tìm theo: ${crit.join(" · ")}.`);
    }
    const top = (r?.out?.top as View[] | undefined) ?? [];
    if (res.matches.length === 0) {
      if (res.check_new && res.since) text.push("Chưa có căn mới nào khớp nhu cầu.");
      else if (res.eliminated_by) text.push(`Không có căn nào khớp. Tiêu chí loại hết tin: ${res.eliminated_by.label}.`);
      else text.push("Không có căn nào khớp.");
      if (res.relax) {
        text.push(`Nếu bỏ tiêu chí ${res.relax.label} thì có ${res.relax.count} căn.`);
        relax = { label: `Bỏ tiêu chí ${res.relax.label}`, action: "remove_brief", payload: { key: res.relax.key } };
      }
    } else {
      text.push(`Có ${res.matches.length} căn khớp${res.merged.length ? ` (đã gộp ${res.merged.length} tin trùng)` : ""}. ${top.length < res.matches.length ? `${top.length} căn tốt nhất` : "Danh sách"}:`);
      text.push(...top.map(line));
      listings = [...top];
    }
    if (res.pet_unknown.length) {
      text.push(`Thêm ${res.pet_unknown.length} căn chưa rõ có nuôi thú được không (cần hỏi chủ): ${res.pet_unknown.map((l) => l.id).join(", ")}.`);
      listings.push(...res.pet_unknown.slice(0, 3));
    }
    if (!brief.areas.value || brief.areas.status === "missing") unclear.push({ kind: "missing", key: "areas" });
    if (!brief.budget_max.value || brief.budget_max.status === "missing") unclear.push({ kind: "missing", key: "budget_max" });
  }

  // Tham chiếu
  const ref = get("resolve_ref");
  if (ref?.task.status === "waiting_input") unclear.push({ kind: "ref", raw: String(ref.out?.raw ?? ""), options: (ref.out?.options as View[]) ?? [] });
  else if (ref?.out?.listing) {
    listings = [ref.out.listing as View];
    if (ref.out.note) text.push(String(ref.out.note));
  }
  const ans = get("answer");
  if (ans?.out?.answer) text.push(String(ans.out.answer));

  // Quãng đường
  const d = get("distance");
  if (d && d.task.status !== "done") {
    if (!notes.some((n) => n.includes("địa điểm")) && brief.landmark.status === "missing") unclear.push({ kind: "missing", key: "landmark" });
  } else if (d && !focused) {
    text.push("Quãng đường là ước tính theo đường chim bay, không phải đường đi thực tế.");
  }

  // Chọn căn, lịch, nháp, thẻ
  const pb = get("pick_best");
  const bestL = pb?.out?.best as View | undefined;
  if (focused && bestL && params) text.push(`Căn ${bestL.id} · ${bestL.title}, giờ xem ${formatSlot(params.slot)}.`);
  else if (bestL) text.push(`Căn được chọn: ${bestL.id}. ${pb!.out!.reason}`);
  else if (pb?.task.status === "failed") text.push(String(pb.out?.reason ?? "Chưa chọn được căn."));
  const t = get("resolve_time");
  if (t?.task.status === "waiting_input") {
    unclear.push({ kind: "time", listing: pb!.out!.best as View, options: (t.out?.options as string[]) ?? [], requested: (t.out?.requested as string | null) ?? null });
  }
  const dr = get("draft");
  if (params) {
    text.push(focused ? "Lịch chỉ được đặt khi bạn bấm Xác nhận trên thẻ bên dưới." : `Đã chuẩn bị lịch xem ${formatSlot(params.slot)}. Lịch chỉ được đặt khi bạn bấm Xác nhận trên thẻ.`);
    if (params.message) text.push(`Nháp tin nhắn cho chủ nhà:\n"${params.message}"`);
  } else if (dr?.out?.draft) {
    text.push(`Nháp tin nhắn cho chủ nhà (điền giờ khi bạn chọn):\n"${dr.out.draft}"`);
  }
  if (goals.includes("send_message") && dr?.out?.draft) text.push("Tin nhắn chỉ được gửi khi bạn bấm Xác nhận trên thẻ gửi tin.");
  const cardError = (prep?.out?.card_error ?? dr?.out?.card_error) as string | null | undefined;
  if (cardError) text.push(`Chưa lập được thẻ: ${cardError}`);
  const confirmationIds = [...((prep?.out?.confirmation_ids as string[]) ?? []), ...((dr?.out?.confirmation_ids as string[]) ?? [])];

  // Tài chính, pháp lý: không bao giờ tự làm
  if (ctx.refused.length) {
    text.push(`Mình không tự làm việc tài chính, pháp lý (${ctx.refused.join(", ")}). Việc này bạn làm trực tiếp với chủ nhà sau khi đã xem nhà và kiểm tra giấy tờ.`);
  }

  // Chưa lọc được, chưa có dữ liệu
  if (ctx.understanding.unsupported.length) text.push(`Mình chưa lọc được theo: ${ctx.understanding.unsupported.join(", ")} (dữ liệu tin không có trường này).`);
  text.push(...notes);
  if (ctx.agreeInChat) text.unshift("Mình chưa đặt lịch hay gửi tin nào. Trả lời trong chat không được tính là xác nhận: bạn bấm nút Xác nhận trên thẻ để thực hiện.");
  else if (goals.includes("smalltalk")) text.unshift("Chào bạn! Mình giúp bạn tìm nhà thuê, so sánh, xem lịch trống và soạn tin cho chủ nhà.");
  if (goals.includes("update_brief") && !s) text.push("Đã cập nhật nhu cầu.");
  if (goals.includes("unclear") && !ctx.refused.length && !ctx.agreeInChat) {
    text.push("Mình chưa hiểu ý bạn.");
    unclear.push({ kind: "intent" });
  }
  const vd = brief.view_date;
  if (vd.status === "stale" && (goals.includes("book_viewing") || goals.includes("check_slots"))) {
    assumptions.push(`Ngày xem đã lưu (${formatDate(String(vd.value))}) đã qua nên chưa dùng.`);
  }

  const q = pickQuestion(unclear, brief);
  assumptions.push(...q.assumptions);
  return {
    message: {
      id: `m_${randomUUID()}`,
      role: "assistant",
      mode: "code",
      confirmation_ids: confirmationIds,
      created_at: toVnIso(),
      text: maskPhones(text.join("\n") || (q.question ? "" : unclear.some((u) => u.kind === "ref") ? "Mình chưa có danh sách căn nào để chọn. Bạn tìm theo nhu cầu trước rồi chọn căn nhé." : "Mình chưa có gì để trả lời.")),
      assumptions: [...new Set(assumptions)].map(maskPhones),
      question: q.question,
      // không có câu hỏi nào thì vẫn đưa nút gợi ý nới tiêu chí
      quick_replies: q.question === null && relax ? [relax] : q.quick_replies,
      listings,
      plan_id: plan.id,
    },
  };
}
