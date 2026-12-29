import test from "node:test";
import assert from "node:assert/strict";
import handler from "./principal-consent-proxy.js";
const u =
  "https://jhn.baronsmariani.org/api/cop/principal-consent/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
test("denies anonymous and foreign-origin POST before network", async () => {
  assert.equal((await handler(new Request(u))).status, 401);
  assert.equal(
    (
      await handler(
        new Request(u, {
          method: "POST",
          headers: {
            authorization: "Bearer some-valid-looking-session",
            origin: "https://attacker.invalid",
          },
          body: "{}",
        })
      )
    ).status,
    403
  );
});
test("fails closed if Caddy Basic Auth is still present upstream", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response("<html>Unauthorized</html>", {
      status: 401,
      headers: { "content-type": "text/html" },
    });
  try {
    const r = await handler(
      new Request(u, { headers: { authorization: "Bearer some-valid-looking-session" } })
    );
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error, "canonical_consent_issuer_unavailable");
  } finally {
    globalThis.fetch = previous;
  }
});
test("forwards only bearer and bounded destination, preserves JSON receipt without issuer privileges", async () => {
  const previous = globalThis.fetch;
  let observed;
  globalThis.fetch = async (target, options) => {
    observed = { target, options };
    return new Response(JSON.stringify({ ok: true, grants_mandate_authority: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const r = await handler(
      new Request(u, { headers: { authorization: "Bearer some-valid-looking-session" } })
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).grants_mandate_authority, false);
    assert.equal(
      observed.target,
      "https://browser.fractavolta.com/api/cop/principal-consent/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    );
    assert.equal(observed.options.headers.authorization, "Bearer some-valid-looking-session");
    assert.equal("cookie" in observed.options.headers, false);
  } finally {
    globalThis.fetch = previous;
  }
});
test("repository request is owner-authenticated POST only and forwarded without scope parameters", async () => {
  const url = "https://jhn.baronsmariani.org/api/cop/principal-consent/repository-request";
  assert.equal((await handler(new Request(url))).status, 405);
  assert.equal(
    (
      await handler(
        new Request(url, {
          method: "POST",
          headers: { origin: "https://jhn.baronsmariani.org" },
          body: "{}",
        })
      )
    ).status,
    401
  );
  assert.equal(
    (
      await handler(
        new Request(url, {
          method: "POST",
          headers: {
            origin: "https://evil.invalid",
            authorization: "Bearer some-valid-looking-session",
          },
          body: "{}",
        })
      )
    ).status,
    403
  );
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (destination, options) => {
    seen = { destination, options };
    return new Response(
      JSON.stringify({
        ok: true,
        challenge_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        grants_mandate_authority: false,
      }),
      { status: 201, headers: { "content-type": "application/json" } }
    );
  };
  try {
    const response = await handler(
      new Request(url, {
        method: "POST",
        headers: {
          origin: "https://jhn.baronsmariani.org",
          authorization: "Bearer some-valid-looking-session",
          "content-type": "application/json",
        },
        body: "{}",
      })
    );
    assert.equal(response.status, 201);
    assert.equal(
      seen.destination,
      "https://browser.fractavolta.com/api/cop/principal-consent/repository-request"
    );
    assert.equal(seen.options.body, "{}");
    assert.equal(seen.options.headers.origin, "https://jhn.baronsmariani.org");
    assert.equal((await response.json()).grants_mandate_authority, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("direct standing activation requires only same-origin Supabase-authenticated POST, no challenge", async () => {
  const u = "https://jhn.baronsmariani.org/api/cop/principal-consent/standing-apply";
  assert.equal((await handler(new Request(u))).status, 405);
  assert.equal(
    (
      await handler(
        new Request(u, {
          method: "POST",
          headers: { origin: "https://jhn.baronsmariani.org" },
          body: "{}",
        })
      )
    ).status,
    401
  );
  assert.equal(
    (
      await handler(
        new Request(u, {
          method: "POST",
          headers: {
            origin: "https://bad.invalid",
            authorization: "Bearer valid-session-placeholder",
          },
          body: "{}",
        })
      )
    ).status,
    403
  );
  const previous = globalThis.fetch;
  let observed;
  globalThis.fetch = async (dest, opts) => {
    observed = { dest, opts };
    return new Response(
      JSON.stringify({ ok: true, mandate_amendment_applied: true, mandate_version: "v5" }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      }
    );
  };
  try {
    const response = await handler(
      new Request(u, {
        method: "POST",
        headers: {
          origin: "https://jhn.baronsmariani.org",
          authorization: "Bearer valid-session-placeholder",
        },
        body: "{}",
      })
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).mandate_version, "v5");
    assert.equal(
      observed.dest,
      "https://browser.fractavolta.com/api/cop/principal-consent/standing-apply"
    );
    assert.equal(observed.opts.body, "{}");
    assert.equal(observed.opts.headers.authorization, "Bearer valid-session-placeholder");
    assert.equal("cookie" in observed.opts.headers, false);
  } finally {
    globalThis.fetch = previous;
  }
});

test("existing consent proxy forwards exact work hash and owner bearer, never grants authority", async () => {
  const url = "https://jhn.baronsmariani.org/api/cop/principal-consent/work-commission";
  const origin = "https://jhn.baronsmariani.org";
  const body = JSON.stringify({ plan_hash: "sha256:" + "a".repeat(64) });
  assert.equal((await handler(new Request(url))).status, 405);
  assert.equal(
    (await handler(new Request(url, { method: "POST", headers: { origin }, body }))).status,
    401
  );
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (destination, options) => {
    calls++;
    assert.equal(
      destination,
      "https://browser.fractavolta.com/api/cop/principal-consent/work-commission"
    );
    assert.equal(options.body, body);
    return Response.json({ ok: true, funded: true, grants_authority: false });
  };
  try {
    assert.equal(
      (
        await handler(
          new Request(url, {
            method: "POST",
            headers: { origin: "https://evil.test", authorization: "Bearer owner-long-token" },
            body,
          })
        )
      ).status,
      403
    );
    const response = await handler(
      new Request(url, {
        method: "POST",
        headers: { origin, authorization: "Bearer owner-long-token" },
        body,
      })
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).grants_authority, false);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test("work observation compatibility relay only forwards authenticated GET", async () => {
  const url = "https://jhn.baronsmariani.org/api/cop/principal-consent/work-observation";
  const headers = { authorization: "Bearer owner-long-token" };
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (destination, opts) => {
      calls++;
      assert.equal(
        destination,
        "https://browser.fractavolta.com/api/cop/principal-consent/work-observation"
      );
      assert.equal(opts.method, "GET");
      return Response.json({ schema: "cogentia.nasa.work/v1", items: [] });
    };
    assert.equal((await handler(new Request(url))).status, 401);
    assert.equal((await handler(new Request(url, { method: "POST", headers }))).status, 405);
    assert.equal((await handler(new Request(url, { headers }))).status, 200);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("native resource ratification is a distinct owner POST without scope parameters", async () => {
  const origin = "https://jhn.baronsmariani.org",
    url = origin + "/api/cop/principal-consent/native-resource-apply";
  assert.equal((await handler(new Request(url))).status, 405);
  assert.equal(
    (await handler(new Request(url, { method: "POST", headers: { origin }, body: "{}" }))).status,
    401
  );
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (dest, opts) => {
    calls++;
    assert.equal(
      dest,
      "https://browser.fractavolta.com/api/cop/principal-consent/native-resource-apply"
    );
    assert.equal(opts.body, "{}");
    return Response.json({ ok: true, mandate_amendment_applied: true, mandate_version: "v9" });
  };
  try {
    const request = (from) =>
      new Request(url, {
        method: "POST",
        headers: { origin: from, authorization: "Bearer owner-session-long" },
        body: "{}",
      });
    assert.equal((await handler(request("https://evil.invalid"))).status, 403);
    assert.equal((await (await handler(request(origin))).json()).mandate_version, "v9");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = old;
  }
});

test("work notebook relay preserves only the semantic filter", async () => {
  const url = "https://jhn.baronsmariani.org/api/cop/principal-consent/work-observation";
  const headers = { authorization: "Bearer owner-long-token" };
  const original = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async (dest, opts) => {
      calls++;
      assert.equal(
        dest,
        "https://browser.fractavolta.com/api/cop/principal-consent/work-observation?notebook=orders"
      );
      assert.equal(opts.method, "GET");
      return Response.json({ schema: "cogentia.nasa.work/v1", notebook: "orders", items: [] });
    };
    assert.equal((await handler(new Request(url + "?notebook=orders"))).status, 401);
    for (const query of [
      "?notebook=orders&identity_ref=agent:jhn",
      "?notebook=other",
      "?notebook=orders&notebook=work",
    ]) {
      assert.equal((await handler(new Request(url + query, { headers }))).status, 404);
    }
    assert.equal((await handler(new Request(url + "?notebook=orders", { headers }))).status, 200);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("step budget extension forwards an exact authenticated owner POST", async () => {
  const origin = "https://jhn.baronsmariani.org";
  const url = origin + "/api/cop/principal-consent/step-budget-apply";
  const body = JSON.stringify({ max_steps: 8192, plan_hash: "sha256:" + "a".repeat(64) });
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (dest, opts) => {
    calls++;
    assert.equal(
      dest,
      "https://browser.fractavolta.com/api/cop/principal-consent/step-budget-apply"
    );
    assert.equal(opts.body, body);
    return Response.json({
      ok: true,
      mandate_amendment_applied: true,
      mandate_version: "v13",
      budget: { limits: { max_steps: 8192 } },
    });
  };
  try {
    assert.equal((await handler(new Request(url))).status, 405);
    const post = (token, from = origin) =>
      handler(
        new Request(url, {
          method: "POST",
          headers: { origin: from, ...(token ? { authorization: "Bearer " + token } : {}) },
          body,
        })
      );
    assert.equal((await post(null)).status, 401);
    assert.equal((await post("owner-session-long", "https://evil.invalid")).status, 403);
    assert.equal((await (await post("owner-session-long")).json()).budget.limits.max_steps, 8192);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("navigation purpose approval forwards only the authenticated exact-plan decision", async () => {
  const url = "https://jhn.baronsmariani.org/api/cop/principal-consent/navigation-purpose-apply";
  assert.equal((await handler(new Request(url))).status, 405);
  const post = (origin, body) =>
    new Request(url, {
      method: "POST",
      headers: { authorization: "Bearer some-valid-looking-session", origin },
      body,
    });
  assert.equal((await handler(post("https://foreign.invalid", "{}"))).status, 403);
  const previous = globalThis.fetch;
  try {
    const body = JSON.stringify({ plan_hash: "sha256:" + "a".repeat(64) });
    globalThis.fetch = async (target, options) => {
      assert.equal(
        target,
        "https://browser.fractavolta.com/api/cop/principal-consent/navigation-purpose-apply"
      );
      assert.equal(options.body, body);
      assert.equal(options.headers.origin, "https://jhn.baronsmariani.org");
      return new Response(JSON.stringify({ ok: true, mandate_amendment_applied: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    assert.equal((await handler(post("https://jhn.baronsmariani.org", body))).status, 200);
  } finally {
    globalThis.fetch = previous;
  }
});
