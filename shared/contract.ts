/* GoFind — shared/contract.ts. NGUỒN DUY NHẤT cho kiểu dữ liệu. Chỉ Tech Lead được sửa.
 *
 * API (JSON; lỗi luôn theo ApiError; validation lỗi KHÔNG được echo lại input)
 * GET    /api/health
 * GET    /api/state?session_id=            -> AppState
 * POST   /api/chat                         ChatBody -> AppState
 * PATCH  /api/brief/:key                   { value, session_id } -> SearchBrief   (user_edit, confirmed, xoá conflict)
 * DELETE /api/brief/:key?session_id=       -> SearchBrief
 * PATCH  /api/confirmations/:id            { params: ActionParams, session_id } -> Confirmation (token MỚI, token cũ chết)
 * POST   /api/confirmations/:id/confirm    { token, session_id } -> { confirmation, message: ChatMessage }  (409 nếu sai/đã dùng/hết slot)
 * POST   /api/confirmations/:id/cancel     { session_id } -> Confirmation
 * GET    /api/listings                     -> ListingView[]  (che SĐT theo vai đang lưu ở server)
 * GET    /api/owners                       -> { owner_id, name }[]
 * GET    /api/places                       -> Place[]        (địa điểm mốc đã nạp, để hiện tên và chọn mốc)
 * GET    /api/audit                        -> { id, at, real_at, actor, action, params, result }[]
 * GET    /api/logs                         -> EvalLog        (thêm ?download=1 để tải file)
 * DELETE /api/logs                         -> { ok: true }
 * GET    /api/settings/model               -> ModelSettingsView
 * PUT    /api/settings/model               ModelSettingsBody -> ModelSettingsView
 * DELETE /api/settings/model               -> ModelSettingsView (xoá khoá)
 * POST   /api/settings/model/test          -> { ok, message, latency_ms }  (lần gọi này CŨNG vào CallLog)
 * POST   /api/admin/import                 ImportBody -> { listings, places, duplicates, skipped: { index, id, reason }[] }  (kiểm từng tin; tin lỗi bị bỏ qua, không làm hỏng cả file)
 * POST   /api/admin/session                -> { session_id }  (giữ Search Brief)
 * POST   /api/admin/reset                  -> { session_id }  (xoá brief, chat, plan, xác nhận, lịch đã đặt, audit; về giờ thật, vai renter, bỏ mã nhiệm vụ.
 *                                             GIỮ tin đã nạp, cấu hình model và nhật ký token; mỗi thứ có nút xoá riêng)
 * PUT    /api/admin/role                   { role, user_id? } -> AppState  (owner bắt buộc user_id có trong /api/owners)
 * PUT    /api/admin/clock                  { now: ISO | null } -> { now }
 * PUT    /api/admin/task                   { task_id } -> { task_id }
 */
import { z } from "zod";

// ---------- Listing ----------
export const Role = z.enum(["guest", "renter", "owner"]);
export const PetPolicy = z.enum(["none", "cat_ok", "dog_ok", "all_ok", "unknown"]);
const Iso = z.iso.datetime({ offset: true });

export const Place = z.object({
  id: z.string(), name: z.string(), aliases: z.array(z.string()).default([]),
  lat: z.number(), lng: z.number(),
});
export const ListingRaw = z.object({ // chỉ sống trong server/data, không bao giờ trả ra API
  id: z.string(), title: z.string(), area: z.string(), address_hint: z.string().default(""),
  lat: z.number(), lng: z.number(),
  price_vnd: z.number().int().positive(), price_updated_at: z.iso.date(),
  bedrooms: z.number().int().min(0), size_m2: z.number().positive(),
  pet_policy: PetPolicy.default("unknown"), description: z.string().default(""),
  contact: z.object({ owner_id: z.string(), name: z.string(), phone: z.string() }),
  viewing_slots: z.array(Iso).default([]), posted_at: Iso, status: z.string(),
});
export const ImportBody = z.object({
  mode: z.enum(["append", "replace"]),
  data: z.object({ places: z.array(z.unknown()).default([]), listings: z.array(z.unknown()) }), // server parse từng phần tử bằng Place / ListingRaw
});
export const ListingView = ListingRaw.extend({ // mọi API chỉ trả kiểu này
  phone_masked: z.boolean(), price_stale: z.boolean(), is_new: z.boolean(),
  duplicate_ids: z.array(z.string()),
  distance: z.object({ place_id: z.string(), place_name: z.string(), km: z.number(), estimated: z.literal(true) }).nullable(),
  match_notes: z.array(z.string()), // "giá cũ", "cần hỏi chủ về mèo"...
});

