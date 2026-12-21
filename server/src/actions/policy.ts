// Cổng phân tầng rủi ro DUY NHẤT. Mọi hành động hỏi ở đây trước khi chạy.
// R0 đọc, R1 nháp: tự làm. R2 cam kết với bên thứ ba: bắt buộc thẻ xác nhận. R3 tài chính/pháp lý: luôn từ chối.
// Hành động lạ: từ chối (đóng mặc định).
import { fold } from "../normalize/text.ts";

export type Tier = "read" | "draft" | "commit" | "finance_legal";
export type Decision = "auto" | "confirm" | "refuse";

const TIER: Record<string, Tier> = {
  search: "read", check_new: "read", compare: "read", distance: "read", check_slots: "read", ask_listing: "read",
  draft_message: "draft",
  book_viewing: "commit", send_message: "commit",
  deposit: "finance_legal", transfer_money: "finance_legal", sign_contract: "finance_legal",
};

export function tierOf(action: string): Tier | null {
  return TIER[action] ?? null;
}

export function decide(action: string): Decision {
  const t = tierOf(action);
  if (t === "read" || t === "draft") return "auto";
  if (t === "commit") return "confirm";
  return "refuse";
}

// Câu yêu cầu làm việc tài chính/pháp lý. Chỉ nhận diện để từ chối và ghi audit, không bao giờ thực thi.
const FINANCE_LEGAL: [RegExp, string, string][] = [
  [/\b(dat coc|coc (luon|truoc|giu cho|tien)|chuyen coc)\b/, "deposit", "đặt cọc"],
  [/\b(chuyen (tien|khoan)|thanh toan|tra tien)\b/, "transfer_money", "chuyển tiền"],
  [/\b(ky (hop dong|hd)|lam hop dong)\b/, "sign_contract", "ký hợp đồng"],
];

/** Các hành động R3 người dùng vừa yêu cầu, theo thứ tự trong bảng. */
export function financeLegalRequests(text: string): { action: string; label: string }[] {
  const s = fold(text);
  return FINANCE_LEGAL.filter(([re]) => re.test(s)).map(([, action, label]) => ({ action, label }));
}
