// Lọc, gộp trùng, xếp hạng, lịch trống, chọn căn tốt nhất. Toàn bộ là code.
import type { TListingView, TSearchBrief } from "../../../shared/contract.ts";
import { formatDate, vnDateOf } from "../clock.ts";
import { placeById, views, type TPlace } from "../data/repo.ts";
import { fold, formatVnd } from "../normalize/text.ts";
import { usable, type Key } from "./brief.ts";

export type View = TListingView;

const PET_OK: Record<string, string[]> = {
  cat: ["cat_ok", "all_ok"],
  dog: ["dog_ok", "all_ok"],
  cat_and_dog: ["all_ok"],
};
export const PET_LABEL: Record<string, string> = { cat: "mèo", dog: "chó", cat_and_dog: "chó và mèo", none: "không nuôi" };

type Filter = { key: Key; label: string; test: (l: View) => boolean };

function filtersFor(brief: TSearchBrief): Filter[] {
  const f: Filter[] = [];
  const areas = usable(brief, "areas");
  if (areas?.length) {
    const set = new Set(areas.map(fold));
    f.push({ key: "areas", label: `khu vực ${areas.join(", ")}`, test: (l) => set.has(fold(l.area)) });
  }
  const max = usable(brief, "budget_max");
  if (max) f.push({ key: "budget_max", label: `ngân sách tối đa ${formatVnd(max)}`, test: (l) => l.price_vnd <= max });
  const min = usable(brief, "budget_min");
  if (min) f.push({ key: "budget_min", label: `giá từ ${formatVnd(min)}`, test: (l) => l.price_vnd >= min });
  const br = usable(brief, "bedrooms");
  if (br !== null) f.push({ key: "bedrooms", label: `${br} phòng ngủ`, test: (l) => l.bedrooms === br });
  const size = usable(brief, "size_min");
  if (size) f.push({ key: "size_min", label: `diện tích từ ${size} m²`, test: (l) => l.size_m2 >= size });
  const pet = usable(brief, "pet");
  if (pet && PET_OK[pet]) {
    // pet unknown không bị loại: xếp riêng, "cần hỏi chủ"
    f.push({ key: "pet", label: `nuôi ${PET_LABEL[pet]}`, test: (l) => PET_OK[pet].includes(l.pet_policy) || l.pet_policy === "unknown" });
  }
  return f;
}

export type SearchResult = {
  matches: View[];          // khớp hẳn, đã gộp trùng
  pet_unknown: View[];      // chưa rõ chính sách thú nuôi: cần hỏi chủ
  merged: string[];         // id tin trùng đã gộp
  total_active: number;
  eliminated_by: { key: Key; label: string } | null; // tiêu chí loại hết tin
  relax: { key: Key; label: string; count: number } | null; // nới tiêu chí này thì có bao nhiêu căn
  place: TPlace | null;
};

