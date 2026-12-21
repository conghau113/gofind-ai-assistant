// Chuẩn hoá tiền tiếng Việt bằng code. Model chỉ trả chuỗi gốc, không tự tính.
import { fold } from "./text.ts";

export type Money = {
  min: number | null;
  max: number | null;
  /** "tầm", "khoảng": chỉ là ước chừng -> tiêu chí inferred, phải nêu giả định */
  approx: boolean;
  kind: "plain" | "max" | "min" | "range";
};

const UNITS: [RegExp, number][] = [
  [/^(ty|toi)$/, 1e9],
  [/^(trieu|tr|cu|chai)$/, 1e6],
  [/^(nghin|ngan|k)$/, 1e3],
];
// "toi" là "tỏi" (tỷ), trừ khi đứng trước "da": "tối đa" / "toi da" không phải đơn vị tiền.
const UNIT_RE = String.raw`ty|toi(?!\s*da)|trieu|tr|cu|chai|nghin|ngan|k`;
const WORD_ONES: Record<string, number> = {
  mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9,
};
const WORD_NUM = String.raw`(?:muoi(?:\s+(?:mot|hai|ba|bon|tu|lam|nam|sau|bay|tam|chin))?|chuc|mot|hai|ba|bon|tu|nam|lam|sau|bay|tam|chin)`;
const WORD_AMOUNT = String.raw`(${WORD_NUM})\s*(${UNIT_RE})(?![a-z])(\s*ruoi)?`;

function unitValue(u: string | undefined): number | null {
  if (!u) return null;
  for (const [re, v] of UNITS) if (re.test(u)) return v;
  return null;
}

/** "12.000.000" -> 12000000; "11.5" / "11,5" -> 11.5; "1.500" -> 1500 */
function parseNumber(s: string): number | null {
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  if (/^\d{1,3}(,\d{3}){2,}$/.test(s)) return Number(s.replace(/,/g, ""));
  if (/^\d+([.,]\d+)?$/.test(s)) return Number(s.replace(",", "."));
  return null;
}

// Số, đơn vị, phần lẻ sau đơn vị ("12tr5", "1 tỏi 2"), "rưỡi".
// Phần lẻ không được là số phòng, diện tích, ngày... ("12 triệu 2 phòng ngủ").
const NOT_TAIL = String.raw`(?![\d.,]|\s*(?:${UNIT_RE})(?![a-z])|\s*(?:pn|phong|p\b|ng\b|nguoi|m2|m\b|met|can|tang|lau|wc|ngay|thang|gio|h\b|tieng))`;
const AMOUNT = String.raw`(\d+(?:[.,]\d+)*)\s*(?:(${UNIT_RE})(?![a-z])(?:\s*(\d{1,3})${NOT_TAIL})?)?(\s*ruoi)?`;

function wordToNumber(raw: string): number | null {
  const parts = raw.trim().split(/\s+/);
  if (parts.length === 1) {
    if (parts[0] === "muoi" || parts[0] === "chuc") return 10;
    return WORD_ONES[parts[0]] ?? null;
  }
  if (parts.length === 2 && parts[0] === "muoi") {
    const ones = WORD_ONES[parts[1]];
    return ones ? 10 + ones : null;
  }
  return null;
}

function amountFromWord(num: string, unit: string | undefined, half: string | undefined): number | null {
  const n = wordToNumber(num);
  const u = unitValue(unit);
  if (n === null || u === null) return null;
  return Math.round(n * u + (half ? 0.5 * u : 0));
}

function amountFrom(num: string, unit: string | undefined, tail: string | undefined, half: string | undefined, fallbackUnit: number | null): number | null {
  const n = parseNumber(num);
  if (n === null) return null;
  const u = unitValue(unit) ?? fallbackUnit;
  if (u === null) {
    // Không có đơn vị: chỉ nhận số đã viết đủ tiền (11500000, 12.000.000)
    return n >= 100_000 && !half ? Math.round(n) : null;
  }
  let v = n * u;
  if (tail) v += (Number(tail) / 10 ** tail.length) * u;
  if (half) v += 0.5 * u;
  return Math.round(v);
}

