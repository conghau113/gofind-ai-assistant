import { describe, expect, it } from "vitest";
import { ApiError } from "../../shared/contract.ts";
import { createApp, ROUTES } from "../src/app.ts";

const app = createApp();

describe("khung API", () => {
  it("/api/health trả 200", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
  });

  it.each(ROUTES)("%s %s trả 501 theo ApiError", async (method, path) => {
    const res = await app.request(path.replace(/:(\w+)/g, "x"), { method });
    expect(res.status).toBe(501);
    expect(ApiError.safeParse(await res.json()).success).toBe(true);
  });

  it("API không tồn tại trả 404 theo ApiError", async () => {
    const res = await app.request("/api/khong-co");
    expect(res.status).toBe(404);
    expect(ApiError.safeParse(await res.json()).success).toBe(true);
  });
});
