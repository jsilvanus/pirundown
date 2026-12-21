import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionDispatcher } from "../src/actions/action-dispatcher.js";
import { VariableStore } from "../src/variables/variable-store.js";
import { VarfetchEngine } from "../src/variables/varfetch-engine.js";
import { PipgmActionSchema } from "../src/schema/rundown-v2.js";
import type { AppConfig } from "../src/config.js";

const config: AppConfig = {
  port: 3400,
  host: "0.0.0.0",
  pigatewayUrl: "http://gateway.test",
  picamUrl: "http://cam.test",
  pitallyUrl: "http://light.test",
  piprogramUrl: "http://pgm.test",
  autoConnectGateway: false,
  hymnGraphicTemplateId: "music",
} as AppConfig;

test("pipgm action with fields shows the fill-in template with the rundown values as bindings", async () => {
  const calls: Array<{ body: any }> = [];
  const mockFetch: typeof fetch = async (_url, init) => {
    calls.push({ body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const store = new VariableStore();
  const dispatcher = new ActionDispatcher(config, store, new VarfetchEngine(store), mockFetch);

  const result = await dispatcher.dispatch({ pipgm: { templateId: "name-slate", fields: { Title: "Pastori A", Description: "Kirkkoherra" } } } as any);
  assert.equal(result.ok, true);
  assert.equal(calls[0]?.body.action, "graphics:show");
  assert.deepEqual(calls[0]?.body.params, { templateId: "name-slate", data: { Title: "Pastori A", Description: "Kirkkoherra" } });
});

test("pipgm fields default to the hymn template when no templateId is given", async () => {
  const calls: Array<{ body: any }> = [];
  const mockFetch: typeof fetch = async (_url, init) => {
    calls.push({ body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const store = new VariableStore();
  const dispatcher = new ActionDispatcher(config, store, new VarfetchEngine(store), mockFetch);
  await dispatcher.dispatch({ pipgm: { fields: { Title: "Virsi 123" } } } as any);
  assert.deepEqual(calls[0]?.body.params, { templateId: "music", data: { Title: "Virsi 123" } });
});

test("schema accepts fields and templateId and refuses non-text fields", () => {
  assert.equal(PipgmActionSchema.safeParse({ pipgm: { templateId: "x", fields: { Title: "a", Description: 3 } } }).success, true);
  assert.equal(PipgmActionSchema.safeParse({ pipgm: { fields: { Title: { nested: true } } } }).success, false);
});
