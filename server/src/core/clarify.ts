// Chọn TỐI ĐA MỘT câu hỏi. Ưu tiên: mâu thuẫn > tham chiếu/giờ đang chặn hành động > thiếu bắt buộc > giá trị mơ hồ > ý định mơ hồ.
// Chỗ không hỏi thì làm tiếp và ghi thành giả định. Nút bấm nhanh lấy từ dữ liệu thật.
import type { z } from "zod";
import type { QuickReply, TSearchBrief } from "../../../shared/contract.ts";
import { formatDate, formatSlot } from "../clock.ts";
import { activeAreas, places } from "../data/repo.ts";
import { formatVnd } from "../normalize/text.ts";
import type { Ambiguity } from "../nlu/normalize.ts";
import { editKey, removeKey, type Key } from "./brief.ts";
import { search, type View } from "./search.ts";

type QR = z.infer<typeof QuickReply>;

export type Unclear =
  | { kind: "conflict"; key: Key; old: unknown; neu: unknown }
  | { kind: "min_gt_max"; min: number; max: number }
  | { kind: "ref"; raw: string; options: View[] }
  | { kind: "time"; listing: View; options: string[]; requested: string | null }
  | { kind: "missing"; key: "areas" | "budget_max" | "landmark" }
  | { kind: "ambiguous"; amb: Ambiguity }
  | { kind: "intent" };

const PRIORITY: Record<Unclear["kind"], number> = { conflict: 1, min_gt_max: 1, ref: 2, time: 2, missing: 3, ambiguous: 4, intent: 5 };
const MISSING_ORDER = { areas: 0, budget_max: 1, landmark: 2 };

export const KEY_LABEL: Record<Key, string> = {
  areas: "khu vực", budget_max: "ngân sách tối đa", budget_min: "giá tối thiểu", bedrooms: "số phòng ngủ",
  size_min: "diện tích tối thiểu", pet: "thú nuôi", landmark: "địa điểm mốc", view_date: "ngày xem",
};

export function showValue(key: Key, v: unknown): string {
  if (v === null || v === undefined) return "chưa có";
  if (key === "budget_max" || key === "budget_min") return formatVnd(Number(v));
  if (key === "areas") return (v as string[]).join(", ");
  if (key === "view_date") return formatDate(String(v));
  if (key === "size_min") return `${v} m²`;
  if (key === "bedrooms") return Number(v) === 0 ? "studio" : `${v} PN`;
  if (key === "pet") return ({ none: "không nuôi", cat: "mèo", dog: "chó", cat_and_dog: "chó và mèo" } as Record<string, string>)[String(v)] ?? String(v);
  if (key === "landmark") return places().find((p) => p.id === v)?.name ?? String(v);
  return String(v);
}

const roundHalfMillion = (n: number) => Math.ceil(n / 500_000) * 500_000;

