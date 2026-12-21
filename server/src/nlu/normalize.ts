// Đổi chuỗi gốc trong Understanding thành giá trị Brief. Model (hay rules) không tự tính số.
import type { TUnderstanding } from "../../../shared/contract.ts";
import { addDays, formatDate, now, vnDate } from "../clock.ts";
import { activeAreas, resolvePlace } from "../data/repo.ts";
import { parseDateTime } from "../normalize/date.ts";
import { parseMoney } from "../normalize/money.ts";
import { fold, formatVnd } from "../normalize/text.ts";
import type { BriefUpdate, Key } from "../core/brief.ts";

export type Ambiguity = { key: Key; raw: string; candidates: unknown[]; reason: string };

export type Normalized = {
  updates: BriefUpdate[];
  assumptions: { key: Key; text: string }[];
  notes: string[];          // nói rõ cho người dùng (địa điểm chưa có dữ liệu...)
  ambiguities: Ambiguity[]; // giá trị mơ hồ: có ứng viên để hỏi
  time: string | null;      // HH:mm nếu câu có giờ
};

function areaList(raw: string): { found: string[]; unknown: string[] } {
  const known = activeAreas().map((a) => a.area);
  const found: string[] = [];
  const unknown: string[] = [];
  for (const part of fold(raw).split(/\s*(?:,|\/|\bhoac\b|\bhay\b|\bva\b|\bvoi\b)\s*/).filter(Boolean)) {
    const p = part.replace(/^(o|khu|khu vuc|quanh)\s+/, "").replace(/^q\.?\s*(\d+)$/, "quan $1");
    const hit = known.find((a) => fold(a) === p);
    if (hit) found.push(hit);
    else unknown.push(part);
  }
  return { found: [...new Set(found)], unknown };
}

export function normalizeCriteria(u: TUnderstanding, messageId: string | null, source: BriefUpdate["source"] = "user_message"): Normalized {
  const out: Normalized = { updates: [], assumptions: [], notes: [], ambiguities: [], time: null };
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
          out.ambiguities.push({ key: "view_date", raw: c.raw, candidates: d.candidates, reason: `"${c.raw}" có thể là ${d.candidates.map(formatDate).join(" hoặc ")}` });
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
