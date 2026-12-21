/** Chữ thường, bỏ dấu tiếng Việt, gộp khoảng trắng. Dùng để so khớp có dấu và không dấu như nhau. */
export function fold(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Các cách gọi một khu vực đã nạp. "Quận 3" giữ "quan 3"/"q3", không rút thành "3".
 * "Quận Cầu Giấy" thêm "cau giay"; "TP. Thủ Đức" thêm "thu duc".
 */
export function areaMatchKeys(area: string): string[] {
  const f = fold(area);
  const keys = new Set<string>([f]);
  const stripped = f.replace(/^(?:thanh pho|thi xa|huyen|quan|tp\.?|q\.)\s+/, "");
  if (stripped && stripped !== f && !/^\d+$/.test(stripped)) keys.add(stripped);
  const num = f.match(/^(?:quan|q\.?)\s*(\d+)$/);
  if (num) {
    keys.add(`quan ${num[1]}`);
    keys.add(`q${num[1]}`);
    keys.add(`q ${num[1]}`);
    keys.add(`q.${num[1]}`);
    keys.add(`q. ${num[1]}`);
  }
  return [...keys];
}

/** Khớp cụm người dùng/model với `area` trong dữ liệu đã nạp. Ưu tiên trùng đúng chữ. */
export function resolveKnownArea(raw: string, known: string[]): string | undefined {
  const p = fold(raw).replace(/^(?:o|khu|khu vuc|quanh)\s+/, "");
  if (!p) return undefined;
  const exact = known.find((a) => fold(a) === p);
  if (exact) return exact;
  const q = new Set(areaMatchKeys(p));
  q.add(p);
  return known.find((a) => areaMatchKeys(a).some((k) => q.has(k)));
}

/** "12.500.000" -> "12,5 triệu"; "1.200.000.000" -> "1,2 tỷ" */
export function formatVnd(n: number): string {
  const fmt = (x: number) => String(Math.round(x * 100) / 100).replace(".", ",");
  if (n >= 1e9) return `${fmt(n / 1e9)} tỷ`;
  if (n >= 1e6) return `${fmt(n / 1e6)} triệu`;
  if (n >= 1e3) return `${fmt(n / 1e3)} nghìn`;
  return `${n} đ`;
}