// ---------- Search Brief ----------
export const BriefValues = {
  areas: z.array(z.string()).min(1),
  budget_max: z.number().int().positive(),
  budget_min: z.number().int().positive(),
  bedrooms: z.number().int().min(0),
  size_min: z.number().positive(),
  pet: z.enum(["none", "cat", "dog", "cat_and_dog"]),
  landmark: z.string(),   // place id
  view_date: z.iso.date(),
} as const;
export const CriterionStatus = z.enum(["confirmed", "inferred", "missing", "stale"]);
const criterion = <T extends z.ZodType>(value: T) => z.object({
  value: value.nullable(), status: CriterionStatus,
  source: z.enum(["user_message", "user_edit", "quick_reply", "inference", "none"]),
  source_ref: z.string().nullable(), // message id
  updated_at: Iso.nullable(), confirmed_at: Iso.nullable(),
  conflict: z.object({ value, source_ref: z.string(), detected_at: Iso }).nullable(),
});
export const SearchBrief = z.object({
  areas: criterion(BriefValues.areas), budget_max: criterion(BriefValues.budget_max),
  budget_min: criterion(BriefValues.budget_min), bedrooms: criterion(BriefValues.bedrooms),
  size_min: criterion(BriefValues.size_min), pet: criterion(BriefValues.pet),
  landmark: criterion(BriefValues.landmark), view_date: criterion(BriefValues.view_date),
});
export const BriefKey = z.enum(Object.keys(BriefValues) as [keyof typeof BriefValues, ...(keyof typeof BriefValues)[]]);

// ---------- Kết quả hiểu câu (LLM hoặc rule đều trả kiểu này) ----------
export const Goal = z.enum(["search", "check_new", "compare", "distance", "check_slots", "book_viewing",
  "draft_message", "send_message", "ask_listing", "update_brief", "smalltalk", "unclear"]);
export const Understanding = z.object({
  goals: z.array(Goal).min(1), top_n: z.number().int().min(1).max(5).nullable(),
  criteria: z.array(z.object({
    key: BriefKey, raw: z.string(), // chuỗi gốc, vd "10 củ"; CODE chuẩn hoá, model không tự tính
    op: z.enum(["set", "change", "remove"]), certainty: z.enum(["explicit", "implied"]),
  })),
  listing_ref: z.string().nullable(), // "căn thứ 2"
  time_raw: z.string().nullable(),    // "9h sáng thứ 7 này"
  question: z.string().nullable(),
  unsupported: z.array(z.string()), // yêu cầu chưa lọc được ("ban công", "gần sông"): phải nói rõ, không lờ đi
});

// ---------- Plan ----------
export const Budget = z.object({ input_tokens: z.number().int(), output_tokens: z.number().int(), model_calls: z.number().int(), timeout_ms: z.number().int() });
export const SubtaskStatus = z.enum(["pending", "running", "waiting_input", "waiting_confirmation", "done", "failed", "skipped"]);
export const Subtask = z.object({
  id: z.string(), goal: z.string(), agent: z.string(), // "code" nếu không gọi model
  allowed_tools: z.array(z.string()), inputs: z.array(z.string()), // "brief.areas", "S2.top"
  output_schema: z.record(z.string(), z.unknown()), depends_on: z.array(z.string()),
  done_when: z.array(z.object({ check: z.string(), args: z.record(z.string(), z.unknown()) })), // tên hàm kiểm trong code
  budget: Budget, needs_confirmation: z.boolean(),
  on_failure: z.object({ max_retries: z.number().int(), fallback: z.string(), replan_when: z.array(z.string()) }),
  status: SubtaskStatus, tokens_used: z.number().int(), error: z.string().nullable(),
});
export const Plan = z.object({
  id: z.string(), version: z.number().int(), task_id: z.string(), request: z.string(),
  total_budget: Budget, budget_policy: z.object({ warn_at: z.number(), on_warn: z.string(), on_exceed: z.string() }),
  parallel_groups: z.array(z.array(z.string())), sync_points: z.array(z.string()),
  risks: z.array(z.string()), replan_triggers: z.array(z.string()),
  subtasks: z.array(Subtask), created_at: Iso,
});

