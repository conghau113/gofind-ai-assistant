import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";

// Bản build của web: mặc định ../../web/dist tính từ file này.
const WEB_DIST = process.env.WEB_DIST ?? fileURLToPath(new URL("../../web/dist", import.meta.url));

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

// Mọi route trong shared/contract.ts. Route chưa làm trả 501.
export const ROUTES: [Method, string][] = [
  ["GET", "/api/state"],
  ["POST", "/api/chat"],
  ["PATCH", "/api/brief/:key"],
  ["DELETE", "/api/brief/:key"],
  ["PATCH", "/api/confirmations/:id"],
  ["POST", "/api/confirmations/:id/confirm"],
  ["POST", "/api/confirmations/:id/cancel"],
  ["GET", "/api/listings"],
  ["GET", "/api/owners"],
  ["GET", "/api/audit"],
  ["GET", "/api/logs"],
  ["DELETE", "/api/logs"],
  ["GET", "/api/settings/model"],
  ["PUT", "/api/settings/model"],
  ["DELETE", "/api/settings/model"],
  ["POST", "/api/settings/model/test"],
  ["POST", "/api/admin/import"],
  ["POST", "/api/admin/session"],
  ["POST", "/api/admin/reset"],
  ["PUT", "/api/admin/role"],
  ["PUT", "/api/admin/clock"],
  ["PUT", "/api/admin/task"],
];

export function apiError(c: Context, status: 400 | 403 | 404 | 409 | 500 | 501, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function createApp() {
  const app = new Hono();

  app.get("/api/health", (c) => c.json({ ok: true }));

  for (const [method, path] of ROUTES) {
    app.on(method, path, (c) => apiError(c, 501, "not_implemented", "Chức năng này chưa làm."));
  }

  app.all("/api/*", (c) => apiError(c, 404, "not_found", "Không có API này."));

  // Web tĩnh + SPA fallback.
  app.use("*", serveStatic({ root: WEB_DIST }));
  app.get("*", (c) => {
    const index = `${WEB_DIST}/index.html`;
    if (!existsSync(index)) return c.text("Chưa build web. Chạy: npm run build", 404);
    return c.html(readFileSync(index, "utf8"));
  });

  // Không bao giờ trả chi tiết lỗi nội bộ (có thể chứa dữ liệu nhạy cảm).
  app.onError((err, c) => {
    console.error("Lỗi không xử lý:", err.name);
    return apiError(c, 500, "internal", "Lỗi máy chủ.");
  });

  return app;
}