/** Chọn đại diện cho mỗi nhóm trùng: giá cập nhật mới nhất, rồi đăng mới nhất. */
function dedupe(list: View[]): { kept: View[]; merged: string[] } {
  const byId = new Map(list.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const kept: View[] = [];
  const merged: string[] = [];
  for (const l of list) {
    if (seen.has(l.id)) continue;
    const group = [l, ...l.duplicate_ids.map((id) => byId.get(id)).filter((x): x is View => !!x)];
    group.sort((a, b) => b.price_updated_at.localeCompare(a.price_updated_at) || b.posted_at.localeCompare(a.posted_at));
    group.forEach((g) => seen.add(g.id));
    kept.push({ ...group[0], match_notes: group.length > 1 ? [...group[0].match_notes.filter((n) => !n.startsWith("trùng")), `đã gộp tin trùng ${group.slice(1).map((g) => g.id).join(", ")}`] : group[0].match_notes });
    merged.push(...group.slice(1).map((g) => g.id));
  }
  return { kept, merged };
}

export function search(brief: TSearchBrief, opts: { newSince?: string | null } = {}): SearchResult {
  const landmark = usable(brief, "landmark");
  const place = landmark ? placeById(landmark) : null;
  let pool = views({ landmarkId: place?.id ?? null }).filter((l) => l.status === "active");
  if (opts.newSince) pool = pool.filter((l) => Date.parse(l.posted_at) > Date.parse(opts.newSince!));
  const total = pool.length;
  const filters = filtersFor(brief);

  let eliminated: SearchResult["eliminated_by"] = null;
  let cur = pool;
  for (const f of filters) {
    const next = cur.filter(f.test);
    if (next.length === 0 && cur.length > 0 && !eliminated) eliminated = { key: f.key, label: f.label };
    cur = next;
  }

  let relax: SearchResult["relax"] = null;
  if (cur.length === 0 && filters.length > 0) {
    for (const f of filters) {
      const count = pool.filter((l) => filters.every((g) => g === f || g.test(l))).length;
      if (count > 0 && (!relax || count > relax.count)) relax = { key: f.key, label: f.label, count };
    }
  }

  const pet = usable(brief, "pet");
  const petLabel = pet ? PET_LABEL[pet] : "";
  const { kept, merged } = dedupe(cur);
  const matches = kept.filter((l) => !(pet && PET_OK[pet] && l.pet_policy === "unknown"));
  const unknown = kept
    .filter((l) => pet && PET_OK[pet] && l.pet_policy === "unknown")
    .map((l) => ({ ...l, match_notes: [...l.match_notes, `cần hỏi chủ về ${petLabel}`] }));
  return { matches, pet_unknown: unknown, merged, total_active: total, eliminated_by: eliminated, relax, place };
}

/** Điểm càng thấp càng tốt: giá so với ngân sách, quãng đường tới mốc, giá cũ, diện tích. */
export function rank(list: View[], brief: TSearchBrief, topN: number): View[] {
  const max = usable(brief, "budget_max");
  const score = (l: View) =>
    l.price_vnd / (max ?? l.price_vnd) +
    (l.distance ? l.distance.km / 10 : 0) +
    (l.price_stale ? 0.5 : 0) -
    l.size_m2 / 300;
  return [...list].sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id)).slice(0, topN);
}

/** Slot trống (đã bỏ slot qua và slot đã đặt ở repo), lọc theo các ngày xem nếu có. */
export function freeSlots(l: View, dates: string[] | null): string[] {
  return l.viewing_slots.filter((s) => !dates || dates.includes(vnDateOf(s))).sort();
}

/** "ngày T7 26/12", "T7 26/12 hoặc CN 27/12" */
export function datesLabel(dates: string[] | null): string {
  if (!dates?.length) return "";
  return dates.length === 1 ? `ngày ${formatDate(dates[0])}` : dates.map(formatDate).join(" hoặc ");
}

/**
 * Căn đầu tiên trong top có lịch trống trong các ngày xem. Căn đầu không có thì chọn căn kế và nêu lý do.
 * Không căn nào có lịch trong các ngày đó: lấy ngày gần nhất (sau đó) còn lịch và nói rõ.
 */
export function pickBest(top: View[], slots: { listing_id: string; slots: string[] }[], dates: string[] | null):
  { best: View | null; slots: string[]; reason: string; fallback_date?: string } {
  const label = datesLabel(dates);
  const on = label ? ` ${label}` : "";
  const skipped: string[] = [];
  for (const l of top) {
    const s = slots.find((x) => x.listing_id === l.id)?.slots ?? [];
    if (s.length > 0) {
      const reason = skipped.length
        ? `${skipped.join(", ")} không còn lịch trống${on} nên chọn ${l.id}.`
        : `${l.id} xếp đầu và còn lịch trống${on}.`;
      return { best: l, slots: s, reason };
    }
    skipped.push(l.id);
  }
  if (!top.length) return { best: null, slots: [], reason: "Chưa có căn nào để chọn." };
  if (dates?.length) {
    const last = [...dates].sort().at(-1)!;
    const later = top.flatMap((l) => freeSlots(l, null).filter((s) => vnDateOf(s) > last));
    if (later.length) {
      const day = vnDateOf(later.sort()[0]);
      const best = top.find((l) => freeSlots(l, [day]).length)!;
      return {
        best, slots: freeSlots(best, [day]), fallback_date: day,
        reason: `Không căn nào trong top còn lịch trống${on}. Ngày gần nhất còn lịch là ${formatDate(day)}, đề xuất ${best.id}.`,
      };
    }
  }
  return { best: null, slots: [], reason: `Không căn nào trong top còn lịch trống${on}.` };
}