// ---------- Confirmation ----------
export const ActionType = z.enum(["book_viewing", "send_message"]);
export const ActionParams = z.object({
  listing_id: z.string(), slot: Iso.nullable(), message: z.string().nullable(),
});
export const Confirmation = z.object({
  id: z.string(), action: ActionType, params: ActionParams,
  token: z.string(), // đổi mới mỗi lần sửa params
  status: z.enum(["pending", "executed", "cancelled", "expired"]),
  slot_options: z.array(Iso), listing_title: z.string(), expires_at: Iso,
});

// ---------- Chat ----------
export const QuickReply = z.object({ label: z.string(), action: z.string(), payload: z.record(z.string(), z.unknown()) });
export const ChatBody = z.object({
  session_id: z.string(), message: z.string().max(4000).optional(),
  quick_reply: QuickReply.optional(),
}).refine((b) => !!b.message !== !!b.quick_reply, "Cần đúng một trong message hoặc quick_reply");
export const ChatMessage = z.object({
  id: z.string(), role: z.enum(["user", "assistant"]), text: z.string(),
  assumptions: z.array(z.string()), question: z.string().nullable(), // tối đa một câu hỏi
  quick_replies: z.array(QuickReply), listings: z.array(ListingView),
  confirmation_ids: z.array(z.string()), plan_id: z.string().nullable(),
  mode: z.enum(["mock", "llm", "code"]), created_at: Iso,
});

// ---------- Nhật ký đánh giá (được thêm trường, không được bớt) ----------
export const CallLog = z.object({
  call_id: z.string(), turn: z.number().int(), agent: z.string(), subtask_id: z.string().nullable(),
  purpose: z.string(), input_tokens: z.number().int(), cached_input_tokens: z.number().int(),
  output_tokens: z.number().int(), usage_source: z.enum(["provider", "estimated"]),
  retry_of: z.string().nullable(), latency_ms: z.number().int(),
  status: z.enum(["ok", "http_error", "network_error", "invalid_output"]), http_status: z.number().int().nullable(),
});
export const EvalLog = z.object({
  run_id: z.string(), model: z.string(), provider_host: z.string(),
  tasks: z.array(z.object({
    task_id: z.string(), duration_ms: z.number().int(), plan: z.unknown(),
    subtasks: z.array(z.object({ id: z.string(), status: SubtaskStatus, tokens_used: z.number().int(), token_budget: z.number().int() })),
    calls: z.array(CallLog),
    totals: z.object({ calls: z.number().int(), input_tokens: z.number().int(), output_tokens: z.number().int(), total_tokens: z.number().int() }),
  })),
});

// ---------- Settings & state ----------
export const ModelSettingsBody = z.object({ base_url: z.url({ protocol: /^https?$/ }), model: z.string().min(1),
  api_key: z.string().min(1).optional() }); // bỏ trống: giữ khoá cũ CHỈ KHI base_url không đổi, đổi base_url thì xoá khoá
export const ModelSettingsView = z.object({ base_url: z.string().nullable(), model: z.string().nullable(), key_masked: z.string().nullable(), mode: z.enum(["mock", "llm"]) });
export const AppState = z.object({
  session_id: z.string(), role: Role, user_id: z.string(), task_id: z.string(),
  now: Iso, clock_overridden: z.boolean(), brief: SearchBrief, messages: z.array(ChatMessage),
  plan: Plan.nullable(), confirmations: z.array(Confirmation), settings: ModelSettingsView,
});
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

export type TListingView = z.infer<typeof ListingView>;
export type TSearchBrief = z.infer<typeof SearchBrief>;
export type TPlan = z.infer<typeof Plan>;
export type TUnderstanding = z.infer<typeof Understanding>;
export type TConfirmation = z.infer<typeof Confirmation>;
export type TChatMessage = z.infer<typeof ChatMessage>;
export type TAppState = z.infer<typeof AppState>;
export type TEvalLog = z.infer<typeof EvalLog>;
