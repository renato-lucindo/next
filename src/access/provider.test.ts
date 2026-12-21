import { describe, expect, it } from "vitest";
import { SupabaseAccess } from "./provider";

const id = "10000000-0000-4000-8000-000000000001";
const tokens = {
  access_token: "fixture-access",
  refresh_token: "fixture-refresh",
  expires_in: 900,
};
const config = { url: "https://auth.example.test", key: "fixture-publishable" };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("server-only Supabase access", () => {
  it("starts fresh identity and permission checks together for a sealed session identity", async () => {
    const requests: Request[] = [];
    const identity = deferred<Response>();
    const permission = deferred<Response>();
    const provider = new SupabaseAccess(config, async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      return request.url.includes("/auth/v1/user")
        ? identity.promise
        : permission.promise;
    });
    const result = provider.authorize("fixture-access", id);
    try {
      expect(requests).toHaveLength(2);
      expect(new URL(requests[1].url).searchParams.get("user_id")).toBe(
        `eq.${id}`,
      );
      expect(
        requests.every(
          (r) => r.headers.get("authorization") === "Bearer fixture-access",
        ),
      ).toBe(true);
    } finally {
      identity.resolve(Response.json({ id, is_anonymous: false }));
      permission.resolve(Response.json([{ user_id: id, enabled: true }]));
      await result;
    }
  });

  it("never trusts the sealed hint alone and observes revocation on each authorization", async () => {
    let enabled = true;
    let returnedId = id;
    const provider = new SupabaseAccess(config, async (input) =>
      Response.json(
        String(input).includes("/auth/v1/user")
          ? {
              id: returnedId,
              is_anonymous: false,
              user_metadata: { admin: true },
            }
          : [{ user_id: id, enabled }],
      ),
    );
    expect(await provider.authorize("fixture-access", id)).toEqual({
      id,
      role: "admin",
    });
    enabled = false;
    await expect(
      provider.authorize("fixture-access", id),
    ).rejects.toMatchObject({ status: 403 });
    enabled = true;
    returnedId = "10000000-0000-4000-8000-000000000002";
    await expect(
      provider.authorize("fixture-access", id),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("fails closed for parallel upstream errors, anonymous identity and malformed permission", async () => {
    for (const [authStatus, user, adminStatus, rows, expected] of [
      [401, {}, 500, {}, 401],
      [200, { id }, 500, {}, 503],
      [
        200,
        { id, is_anonymous: true },
        200,
        [{ user_id: id, enabled: true }],
        403,
      ],
      [200, { id }, 200, { user_id: id, enabled: true }, 503],
      [
        200,
        { id },
        200,
        [{ user_id: "10000000-0000-4000-8000-000000000002", enabled: true }],
        403,
      ],
    ] as const) {
      const provider = new SupabaseAccess(config, async (input) =>
        String(input).includes("/auth/v1/user")
          ? Response.json(user, { status: authStatus })
          : Response.json(rows, { status: adminStatus }),
      );
      await expect(
        provider.authorize("fixture-access", id),
      ).rejects.toMatchObject({ status: expected });
    }
  });

  it("sends password/refresh only to Auth and calculates expiry", async () => {
    const requests: Request[] = [];
    const provider = new SupabaseAccess(
      config,
      async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json(tokens);
      },
      () => 1000,
    );
    expect(
      await provider.signIn({
        email: "admin@example.test",
        password: "fixture-password",
      }),
    ).toEqual({
      accessToken: "fixture-access",
      refreshToken: "fixture-refresh",
      expiresAt: 901000,
    });
    await provider.refresh("fixture-refresh");
    expect(requests.map((r) => new URL(r.url).search)).toEqual([
      "?grant_type=password",
      "?grant_type=refresh_token",
    ]);
    expect(await requests[0].json()).toEqual({
      email: "admin@example.test",
      password: "fixture-password",
    });
    expect(requests[0].headers.get("apikey")).toBe("fixture-publishable");
  });

  it("verifies identity with Auth and checks fresh RLS using the user JWT", async () => {
    const requests: Request[] = [];
    const provider = new SupabaseAccess(config, async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      return request.url.includes("/auth/v1/user")
        ? Response.json({
            id,
            is_anonymous: false,
            user_metadata: { admin: true },
          })
        : Response.json([{ user_id: id, enabled: true }]);
    });
    expect(await provider.authorize("fixture-access")).toEqual({
      id,
      role: "admin",
    });
    expect(requests).toHaveLength(2);
    expect(
      requests.every(
        (r) => r.headers.get("authorization") === "Bearer fixture-access",
      ),
    ).toBe(true);
    expect(new URL(requests[1].url).searchParams.get("select")).toBe(
      "user_id,enabled",
    );
  });

  it("does not accept user metadata or a different/disabled admin row", async () => {
    for (const row of [
      [],
      [{ user_id: id, enabled: false }],
      [{ user_id: "10000000-0000-4000-8000-000000000002", enabled: true }],
    ]) {
      const provider = new SupabaseAccess(config, async (input) =>
        Response.json(
          String(input).includes("/auth/v1/user")
            ? { id, user_metadata: { admin: true } }
            : row,
        ),
      );
      await expect(provider.authorize("fixture-access")).rejects.toMatchObject({
        status: 403,
        code: "not_authorized",
      });
    }
  });

  it("sanitizes provider failures and distinguishes credentials from outage", async () => {
    for (const [status, expected] of [
      [400, 401],
      [429, 429],
      [500, 503],
    ]) {
      const provider = new SupabaseAccess(config, async () =>
        Response.json(
          { message: "fixture-private-provider-value" },
          { status },
        ),
      );
      const error = await provider
        .signIn({ email: "admin@example.test", password: "fixture-password" })
        .catch((e: unknown) => e);
      expect(error).toMatchObject({ status: expected });
      expect(String(error)).not.toContain("fixture-private-provider-value");
    }
  });

  it("rejects anonymous identities and malformed or excessive provider responses", async () => {
    const anonymous = new SupabaseAccess(config, async () =>
      Response.json({ id, is_anonymous: true }),
    );
    await expect(anonymous.authorize("fixture-access")).rejects.toMatchObject({
      status: 403,
    });
    for (const response of [
      Response.json({ access_token: "partial" }),
      new Response("a".repeat(65537)),
    ]) {
      const provider = new SupabaseAccess(config, async () => response);
      await expect(provider.refresh("fixture-refresh")).rejects.toMatchObject({
        status: 503,
      });
    }
  });

  it("authorizes an enabled game_operator via operator_access when not in admin_access", async () => {
    let operatorEnabled = true;
    const provider = new SupabaseAccess(config, async (input) => {
      const url = String(input);
      if (url.includes("/auth/v1/user"))
        return Response.json({ id, is_anonymous: false });
      if (url.includes("/rest/v1/admin_access")) return Response.json([]);
      if (url.includes("/rest/v1/operator_access"))
        return Response.json([
          { user_id: id, role: "game_operator", enabled: operatorEnabled },
        ]);
      return Response.json([], { status: 404 });
    });
    expect(await provider.authorize("fixture-access", id)).toEqual({
      id,
      role: "game_operator",
    });
    operatorEnabled = false;
    await expect(
      provider.authorize("fixture-access", id),
    ).rejects.toMatchObject({ status: 403, code: "not_authorized" });
  });

  it("requests password recovery and updates password while sanitizing upstream errors", async () => {
    const requests: Request[] = [];
    const provider = new SupabaseAccess(config, async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      if (request.url.includes("/auth/v1/recover")) return Response.json({});
      if (request.url.includes("/auth/v1/user") && request.method === "PUT")
        return Response.json({ id });
      return Response.json({}, { status: 404 });
    });
    await provider.requestPasswordRecovery(
      "operador@example.test",
      "https://admin.example.test",
    );
    await provider.updatePassword("fixture-recovery-token", "nova-senha-123");
    expect(requests).toHaveLength(2);
    expect(requests[0].url).toBe(
      "https://auth.example.test/auth/v1/recover?redirect_to=https%3A%2F%2Fadmin.example.test",
    );
    expect(requests[1].method).toBe("PUT");
    expect(requests[1].headers.get("authorization")).toBe(
      "Bearer fixture-recovery-token",
    );

    const samePassword = new SupabaseAccess(config, async () =>
      Response.json({ message: "secret-upstream-detail" }, { status: 422 }),
    );
    const err422 = await samePassword
      .updatePassword("fixture-recovery-token", "nova-senha-123")
      .catch((e: unknown) => e);
    expect(err422).toMatchObject({ status: 400, code: "invalid_password" });
    expect(String(err422)).not.toContain("secret-upstream-detail");

    const expired = new SupabaseAccess(config, async () =>
      Response.json({ message: "expired-secret" }, { status: 401 }),
    );
    await expect(
      expired.updatePassword("fixture-recovery-token", "nova-senha-123"),
    ).rejects.toMatchObject({ status: 401, code: "invalid_recovery_link" });
  });
});
