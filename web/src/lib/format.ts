// Hiển thị giá trị cho người dùng (chỉ định dạng, không che SĐT: việc đó backend làm).
import type { TSearchBrief } from "../../../shared/contract.ts";

export type Key = keyof TSearchBrief;

export const KEY_LABEL: Record<Key, string> = {
  areas: "Khu vực", budget_max: "Giá tối đa", budget_min: "Giá tối thiểu", bedrooms: "Số phòng ngủ",
  size_min: "Diện tích tối thiểu", pet: "Thú cưng", landmark: "Gần mốc", view_date: "Ngày xem nhà",
};
export const KEYS = Object.keys(KEY_LABEL) as Key[];

export const STATUS_LABEL = { confirmed: "đã chốt", inferred: "suy ra", missing: "thiếu", stale: "cũ" } as const;
export const SOURCE_LABEL = {
  user_message: "từ tin nhắn", user_edit: "bạn sửa", quick_reply: "nút chọn", inference: "suy luận", none: "",
} as const;
export const PET_LABEL: Record<string, string> = { none: "không nuôi", cat: "mèo", dog: "chó", cat_and_dog: "chó và mèo" };

export function formatVnd(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} triệu`;
  return `${n.toLocaleString("vi-VN")} đ`;
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** "2026-12-26T09:00:00+07:00" → "09:00 26/12/2026" (giữ nguyên giờ VN của chuỗi, không đổi múi giờ máy). */
export function formatDateTime(iso: string): string {
  return `${iso.slice(11, 16)} ${formatDate(iso)}`;
}

export function showValue(key: Key, v: unknown): string {
  if (v === null || v === undefined) return "chưa có";
  if (key === "budget_max" || key === "budget_min") return formatVnd(Number(v));
  if (key === "areas") return (v as string[]).join(", ");
  if (key === "view_date") return formatDate(String(v));
  if (key === "size_min") return `${v} m²`;
  if (key === "bedrooms") return Number(v) === 0 ? "studio" : `${v} PN`;
  if (key === "pet") return PET_LABEL[String(v)] ?? String(v);
  return String(v);
}

/** "2026-12-26T09:00:00+07:00" → "T7 26/12 09:00" (theo giờ VN ghi trong chuỗi). */
export function formatSlot(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${js === 0 ? "CN" : `T${js + 1}`} ${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;
}
