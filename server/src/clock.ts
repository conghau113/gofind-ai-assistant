// Giờ nghiệp vụ, theo giờ Việt Nam (UTC+7, không đổi giờ mùa hè). Giám khảo đặt được.
// Mọi nghiệp vụ lấy giờ ở đây. Riêng hạn token xác nhận dùng Date.now() (giờ thật).

const VN_OFFSET_MS = 7 * 3600_000;

// Đặt giờ = lệch so với giờ thật, nên đồng hồ vẫn chạy tiếp từ mốc đã đặt.
let offsetMs: number | null = null;

export function now(): Date {
  return new Date(Date.now() + (offsetMs ?? 0));
}

export function isOverridden(): boolean {
  return offsetMs !== null;
}

/** Độ lệch so với giờ thật (để lưu lại qua lần khởi động sau). */
export function getOffset(): number | null {
  return offsetMs;
}

export function setOffset(ms: number | null): void {
  offsetMs = ms;
}

/** iso = null: về giờ thật. Trả về false nếu iso không hợp lệ. */
export function setNow(iso: string | null): boolean {
  if (iso === null) {
    offsetMs = null;
    return true;
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  offsetMs = t - Date.now();
  return true;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Các thành phần ngày giờ theo giờ VN. dow: 1 = thứ 2 ... 7 = chủ nhật. */
export function vnParts(d: Date = now()) {
  const v = new Date(d.getTime() + VN_OFFSET_MS);
  const js = v.getUTCDay();
  return {
    y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate(),
    hh: v.getUTCHours(), mm: v.getUTCMinutes(), ss: v.getUTCSeconds(),
    dow: js === 0 ? 7 : js,
  };
}

/** "2026-12-21T16:05:00+07:00" */
export function toVnIso(d: Date = now()): string {
  const p = vnParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}:${pad(p.ss)}+07:00`;
}

/** "2026-12-21" (ngày theo giờ VN) */
export function vnDate(d: Date = now()): string {
  const p = vnParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function makeDate(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function addDays(date: string, n: number): string {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** 1 = thứ 2 ... 7 = chủ nhật */
export function dayOfWeek(date: string): number {
  const js = new Date(`${date}T00:00:00Z`).getUTCDay();
  return js === 0 ? 7 : js;
}

/** Số ngày từ a tới b (b - a), theo ngày lịch. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);
}

/** Ngày giờ VN -> ISO có +07:00 */
export function vnIso(date: string, time: string): string {
  return `${date}T${time.length === 5 ? `${time}:00` : time}+07:00`;
}

/** Ngày (giờ VN) của một ISO bất kỳ */
export function vnDateOf(iso: string): string {
  return vnDate(new Date(iso));
}

/** "T7 26/12 09:00" */
export function formatSlot(iso: string): string {
  const p = vnParts(new Date(iso));
  const dow = p.dow === 7 ? "CN" : `T${p.dow + 1}`;
  return `${dow} ${pad(p.d)}/${pad(p.m)} ${pad(p.hh)}:${pad(p.mm)}`;
}

/** "T7 26/12" */
export function formatDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  const dow = dayOfWeek(date);
  return `${dow === 7 ? "CN" : `T${dow + 1}`} ${pad(d)}/${pad(m)}`;
}