function quickRepliesFor(u: Unclear, brief: TSearchBrief): { question: string; replies: QR[] } {
  switch (u.kind) {
    case "conflict":
      return {
        question: `Bạn đã chốt ${KEY_LABEL[u.key]} ${showValue(u.key, u.old)}, giờ lại nói ${showValue(u.key, u.neu)}. Bạn muốn dùng cái nào?`,
        replies: [u.old, u.neu].map((v) => ({ label: showValue(u.key, v), action: "resolve_conflict", payload: { key: u.key, value: v } })),
      };
    case "min_gt_max":
      return {
        question: `Giá tối thiểu ${formatVnd(u.min)} đang lớn hơn tối đa ${formatVnd(u.max)}. Bỏ mức tối thiểu nhé?`,
        replies: [{ label: "Bỏ giá tối thiểu", action: "remove_brief", payload: { key: "budget_min" } }],
      };
    case "ref":
      return {
        question: u.options.length ? `Bạn muốn nói căn nào?` : `Mình chưa có danh sách căn nào để chọn. Bạn muốn tìm theo tiêu chí nào?`,
        replies: u.options.slice(0, 5).map((l, i) => ({ label: `${i + 1}. ${l.id} · ${formatVnd(l.price_vnd)}`, action: "pick_listing", payload: { listing_id: l.id } })),
      };
    case "time":
      return {
        question: `${u.requested ? `Căn ${u.listing.id} không có khung ${u.requested}. ` : ""}Bạn muốn xem căn ${u.listing.id} lúc nào?`,
        replies: u.options.slice(0, 6).map((s) => ({ label: formatSlot(s), action: "pick_slot", payload: { listing_id: u.listing.id, slot: s } })),
      };
    case "missing": {
      if (u.key === "areas") {
        const counts = activeAreas()
          .map((a) => ({ area: a.area, n: search(editKey(brief, "areas", [a.area], "quick_reply")).matches.length }))
          .filter((a) => a.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);
        return {
          question: "Bạn muốn tìm ở khu vực nào?",
          replies: counts.map((a) => ({ label: `${a.area} (${a.n})`, action: "set_brief", payload: { key: "areas", value: [a.area] } })),
        };
      }
      if (u.key === "budget_max") {
        const prices = search(removeKey(brief, "budget_max")).matches.map((l) => l.price_vnd).sort((a, b) => a - b);
        const pick = [0.25, 0.5, 0.75].map((q) => prices[Math.min(prices.length - 1, Math.floor(q * prices.length))]).filter(Boolean);
        const levels = [...new Set(pick.map(roundHalfMillion))];
        return {
          question: "Ngân sách tối đa mỗi tháng của bạn là bao nhiêu?",
          replies: levels.map((v) => ({ label: `Tối đa ${formatVnd(v)}`, action: "set_brief", payload: { key: "budget_max", value: v } })),
        };
      }
      return {
        question: "Bạn muốn tính quãng đường tới đâu?",
        replies: places().slice(0, 5).map((p) => ({ label: p.name, action: "set_brief", payload: { key: "landmark", value: p.id } })),
      };
    }
    case "ambiguous":
      return {
        question: `${u.amb.reason[0].toUpperCase()}${u.amb.reason.slice(1)}. Ý bạn là?`,
        replies: u.amb.candidates.map((v) => ({ label: showValue(u.amb.key, v), action: "set_brief", payload: { key: u.amb.key, value: v } })),
      };
    case "intent":
      return {
        question: "Bạn muốn mình làm gì?",
        replies: [
          { label: "Tìm căn theo nhu cầu", action: "intent", payload: { goal: "search" } },
          { label: "Có căn nào mới không", action: "intent", payload: { goal: "check_new" } },
        ],
      };
  }
}

function assumptionFor(u: Unclear, brief: TSearchBrief): string | null {
  switch (u.kind) {
    case "conflict": return `Đang giữ ${KEY_LABEL[u.key]} ${showValue(u.key, u.old)} cho tới khi bạn chọn.`;
    case "min_gt_max": return "Chưa lọc theo giá tối thiểu vì đang lớn hơn tối đa.";
    case "ref": return "Chưa rõ bạn muốn căn nào nên chưa làm bước cho căn đó.";
    case "time": return "Chưa có giờ xem nên chưa lập thẻ đặt lịch.";
    case "missing": return u.key === "areas" ? "Chưa có khu vực nên đang tìm ở mọi khu vực." : u.key === "budget_max" ? "Chưa có ngân sách nên chưa lọc theo giá." : "Chưa có mốc nên chưa tính quãng đường.";
    case "ambiguous": {
      const cur = brief[u.amb.key];
      return cur.value !== null && cur.status !== "missing"
        ? `Chưa hiểu rõ "${u.amb.raw}" nên vẫn dùng ${KEY_LABEL[u.amb.key]} ${showValue(u.amb.key, cur.value)} đã lưu.`
        : `Chưa rõ ${KEY_LABEL[u.amb.key]} ("${u.amb.raw}") nên chưa dùng tiêu chí này.`;
    }
    case "intent": return null;
  }
}

export function pickQuestion(items: Unclear[], brief: TSearchBrief): { question: string | null; quick_replies: QR[]; assumptions: string[] } {
  if (!items.length) return { question: null, quick_replies: [], assumptions: [] };
  const sorted = [...items].sort((a, b) =>
    PRIORITY[a.kind] - PRIORITY[b.kind] ||
    (a.kind === "missing" && b.kind === "missing" ? MISSING_ORDER[a.key] - MISSING_ORDER[b.key] : 0));
  const [first, ...rest] = sorted;
  const q = quickRepliesFor(first, brief);
  return {
    question: q.question,
    quick_replies: q.replies,
    assumptions: rest.map((u) => assumptionFor(u, brief)).filter((x): x is string => !!x),
  };
}
