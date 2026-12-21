// Đọc câu bằng luật, 0 token. Trả Understanding như model. Không rõ thì goals = ["unclear"].
// Chỉ đọc câu người dùng (đã che số). Không bao giờ đọc nội dung tin đăng.
import type { TUnderstanding } from "../../../shared/contract.ts";
import { activeAreas, places } from "../data/repo.ts";
import { parseDateTime } from "../normalize/date.ts";
import { findMoneyPhrase, parseMoney } from "../normalize/money.ts";
import { areaMatchKeys, fold } from "../normalize/text.ts";

type Goal = TUnderstanding["goals"][number];
type Criterion = TUnderstanding["criteria"][number];

const CHANGE_WORDS = /\b(nang|tang|giam|ha|doi|sua|thay|chuyen|gio thi)\b/;

// Tiện ích chưa có trường dữ liệu để lọc: phải nói rõ là chưa lọc được.
const UNSUPPORTED: [RegExp, string][] = [
  [/\bban cong\b/, "ban công"], [/\bthang may\b/, "thang máy"], [/\bho boi\b/, "hồ bơi"],
  [/\bgan song\b|\bview song\b/, "gần sông"], [/\bnoi that\b|\bfull do\b/, "nội thất"],
  [/\bmay giat\b/, "máy giặt"], [/\b(cho|bai) (de|giu) xe\b|\bhầm xe\b/, "chỗ để xe"], [/\bgym\b/, "phòng gym"],
  [/\bbao ve\b|\ban ninh\b/, "an ninh"], [/\byen tinh\b/, "yên tĩnh"], [/\bview\b/, "view"],
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Các cách gọi một khu vực: "Quận 3" -> "quan 3", "q3"; "Quận Cầu Giấy" -> thêm "cau giay". */
function areaVariants(area: string): string[] {
  return areaMatchKeys(area);
}

function findAreas(s: string): string[] {
  const found: { area: string; idx: number }[] = [];
  for (const { area } of activeAreas()) {
    const variants = areaVariants(area).slice().sort((a, b) => b.length - a.length);
    for (const v of variants) {
      const m = s.match(new RegExp(`(^|[^a-z0-9])${escapeRe(v)}(?![a-z0-9])`));
      if (m) {
        found.push({ area, idx: m.index ?? 0 });
        break;
      }
    }
  }
  return found.sort((a, b) => a.idx - b.idx).map((f) => f.area);
}

/** Lấy lại đúng chữ người dùng gõ (có dấu, giữ hoa thường) cho một cụm đã fold. Không tìm thấy thì trả cụm fold. */
function originalWords(text: string, folded: string): string {
  const words = text.normalize("NFC").split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
  const target = folded.split(" ");
  for (let i = 0; i + target.length <= words.length; i++) {
    const slice = words.slice(i, i + target.length);
    if (slice.every((w, k) => fold(w) === target[k])) return slice.join(" ");
  }
  return folded;
}

/** Cụm mốc sau "tới/đến/gần/cách/ra". Trả cụm khớp places, hoặc cụm thô (để nói "chưa có dữ liệu"). */
function findLandmark(s: string, wantDistance: boolean): { raw: string; span: string } | null {
  const re = /\b(?:toi|den|gan|cach|ra|di)\s+([a-z0-9 .]+?)(?=$|[,;!?]|\s+(?:va|roi|thi|nhe|nha|di|voi|o|tu|dat|soan|chon|so sanh|vao|luc|(?:mat |het |la )?(?:bao xa|bao nhieu|bao lau|may km|may phut)|khong|duoc khong)\b)/g;
  const placeNames = places().flatMap((p) => [p.name, ...p.aliases].map(fold));
  let rough: { raw: string; span: string } | null = null;
  for (const m of s.matchAll(re)) {
    const words = m[1].trim().split(" ");
    for (let n = Math.min(words.length, 5); n >= 1; n--) {
      const cand = words.slice(0, n).join(" ");
      if (placeNames.includes(cand)) return { raw: cand, span: m[0] };
    }
    const isGan = /^gan\b/.test(m[0]);
    if (!rough && (wantDistance || isGan) && !/^(xem|thue|o|nha|can|lich|cho (thue|minh|toi|em|anh|chi))\b/.test(m[1])) {
      rough = { raw: words.slice(0, 4).join(" "), span: m[0] };
    }
  }
  return rough;
}

export type RulesResult = { understanding: TUnderstanding; complete: boolean; leftover: string[] };

// Từ đệm / từ chức năng: không mang tiêu chí mới. Còn chữ ngoài danh sách này thì luật chưa phủ hết câu.
const STOP = new Set(`
a ah alo anh ba ban bao bay ben bi biet cac cai can cho chi chung co con cua cung cu da dang
day de den di do duoc dum em gap gia gi giup gio giu ha hay hello hen hi hoac hoi hon
kia khong kia ko khoang la lai lam len lich luon ma mai minh mot muon moi nha nhieu nhe nhu nhung ngan nuoi nua
o oi ok oke qua ra rang rat roi sach sang sao se sau thi thoi tien tim tinh toi tot tren trong
tu van vay vao ve vi voi xin xem xuong y va mat
can nha phong tro thue kiem loc goi chon lay top
pn
tam nao nhat phep
`.trim().split(/\s+/));

const GOAL_WIPE: RegExp[] = [
  /\b(co )?(can|tin|nha) (nao )?moi\b/g, /\bmoi (khong|ko|chua)\b/g, /\bco gi moi\b/g, /\bmoi dang\b/g,
  /\bso sanh\b/g, /\b(quang duong|khoang cach|bao xa|bao nhieu km|may km|cach)\b/g,
  /\b(dat lich|hen lich|hen xem|dat hen|book|len lich)\b/g,
  /\b(lich trong|khung gio|gio trong|lich xem|khi nao xem|xem duoc luc nao)\b/g,
  /\b(soan|nhap|viet)\b.{0,24}\b(tin|loi nhan)\b/g,
  /\bgui\b.{0,24}\b(tin|loi nhan|chu nha|chu)\b/g, /\b(nhan tin|nhan) cho chu\b/g, /\btin nhan\b/g,
  /\b(tim|kiem|thue|can ho|can nha|phong tro|goi y|loc|chon|top)\b/g,
  /\b(?:top|chon|lay|loc|tim|cho xem)\s*\d\s*(?:can|cai|tin)?\b/g, /\b\d\s*can\b/g,
  /\b(nang|tang|giam|ha|doi|sua|thay|chuyen|gio thi)\b/g,
  /\b(xin chao|chao|hello|hi|alo|cam on|thank|ok|oke|tks)\b/g,
];

const DATE_WIPE: RegExp[] = [
  /\b(?:thu|t)\s*(?:[2-7]|hai|ba|tu|nam|sau|bay)\b(?:\s*(?:nay|tuan nay|tuan sau|tuan toi))?/g,
  /\b(?:chu nhat|cn)\b(?:\s*(?:nay|tuan nay|tuan sau|tuan toi))?/g,
  /\bcuoi tuan(?:\s*(?:nay|sau|toi))?\b/g,
  /\b(?:hom nay|sang nay|trua nay|chieu nay|toi nay|ngay mai|ngay kia|ngay mot|hom mot)\b/g,
  /(?<![\d:])\d{1,2}\s*[/-]\s*\d{1,2}(?:\s*[/-]\s*\d{4})?(?![\d:])/g,
  /(?<![\d.,])(?:ngay\s*)?\d{1,2}\s*thang\s*\d{1,2}(?:\s*nam\s*\d{4})?/g,
  /(?<![\d/.,])\d{1,2}\s*(?:h|g|gio)\s*\d{0,2}(?:\s*(?:p|phut))?(?:\s*ruoi)?/g,
  /\b\d{1,2}:\d{2}\b/g,
  /\b(?:sang|chieu|trua|toi|dem)\b/g,
];

function wipe(s: string, re: RegExp): string {
  return s.replace(re, " ");
}

function wipePhrase(s: string, phrase: string): string {
  const f = fold(phrase).replace(/[^a-z0-9]+/g, " ").trim();
  if (!f) return s;
  return s.replace(new RegExp(`(?:^|\\s)${escapeRe(f)}(?=\\s|$)`, "g"), " ");
}

/** Phần câu luật chưa giải thích. Rỗng nghĩa là mọi cụm đã khớp mẫu đã biết. */
export function leftoverPhrases(text: string, understood?: TUnderstanding): string[] {
  let s = fold(text).replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  if (understood) {
    if (understood.listing_ref) s = wipePhrase(s, understood.listing_ref);
    if (understood.time_raw) s = wipePhrase(s, understood.time_raw);
    for (const c of understood.criteria) s = wipePhrase(s, c.raw);
    for (const x of understood.unsupported) s = wipePhrase(s, x);
    if (understood.criteria.some((c) => c.key === "areas")) {
      for (const { area } of activeAreas()) {
        const variants = areaVariants(area).slice().sort((a, b) => b.length - a.length);
        for (const v of variants) s = wipePhrase(s, v);
      }
      s = wipe(s, /\b(?:quan|huyen|thi xa|thanh pho|tp)\b/g);
    }
  } else {
    const money = findMoneyPhrase(text);
    if (money) s = s.replace(money, " ");
  }
  s = wipe(s, /\bcan (?:thu|so) ?(?:\d+|nhat|hai|ba|bon|tu|nam)\b/g);
  s = wipe(s, /\bcan (?:dau tien|dau|cuoi cung|cuoi|do|nay|vua roi|re nhat|dat nhat|gan nhat|tot nhat)\b/g);
  s = wipe(s, /\bl\d{3,}\b/g);
  for (const re of DATE_WIPE) s = wipe(s, re);
  for (const re of GOAL_WIPE) s = wipe(s, re);
  s = wipe(s, /\b(?:toi|den|gan|cach|ra)\b/g);
  s = s.replace(/\s+/g, " ").trim();
  if (!s) return [];
  const kept: string[] = [];
  let buf: string[] = [];
  const flush = () => { if (buf.length) { kept.push(buf.join(" ")); buf = []; } };
  for (const w of s.split(" ")) {
    if (!w || STOP.has(w) || /^\d+$/.test(w)) flush();
    else buf.push(w);
  }
  flush();
  return kept;
}

export function parseRules(text: string): RulesResult {
  const lower = text.normalize("NFC").toLowerCase();
  let s = fold(text);
  const goals = new Set<Goal>();
  const criteria: Criterion[] = [];
  const op: Criterion["op"] = CHANGE_WORDS.test(s) ? "change" : "set";

  // Tham chiếu tới một căn đã hiển thị
  const ref = s.match(/\bcan (?:thu|so) ?(\d+|nhat|hai|ba|bon|tu|nam)\b|\bcan (?:dau tien|dau|cuoi cung|cuoi|do|nay|vua roi|re nhat|dat nhat|gan nhat)\b|\bL\d{3,}\b/i)
    ?? text.match(/\b[Ll]\d{3,}\b/);
  const listing_ref = ref ? ref[0] : null;
  if (ref) s = s.replace(ref[0].toLowerCase(), " ");

  // Ý định
  if (/\b(co )?(can|tin|nha) (nao )?moi\b|\bmoi (khong|ko|chua)\b|\bco gi moi\b|\bmoi dang\b/.test(s)) goals.add("check_new");
  if (/\bso sanh\b/.test(s)) goals.add("compare");
  const wantDistance = /\b(quang duong|khoang cach|bao xa|bao nhieu km|may km|cach)\b/.test(s);
  if (wantDistance) goals.add("distance");
  if (/\b(dat lich|hen lich|hen xem|dat hen|book|len lich)\b/.test(s)) goals.add("book_viewing");
  else if (/\b(lich trong|khung gio|gio trong|lich xem|khi nao xem|xem duoc luc nao)\b/.test(s)) goals.add("check_slots");
  const draft = /\b(soan|nhap|viet)\b.*\b(tin|loi nhan)\b/.test(s);
  if (draft) goals.add("draft_message");
  if (/\bgui\b.*\b(tin|loi nhan|chu nha|chu)\b/.test(s) || (!draft && /\b(nhan tin|nhan) cho chu\b/.test(s))) goals.add("send_message");
  else if (!draft && /\btin nhan\b/.test(s)) goals.add("draft_message");
  if (/\b(tim|kiem|thue|can ho|can nha|phong tro|goi y|loc|chon|top)\b/.test(s)) goals.add("search");

  // Tiêu chí
  const money = findMoneyPhrase(text);
  if (money) {
    const m = parseMoney(money)!;
    const certainty = m.approx ? "implied" : "explicit";
    if (m.max !== null) criteria.push({ key: "budget_max", raw: money, op, certainty });
    if (m.min !== null) criteria.push({ key: "budget_min", raw: money, op, certainty });
    s = s.replace(money, " ");
  }
  const br = s.match(/\b(\d{1,2})\s*(?:pn|phong ngu|phong|p\.?n)\b/) ?? s.match(/\b(studio)\b/);
  if (br) criteria.push({ key: "bedrooms", raw: br[0], op, certainty: "explicit" });
  const size = s.match(/\b(?:tu|tren|it nhat|toi thieu|rong)?\s*(\d{2,3})\s*(?:m2|m vuong|met vuong|m)\b(?:\s*tro len)?/);
  if (size) criteria.push({ key: "size_min", raw: size[0].trim(), op, certainty: "explicit" });
  const cat = /\bmeo\b/.test(s);
  const dog = /chó/.test(lower) || /\bnuoi cho\b|\bcho (canh|con)\b/.test(s);
  if (/\b(khong|ko) (nuoi|co) (thu|thu cung|con gi|pet)\b/.test(s)) criteria.push({ key: "pet", raw: "không nuôi", op, certainty: "explicit" });
  else if (cat || dog) criteria.push({ key: "pet", raw: cat && dog ? "chó và mèo" : cat ? "mèo" : "chó", op, certainty: "explicit" });

  const lm = findLandmark(s, wantDistance);
  if (lm) {
    criteria.push({ key: "landmark", raw: originalWords(text, lm.raw), op, certainty: "explicit" });
    s = s.replace(lm.span, " ");
    if (/^gan\b/.test(lm.span) && !wantDistance) goals.add("distance");
  }
  const areas = findAreas(s);
  if (areas.length) criteria.push({ key: "areas", raw: areas.join(" hoặc "), op, certainty: "explicit" });

  // Ngày giờ: tìm theo từng đoạn để chuỗi gốc ngắn
  let time_raw: string | null = null;
  for (const seg of s.split(/,|;|\bva\b|\broi\b|\bthi\b/)) {
    const d = parseDateTime(seg);
    if (d) {
      time_raw = seg.replace(/\b(dat lich|xem|can|tot nhat|vao|luc|hen|nha|lich)\b/g, " ").replace(/\s+/g, " ").trim();
      if (d.date || d.candidates.length) criteria.push({ key: "view_date", raw: time_raw, op, certainty: "explicit" });
      break;
    }
  }

  const unsupported = UNSUPPORTED.filter(([re]) => re.test(s)).map(([, label]) => label);
  const top = s.match(/\b(?:top|chon|lay|loc|tim|cho xem)\s*(\d)\s*(?:can|cai|tin)?\b/) ?? s.match(/\b(\d)\s*can\b(?!\s*(?:thu|so))/);
  const top_n = top ? Math.min(5, Math.max(1, Number(top[1]))) : null;

  // Hỏi về một căn
  let question: string | null = null;
  if (listing_ref && (/\?\s*$/.test(text) || /\b(khong|ko|chua|bao nhieu|o dau|the nao|sao)\s*\??$/.test(s)) && goals.size === 0) {
    goals.add("ask_listing");
    question = text.trim().slice(0, 300);
  }

  if (criteria.length && !goals.size && !listing_ref) goals.add(op === "change" ? "update_brief" : "search");
  if (time_raw && !goals.size && !listing_ref) goals.add("book_viewing");
  if (listing_ref && goals.size === 0) goals.add("ask_listing"); // "căn thứ 2 đi": xem căn đó, hoặc trả lời câu đang chờ
  if (!goals.size && /^(xin chao|chao|hello|hi|alo|cam on|thank|ok|oke|tks)\b/.test(s)) goals.add("smalltalk");
  if (!goals.size) goals.add("unclear");
  const understanding = { goals: [...goals], top_n, criteria, listing_ref, time_raw, question, unsupported };
  const leftover = leftoverPhrases(text, understanding).map((p) => originalWords(text, p));
  const complete = !understanding.goals.includes("unclear") && leftover.length === 0;

  return { understanding, complete, leftover };
}
