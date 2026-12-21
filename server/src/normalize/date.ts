// Chuẩn hoá ngày giờ tiếng Việt theo clock.ts (giờ VN). Tuần bắt đầu thứ 2.
// Không hiểu thì trả null, KHÔNG đoán. Nhiều khả năng thì trả candidates để hỏi.
import { addDays, makeDate, now as clockNow, vnDate, vnParts } from "../clock.ts";
import { fold } from "./text.ts";

export type DateTimeResult = {
  date: string | null;        // YYYY-MM-DD
  time: string | null;        // HH:mm
  candidates: string[];       // > 1 ngày có thể ("cuối tuần")
  past: boolean;              // ngày nói tới đã qua ("thứ 2 này" khi hôm nay là thứ 4)
};

const DOW_WORD: Record<string, number> = { hai: 2, ba: 3, tu: 4, nam: 5, sau: 6, bay: 7 };

function parseTime(s: string): { time: string; index: number } | null {
  const re = /(?<![\d/.,])(\d{1,2})\s*(?:(?:h|g|gio)\s*(\d{1,2})?(?:\s*(?:p|phut))?|:(\d{2}))?(\s*ruoi)?(?![\d/])(?=\s|$|[,.!?])/g;
  for (const m of s.matchAll(re)) {
    const hasMarker = /^\d{1,2}\s*(h|g|gio|:)/.test(m[0]) || m[4];
    if (!hasMarker) continue;
    let h = Number(m[1]);
    let min = m[4] ? 30 : Number(m[2] ?? m[3] ?? 0);
    if (h > 23 || min > 59) return null;
    const around = s.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12);
    if (/\b(chieu|toi|dem)\b/.test(around) && h < 12) h += 12;
    if (/\btrua\b/.test(around) && h < 3) h += 12;
    return { time: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`, index: m.index };
  }
  return null;
}

export function parseDateTime(raw: string, at: Date = clockNow()): DateTimeResult | null {
  const lower = raw.normalize("NFC").toLowerCase();
  const s = fold(raw);
  const today = vnDate(at);
  const todayDow = vnParts(at).dow;
  const t = parseTime(s);
  const res: DateTimeResult = { date: null, time: t?.time ?? null, candidates: [], past: false };

  // dd/mm(/yyyy), "ngày 26 tháng 12", "26 tháng 12" (không nhận "6 tháng 12 triệu")
  const dm = s.match(/(?<![\d:])(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{4}))?(?![\d:])/) ??
    s.match(/(?<![\d.,])(?:\bngay\s*)?(\d{1,2})\s*thang\s*(\d{1,2})(?![\d.,]|\s*(?:trieu|tr|cu|k|nghin|ngan|ty|ti)\b)(?:\s*nam\s*(\d{4}))?/);
  if (dm) {
    const p = vnParts(at);
    const d = Number(dm[1]), m = Number(dm[2]);
    let date = makeDate(dm[3] ? Number(dm[3]) : p.y, m, d);
    if (!date) return null;
    if (!dm[3] && date < today) date = makeDate(p.y + 1, m, d); // "5/1" khi đang tháng 12: năm sau
    if (!date) return null;
    res.date = date;
    res.past = date < today;
    return res;
  }

  if (/\b(hom nay|sang nay|trua nay|chieu nay|toi nay)\b/.test(s)) res.date = today;
  else if (/\b(ngay kia)\b/.test(s) || /\bngay mot\b|\bhom mot\b/.test(s) || /\bmốt\b/.test(lower)) res.date = addDays(today, 2);
  else if (/\b(ngay mai|mai)\b/.test(s)) res.date = addDays(today, 1);
  else {
    const monday = addDays(today, 1 - todayDow);
    const wk = s.match(/(?<!\b(?:can|cai|so) )\b(?:thu|t)\s*([2-7]|hai|ba|tu|nam|sau|bay)\b|\b(chu nhat|cn)\b/);
    const nextWeek = /\btuan\s*(sau|toi)\b/.test(s);
    const thisWeek = /\b(tuan nay|nay)\b/.test(s);
    if (wk) {
      const dow = wk[2] ? 7 : /\d/.test(wk[1]) ? Number(wk[1]) - 1 : DOW_WORD[wk[1]] - 1;
      if (dow < 1 || dow > 7) return null;
      if (nextWeek) res.date = addDays(monday, 7 + dow - 1);
      else if (thisWeek) {
        res.date = addDays(monday, dow - 1);
        res.past = res.date < today;
      } else {
        // không nói tuần nào: lần gần nhất từ hôm nay
        res.date = addDays(today, (dow - todayDow + 7) % 7);
      }
    } else if (/\bcuoi tuan\b/.test(s)) {
      const base = nextWeek ? addDays(monday, 7) : monday;
      res.candidates = [addDays(base, 5), addDays(base, 6)].filter((d) => d >= today);
      if (res.candidates.length === 1) res.date = res.candidates[0];
      if (res.candidates.length === 0) return null;
      if (res.candidates.length > 1) res.date = null;
    }
  }

  if (!res.date && !res.time && res.candidates.length === 0) return null;

  return res;
}