/** Phân biệt "tới" (đến) và "tỏi" (tỷ) trước khi bỏ dấu. */
function prep(raw: string): string {
  const s = raw.normalize("NFC").toLowerCase().replace(/tới/g, " đến ").replace(/tỏi/g, " tỷ ");
  // Không dấu: "10 toi 12 trieu" thì "toi" là "tới"
  const re = new RegExp(String.raw`(\d)\s*toi\s*(?=\d+(?:[.,]\d+)?\s*(?:${UNIT_RE})(?![a-z]))`, "g");
  return fold(s).replace(re, (_m, d: string) => `${d} den `);
}

/** Một số tiền đơn lẻ: "10 củ" -> 10000000. Không hiểu thì null. */
export function parseAmount(raw: string): number | null {
  const s = prep(raw);
  const m = s.match(new RegExp(`^${AMOUNT}$`));
  if (m) return amountFrom(m[1], m[2], m[3], m[4], null);
  const w = s.match(new RegExp(`^${WORD_AMOUNT}$`));
  return w ? amountFromWord(w[1], w[2], w[3]) : null;
}

/** Ngân sách: "tối đa 12tr", "10-12 triệu", "tầm 10 triệu", "từ 8 triệu". Không hiểu thì null. */
export function parseMoney(raw: string): Money | null {
  const s = prep(raw);
  const approx = /\b(tam|khoang|xap xi|quanh quanh)\b|\bchung\b(?! cu)|~/.test(s);

  const range = s.match(new RegExp(String.raw`${AMOUNT}\s*(?:-|–|den|~)\s*${AMOUNT}`));
  if (range) {
    const hiUnit = unitValue(range[6]);
    const hi = amountFrom(range[5], range[6], range[7], range[8], null);
    const lo = amountFrom(range[1], range[2], range[3], range[4], range[2] ? null : hiUnit);
    if (lo !== null && hi !== null && lo <= hi) return { min: lo, max: hi, approx, kind: "range" };
    return null;
  }

  const m = s.match(new RegExp(AMOUNT));
  const w = m ? null : s.match(new RegExp(WORD_AMOUNT));
  // "chục", "chục rưỡi" không kèm đơn vị: cách nói giá thuê quen thuộc = 10 / 15 triệu
  const bare = m || w ? null : s.match(/\bchuc(\s*ruoi)?\b/);
  if (!m && !w && !bare) return null;
  const v = m ? amountFrom(m[1], m[2], m[3], m[4], null) : w ? amountFromWord(w[1], w[2], w[3]) : bare![1] ? 15_000_000 : 10_000_000;
  if (v === null) return null;
  const hit = (m ?? w ?? bare)!;
  const before = s.slice(0, hit.index);
  const after = s.slice((hit.index ?? 0) + hit[0].length);
  if (/\b(toi da|duoi|khong qua|max|it hon|nho hon|khong vuot qua)\b|<=?\s*$/.test(before) || /^\s*(do lai|tro xuong|tro lai|toi da)\b/.test(after)) {
    return { min: null, max: v, approx, kind: "max" };
  }
  if (/\b(tu|tren|it nhat|toi thieu|hon|lon hon)\b|>=?\s*$/.test(before) || /^\s*(tro len|tro di)\b/.test(after)) {
    return { min: v, max: null, approx, kind: "min" };
  }
  return { min: null, max: v, approx, kind: "plain" };
}

/** Tìm cụm tiền trong câu, trả chuỗi (đã bỏ dấu) để parseMoney chuẩn hoá. Chỉ nhận cụm có đơn vị hoặc số đủ tiền. */
export function findMoneyPhrase(raw: string): string | null {
  const s = prep(raw);
  const QUAL = String.raw`(?:(?:toi da|duoi|khong qua|khong vuot qua|tam|khoang|tu|tren|it nhat|toi thieu|max)\s+)?`;
  const AFTER = String.raw`(?:\s+(?:do lai|tro xuong|tro len|tro lai))?`;
  const re = new RegExp(QUAL + String.raw`(?<![\d.,])${AMOUNT}(?:\s*(?:-|–|den|~)\s*${AMOUNT})?` + AFTER, "g");
  for (const m of s.matchAll(re)) {
    const hasUnit = m[2] || m[6] || /\d{6,}|\d{1,3}(\.\d{3}){2,}/.test(m[0]);
    if (hasUnit && parseMoney(m[0])) return m[0].trim();
  }
  const wr = new RegExp(QUAL + WORD_AMOUNT + AFTER, "g");
  for (const m of s.matchAll(wr)) {
    if (parseMoney(m[0])) return m[0].trim();
  }
  return null;
}
