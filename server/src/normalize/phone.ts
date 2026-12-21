// Che số điện thoại VN trong văn bản. Dùng cho title, description, address_hint, contact, tin nhắn, log.
// Che thành 3 số đầu + * + 3 số cuối (dạng 0xxx), ví dụ 090****567.

// Ứng viên: bắt đầu bằng +84 / 0084 / 84 / 0. Giữa hai chữ số cho phép tối đa 5 ký tự không phải chữ, không phải số
// (cách, chấm, gạch các loại, ngoặc, /, _, phẩy, ký tự ẩn...). Riêng ":" không là dấu ngăn, để không che giờ "09:00:00+07:00".
// Không được dính chữ số ở hai đầu (để không cắt giữa một số dài như giá tiền).
const SEP = "[^\\p{L}\\p{N}:]{0,5}";
const CANDIDATE = new RegExp(`(?<!\\d)(?:\\+${SEP}84|0084|84|0)(?:${SEP}\\d){8,11}(?!\\d)`, "gu");

/** Chuỗi chữ số đã chuẩn về dạng 0xxxxxxxxx nếu là SĐT VN hợp lệ, ngược lại null. */
export function toLocalPhone(digitsRaw: string): string | null {
  let d = digitsRaw.replace(/\D/g, "");
  if (d.startsWith("0084")) d = d.slice(2);
  if (d.startsWith("84")) d = d[2] === "0" ? d.slice(2) : `0${d.slice(2)}`; // +84 (0)90… và +84 90… đều về 090…
  // Di động: 10 số, đầu 03/05/07/08/09. Cố định: 11 số, đầu 02.
  if (/^0[35789]\d{8}$/.test(d)) return d;
  if (/^02\d{9}$/.test(d)) return d;
  return null;
}

export function maskDigits(local: string): string {
  return `${local.slice(0, 3)}${"*".repeat(local.length - 6)}${local.slice(-3)}`;
}

/** Che mọi SĐT trong văn bản. NFKC trước để bắt cả chữ số full-width. */
export function maskPhones(text: string): string {
  if (!hasFullPhone(text)) return text; // giữ nguyên văn bản (vd "m²") khi không có số cần che
  return text.normalize("NFKC").replace(CANDIDATE, (m) => {
    const hit = findPhone(m);
    return hit ? maskDigits(hit.local) + m.slice(hit.end) : m;
  });
}

/** Ứng viên có thể gom thêm chữ số phía sau ("0901234567 1"): cắt dần từ cuối tới khi ra số hợp lệ. */
function findPhone(m: string): { local: string; end: number } | null {
  for (let end = m.length; end > 0; end--) {
    if (!/\d/.test(m[end - 1])) continue;
    const local = toLocalPhone(m.slice(0, end));
    if (local) return { local, end };
  }
  return null;
}

/** Văn bản còn chứa SĐT đầy đủ không (dùng trong done_when và test). */
export function hasFullPhone(text: string): boolean {
  for (const m of text.normalize("NFKC").matchAll(CANDIDATE)) if (findPhone(m[0])) return true;
  return false;
}
