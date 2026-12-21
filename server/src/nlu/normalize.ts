// Đổi chuỗi gốc trong Understanding thành giá trị Brief. Model (hay rules) không tự tính số.
import type { TUnderstanding } from "../../../shared/contract.ts";
import { addDays, formatDate, now, vnDate } from "../clock.ts";
import { activeAreas, resolvePlace } from "../data/repo.ts";
import { parseDateTime } from "../normalize/date.ts";
import { parseMoney } from "../normalize/money.ts";
import { fold, formatVnd, resolveKnownArea } from "../normalize/text.ts";
import type { BriefUpdate, Key } from "../core/brief.ts";

export type Ambiguity = { key: Key; raw: string; candidates: unknown[]; reason: string };

export type Normalized = {
  updates: BriefUpdate[];
  assumptions: { key: Key; text: string }[];
  notes: string[];          // nói rõ cho người dùng (địa điểm chưa có dữ liệu...)
  ambiguities: Ambiguity[]; // giá trị mơ hồ: có ứng viên để hỏi
  time: string | null;      // HH:mm nếu câu có giờ
  dates: string[] | null;   // "cuối tuần": xem lịch trong cả các ngày này (không lưu vào Brief)
};

/** "26–27/12"; khác tháng thì "31/01–01/02" */
export function rangeLabel(dates: string[]): string {
  const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const a = dates[0], b = dates[dates.length - 1];
  return a.slice(5, 7) === b.slice(5, 7) ? `${a.slice(8, 10)}–${dm(b)}` : `${dm(a)}–${dm(b)}`;
}

function areaList(raw: string): { found: string[]; unknown: string[] } {
  const known = activeAreas().map((a) => a.area);
  const found: string[] = [];
  const unknown: string[] = [];
  for (const part of fold(raw).split(/\s*(?:,|\/|\bhoac\b|\bhay\b|\bva\b|\bvoi\b)\s*/).filter(Boolean)) {
    const p = part.replace(/^(o|khu|khu vuc|quanh)\s+/, "").replace(/^q\.?\s*(\d+)$/, "quan $1");
    const hit = resolveKnownArea(p, known);
    if (hit) found.push(hit);
    else unknown.push(part);
  }
  return { found: [...new Set(found)], unknown };
}

export function normalizeCriteria(u: TUnderstanding, messageId: string | null, source: BriefUpdate["source"] = "user_message"): Normalized {
  const out: Normalized = { updates: [], assumptions: [], notes: [], ambiguities: [], time: null, dates: null };
  const push = (key: Key, value: unknown, c: TUnderstanding["criteria"][number]) =>
    out.updates.push({ key, value, op: c.op, certainty: c.certainty, source, source_ref: messageId });

  for (const c of u.criteria) {
    if (c.op === "remove") {
      out.updates.push({ key: c.key, value: null, op: "remove", certainty: "explicit", source, source_ref: messageId });
      continue;
    }
    switch (c.key) {
      case "budget_max":
      case "budget_min": {
        const m = parseMoney(c.raw);
        const v = c.key === "budget_max" ? m?.max : m?.min;
        if (!m || !v) {
          out.ambiguities.push({ key: c.key, raw: c.raw, candidates: [], reason: `chưa hiểu mức tiền "${c.raw}"` });
          break;
        }
        const implied = m.approx || c.certainty === "implied";
        push(c.key, v, { ...c, certainty: implied ? "implied" : "explicit" });
        if (implied && c.key === "budget_max") out.assumptions.push({ key: c.key, text: `Ngân sách bạn nói là ước chừng, tạm hiểu là tối đa khoảng ${formatVnd(v)}.` });
        break;
      }
      case "bedrooms": {
        const n = /studio/.test(fold(c.raw)) ? 0 : Number(c.raw.match(/\d+/)?.[0]);
        if (Number.isInteger(n)) push("bedrooms", n, c);
        break;
      }
      case "size_min": {
        const n = Number(c.raw.match(/\d+/)?.[0]);
        if (n > 0) push("size_min", n, c);
        break;
      }
      case "pet": {
        const f = fold(c.raw);
        const v = /khong/.test(f) ? "none" : /meo/.test(f) && /cho/.test(f) ? "cat_and_dog" : /meo|cat/.test(f) ? "cat" : /cho|dog/.test(f) ? "dog" : null;
        if (v) push("pet", v, c);
        break;
      }
      case "areas": {
        const { found, unknown } = areaList(c.raw);
        if (found.length) push("areas", found, c);
        for (const x of unknown) out.notes.push(`Chưa có tin nào ở "${x}" trong dữ liệu hiện tại.`);
        break;
      }
      case "landmark": {
        const p = resolvePlace(c.raw);
        if (p) push("landmark", p.id, c);
        else out.notes.push(`Chưa có dữ liệu địa điểm "${c.raw}" nên chưa tính được quãng đường.`);
        break;
      }
      case "view_date": {
        const d = parseDateTime(c.raw);
        if (!d) {
          out.ambiguities.push({ key: "view_date", raw: c.raw, candidates: [], reason: `chưa hiểu ngày "${c.raw}"` });
        } else if (d.candidates.length > 1) {
          // "cuối tuần": không hỏi; xem lịch cả hai ngày và nói rõ giả định
          out.dates = d.candidates;
          const which = /\btuan\s*(sau|toi)\b/.test(fold(c.raw)) ? "sau" : "này";
          out.assumptions.push({ key: "view_date", text: `Cuối tuần ${which} = ${rangeLabel(d.candidates)}, xem lịch cả hai ngày.` });
        } else if (d.date && d.past) {
          const next = addDays(d.date, 7);
          out.ambiguities.push({ key: "view_date", raw: c.raw, candidates: [next], reason: `${formatDate(d.date)} đã qua` });
        } else if (d.date) {
          push("view_date", d.date, c);
        }
        break;
      }
    }
  }

  if (u.time_raw) {
    const d = parseDateTime(u.time_raw);
    if (d?.time) out.time = d.time;
    // Ngày nằm trong time_raw nhưng chưa có criterion view_date
    if (d?.date && !d.past && !u.criteria.some((c) => c.key === "view_date") && d.date >= vnDate(now())) {
      out.updates.push({ key: "view_date", value: d.date, op: "set", certainty: "explicit", source, source_ref: messageId });
    }
  }
  return out;
}
