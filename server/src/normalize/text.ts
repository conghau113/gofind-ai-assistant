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

/** "12.500.000" -> "12,5 triệu"; "1.200.000.000" -> "1,2 tỷ" */
export function formatVnd(n: number): string {
  const fmt = (x: number) => String(Math.round(x * 100) / 100).replace(".", ",");
  if (n >= 1e9) return `${fmt(n / 1e9)} tỷ`;
  if (n >= 1e6) return `${fmt(n / 1e6)} triệu`;
  if (n >= 1e3) return `${fmt(n / 1e3)} nghìn`;
  return `${n} đ`;
}
