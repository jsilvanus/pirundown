import { test } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
import { decide, readAccessKeys, readEnforceMode, routeLevel, levelFromAuthorization } from "../src/access.js";
import { fileURLToPath } from "node:url";

const KEYS = {
  PIRUNDOWN_KEY_VIEW: "key-view",
  PIRUNDOWN_KEY_CONTENT_CREATION: "key-content",
  PIRUNDOWN_KEY_OPERATE: "key-operate",
  PIRUNDOWN_KEY_SETUP: "key-setup",
  PIRUNDOWN_KEY_ADMIN: "key-admin",
};

function configFor(mode: "off" | "log" | "on") {
  const keys = readAccessKeys(KEYS, "PIRUNDOWN");
  const config: AppConfig = {
    port: 3400,
    host: "0.0.0.0",
    pigatewayUrl: "http://gateway.test",
    picamUrl: "http://cam.test",
    pitallyUrl: "http://light.test",
    piprogramUrl: "http://pgm.test",
    autoConnectGateway: false,
    defaultRundownPath: fileURLToPath(new URL("../examples/sunday-mass.yaml", import.meta.url)),
    access: { mode, keys },
  };
  return config;
}

async function appFor(mode: "off" | "log" | "on") {
  return (
    await buildApp(configFor(mode), {
      fetchFn: async () => new Response(JSON.stringify({ ok: true })),
    })
  ).app;
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

test("pirundown access: flag, keys and classes", () => {
  assert.equal(readEnforceMode({}, "PIRUNDOWN"), "off");
  const keys = readAccessKeys(KEYS, "PIRUNDOWN");
  assert.equal(levelFromAuthorization("Bearer key-setup", keys), "setup");
  assert.equal(routeLevel("POST", "/api/v1/rundown/fire"), "operate");
  assert.equal(routeLevel("POST", "/api/v1/rundown/load"), "setup");
  assert.equal(routeLevel("GET", "/api/v1/rundown"), "view");
  assert.equal(decide("POST", "/api/v1/rundown/next", "Bearer key-content", keys).status, 403);
});

test("pirundown access log: refused requests are still served", async (t) => {
  const app = await appFor("log");
  t.after(() => app.close());
  const res = await app.inject({ method: "POST", url: "/api/v1/rundown/next" });
  assert.notEqual(res.statusCode, 401);
  assert.notEqual(res.statusCode, 403);
});

test("pirundown access on: 401, 403, then served; health open", async (t) => {
  const app = await appFor("on");
  t.after(() => app.close());
  assert.equal((await app.inject({ method: "GET", url: "/health" })).statusCode, 200);
  assert.equal((await app.inject({ method: "GET", url: "/api/v1/status" })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/api/v1/status", headers: bearer("key-view") })).statusCode, 200);
  assert.equal((await app.inject({ method: "POST", url: "/api/v1/rundown/next" })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: "/api/v1/rundown/next", headers: bearer("key-content") })).statusCode, 403);
  const ok = await app.inject({ method: "POST", url: "/api/v1/rundown/next", headers: bearer("key-operate") });
  assert.notEqual(ok.statusCode, 401);
  assert.notEqual(ok.statusCode, 403);
  assert.equal((await app.inject({ method: "POST", url: "/api/v1/rundown/load", headers: bearer("key-operate") })).statusCode, 403);
});

test("pirundown access off: no token needed, as before", async (t) => {
  const app = await appFor("off");
  t.after(() => app.close());
  assert.equal((await app.inject({ method: "GET", url: "/api/v1/status" })).statusCode, 200);
});
