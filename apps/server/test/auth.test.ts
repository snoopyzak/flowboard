import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, register, resetDb, startApp, type TestApp } from "./helpers.js";

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(async () => t.app.close());
beforeEach(async () => resetDb(t));

describe("auth", () => {
  it("registers, reads the session and logs out", async () => {
    const s = await register(t, "Ada");
    expect(s.user.email).toBe("ada@test.dev");
    const me = await api(t, s, "GET", "/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe("Ada");

    const res = await t.app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: s.cookie },
    });
    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === "fb_session")?.value).toBe("");
  });

  it("sets an httpOnly, SameSite=Lax session cookie", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "grace@test.dev", name: "Grace", password: "password123" },
    });
    const cookie = res.cookies.find((c) => c.name === "fb_session")!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("Lax");
    expect(res.json().user).not.toHaveProperty("passwordHash");
  });

  it("rejects duplicate emails case-insensitively", async () => {
    await register(t, "Ada");
    const res = await api(t, null, "POST", "/api/auth/register", {
      email: "ADA@test.dev",
      name: "Other",
      password: "password123",
    });
    expect(res.status).toBe(409);
  });

  it("validates input", async () => {
    const res = await api(t, null, "POST", "/api/auth/register", {
      email: "nope",
      name: "",
      password: "short",
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it("logs in with the right password only", async () => {
    await register(t, "Ada");
    const bad = await api(t, null, "POST", "/api/auth/login", {
      email: "ada@test.dev",
      password: "wrong-password",
    });
    expect(bad.status).toBe(401);
    const unknown = await api(t, null, "POST", "/api/auth/login", {
      email: "who@test.dev",
      password: "password123",
    });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toBe(bad.body.error); // no email enumeration
    const ok = await api(t, null, "POST", "/api/auth/login", {
      email: "Ada@test.dev",
      password: "password123",
    });
    expect(ok.status).toBe(200);
  });

  it("requires a valid session", async () => {
    expect((await api(t, null, "GET", "/api/boards")).status).toBe(401);
    const forged = await t.app.inject({
      method: "GET",
      url: "/api/boards",
      headers: { cookie: "fb_session=abc.def.ghi" },
    });
    expect(forged.statusCode).toBe(401);
  });

  it("rate limits login attempts", async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await api(t, null, "POST", "/api/auth/login", { email: "x@test.dev", password: "password123" }))
        .status;
    }
    expect(last).toBe(429);
  });
});
