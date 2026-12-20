import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRundownYaml } from "../src/parser/yaml-parser.js";
import { CameraPresetResolver, toPresetRef } from "../src/cameras/preset-resolver.js";
import { ActionDispatcher } from "../src/actions/action-dispatcher.js";
import { VariableStore } from "../src/variables/variable-store.js";
import { VarfetchEngine } from "../src/variables/varfetch-engine.js";
import { RundownEngine, latestStateActions } from "../src/engine/rundown-engine.js";
import { CueMatcher } from "../src/cues/cue-matcher.js";
import { RundownEventBroker } from "../src/events.js";
import type { AppConfig } from "../src/config.js";

const config: AppConfig = {
  port: 3400,
  host: "0.0.0.0",
  pigatewayUrl: "http://gateway.test",
  picamUrl: "http://cam.test",
  pitallyUrl: "http://light.test",
  piprogramUrl: "http://pgm.test",
  hymnGraphicTemplateId: "music",
  autoConnectGateway: false,
};

function recordingFetch(picamPresets: Array<{ id: number; name?: string }> | "down" = []) {
  const calls: Array<{ url: string; body?: any }> = [];
  const fetchFn: typeof fetch = async (url, init) => {
    const u = String(url);
    if (u.includes("/api/v1/cameras/")) {
      if (picamPresets === "down") throw new Error("picam unreachable");
      calls.push({ url: u });
      return new Response(JSON.stringify({ id: "cam1", presets: picamPresets }), { status: 200 });
    }
    calls.push({ url: u, body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  return { calls, fetchFn };
}

test("schema - hymn actions default to pigraphics and piprogram needs a feed", () => {
  const ok = parseRundownYaml(`
version: 2
title: t
rundown:
  - id: a
    title: A
    actions:
      - pipgm: { hymn: 332 }
      - pipgm: { hymn: 450, target: piprogram, feed: PiPGM2 }
      - "pgm:hymn:228"
`);
  assert.equal(ok.ok, true, ok.errors?.join("; "));
  const actions = ok.data!.rundown[0]!.actions as any[];
  assert.deepEqual(actions[0], { pipgm: { hymn: 332, target: "pigraphics" } });
  assert.deepEqual(actions[1], { pipgm: { hymn: 450, target: "piprogram", feed: "PiPGM2" } });
  assert.deepEqual(actions[2], { pipgm: { hymn: "228", target: "pigraphics" } });

  const missingFeed = parseRundownYaml(`
version: 2
title: t
rundown:
  - id: a
    title: A
    actions:
      - pipgm: { hymn: 332, target: piprogram }
`);
  assert.equal(missingFeed.ok, false);
  assert.match(missingFeed.errors!.join(" "), /need a feed/);
});

test("schema - camera presets accept {number, name}, numbers and names; out-of-range numbers fail", () => {
  const ok = parseRundownYaml(`
version: 2
title: t
rundown:
  - id: a
    title: A
    actions:
      - cam: { id: 1, preset: { number: 2, name: Lukupulpetti } }
      - cam: { id: 2, preset: 5 }
      - cam: { id: 2, preset: altar }
`);
  assert.equal(ok.ok, true, ok.errors?.join("; "));

  const bad = parseRundownYaml(`
version: 2
title: t
rundown:
  - id: a
    title: A
    actions:
      - cam: { id: 1, preset: { number: 300, name: X } }
`);
  assert.equal(bad.ok, false);
});

test("preset refs - name wins when stored, number is the fallback", async () => {
  const { calls, fetchFn } = recordingFetch([{ id: 2, name: "Lukupulpetti" }, { id: 5, name: "Alttari lähikuva" }]);
  const resolver = new CameraPresetResolver({ picamUrl: "http://cam.test", fetchFn });

  assert.deepEqual(await resolver.resolve(1, { number: 9, name: "lukupulpetti" }), { ok: true, presetId: 2, via: "name" });
  assert.deepEqual(await resolver.resolve(2, { number: 5, name: "Alttari lähikuva" }), { ok: true, presetId: 5, via: "name" });
  assert.deepEqual(await resolver.resolve(1, { number: 4, name: "Saarnatuoli" }), { ok: true, presetId: 4, via: "number" });
  assert.deepEqual(await resolver.resolve(1, { number: 3 }), { ok: true, presetId: 3, via: "number" });
  // Picam is read once per camera within the cache window
  assert.equal(calls.filter((c) => c.url.endsWith("/api/v1/cameras/cam1")).length, 1);
  assert.deepEqual(calls.map((c) => c.url).filter((u) => u.endsWith("/cam2")), ["http://cam.test/api/v1/cameras/cam2"]);
});

test("preset refs - unreachable picam falls back to the number", async () => {
  const { fetchFn } = recordingFetch("down");
  const resolver = new CameraPresetResolver({ picamUrl: "http://cam.test", fetchFn });
  assert.deepEqual(await resolver.resolve(1, { number: 2, name: "Lukupulpetti" }), { ok: true, presetId: 2, via: "number" });
});

test("preset refs - legacy forms map cleanly", () => {
  assert.deepEqual(toPresetRef(3), { number: 3 });
  assert.deepEqual(toPresetRef("3"), { number: 3 });
  assert.deepEqual(toPresetRef("altar"), { name: "altar" });
  assert.deepEqual(toPresetRef({ number: 2, name: "Lukupulpetti" }), { number: 2, name: "Lukupulpetti" });
  assert.equal(CameraPresetResolver.picamCameraId(1), "cam1");
  assert.equal(CameraPresetResolver.picamCameraId("cam2"), "cam2");
});

test("dispatcher - hymn to piprogram goes to pipgm:hymn with its feed", async () => {
  const { calls, fetchFn } = recordingFetch();
  const dispatcher = new ActionDispatcher(config, new VariableStore(), new VarfetchEngine(new VariableStore()), fetchFn);
  const res = await dispatcher.dispatch({ pipgm: { hymn: 450, target: "piprogram", feed: "PiPGM1" } } as any);
  assert.equal(res.ok, true);
  assert.deepEqual(calls[0]?.body, { actor: "rundown", action: "pipgm:hymn", params: { hymn: "450", feed: "PiPGM1" } });
});

test("dispatcher - hymn to pigraphics goes to graphics:show with the configured template", async () => {
  const { calls, fetchFn } = recordingFetch();
  const dispatcher = new ActionDispatcher(config, new VariableStore(), new VarfetchEngine(new VariableStore()), fetchFn);
  await dispatcher.dispatch({ pipgm: { hymn: 332, target: "pigraphics" } } as any);
  assert.deepEqual(calls[0]?.body, {
    actor: "rundown",
    action: "graphics:show",
    params: { templateId: "music", data: { name: "Virsi 332" } },
  });
});

test("dispatcher - object camera preset is resolved by name before going to the gateway", async () => {
  const { calls, fetchFn } = recordingFetch([{ id: 2, name: "Lukupulpetti" }]);
  const dispatcher = new ActionDispatcher(config, new VariableStore(), new VarfetchEngine(new VariableStore()), fetchFn);
  await dispatcher.dispatch({ cam: { id: 1, preset: { number: 7, name: "Lukupulpetti" } } } as any);
  const exec = calls.find((c) => c.body?.action === "cam:preset");
  assert.deepEqual(exec?.body, { actor: "rundown", action: "cam:preset", params: { id: 1, preset: 2 } });
});

test("latestStateActions keeps only the last state per camera, ATEM program and variable", () => {
  const out = latestStateActions([
    { cam: { id: 1, preset: { number: 1, name: "Urkuparvi" } } },
    { cam: { id: 1, preset: { number: 2, name: "Lukupulpetti" } } },
    { cam: { id: 2, preset: 5 } },
    { cam: { id: 1, privacyBlur: true } },
    { switch: { cut: 1 } },
    { switch: { cut: 2 } },
    { switch: { preview: 3 } },
    { var: { section: "Saarna" } },
    { var: { section: "Siunaus", preacher: "X" } },
    { pipgm: { hymn: 332, target: "pigraphics" } },
    { switch: { auto: true } },
  ] as any);
  assert.deepEqual(out, [
    { cam: { id: 1, preset: { number: 2, name: "Lukupulpetti" } } },
    { cam: { id: 2, preset: 5 } },
    { cam: { id: 1, privacyBlur: true } },
    { switch: { cut: 2 } },
    { switch: { preview: 3 } },
    { var: { section: "Siunaus" } },
    { var: { preacher: "X" } },
  ]);
});

test("RundownEngine.catchUp - moves to the item and applies earlier state without replaying cues or hymns", async () => {
  const { calls, fetchFn } = recordingFetch();
  const variableStore = new VariableStore();
  const varfetchEngine = new VarfetchEngine(variableStore);
  const dispatcher = new ActionDispatcher(config, variableStore, varfetchEngine, fetchFn);
  const engine = new RundownEngine(variableStore, varfetchEngine, new CueMatcher(), dispatcher, new RundownEventBroker());

  const parsed = parseRundownYaml(`
version: 2
title: Messu
rundown:
  - id: alkusoitto
    title: Alkusoitto
    cue: { type: manual }
    actions:
      - cam: { id: 1, preset: { number: 1, name: Urkuparvi } }
      - var: { section: Alkusoitto }
  - id: alkuvirsi
    title: Alkuvirsi
    cue: { type: manual }
    actions:
      - pipgm: { hymn: 332 }
      - cam: { id: 1, preset: { number: 2, name: Lukupulpetti } }
      - var: { section: Ylistys }
  - id: saarna
    title: Saarna
    cue: { type: manual }
    actions:
      - cam: { id: 2, preset: 3 }
`);
  assert.equal(parsed.ok, true, parsed.errors?.join("; "));
  await engine.load(parsed.data!);
  calls.length = 0;

  const result = await engine.catchUp("saarna");
  assert.equal(result.ok, true);
  assert.equal(engine.getStatus().currentItem?.id, "saarna");
  // Last camera 1 preset (Lukupulpetti = 2) and last section var; no hymn display; the target's own cam 2 is not run
  const kinds = result.applied.map((r) => (r.target === "var" ? "var" : "gateway"));
  assert.deepEqual(kinds, ["gateway", "var"]);
  assert.ok(!calls.some((c) => c.body?.action === "graphics:show"));
  assert.equal(calls.find((c) => c.body?.action === "cam:preset")?.body?.params?.id, 1);
  assert.equal(calls.find((c) => c.body?.action === "cam:preset")?.body?.params?.preset, 2);
  assert.equal(variableStore.get("section"), "Ylistys");
});

test("dispatcher - a song caption sends name and description to the music template", async () => {
  const { calls, fetchFn } = recordingFetch();
  const dispatcher = new ActionDispatcher(config, new VariableStore(), new VarfetchEngine(new VariableStore()), fetchFn);
  await dispatcher.dispatch({
    pipgm: { hymn: "Kiitos Herra", name: "Kiitos Herra", description: "Säv. X, sanoit. Y", target: "pigraphics" },
  } as any);
  assert.deepEqual(calls[0]?.body?.params, {
    templateId: "music",
    data: { name: "Kiitos Herra", description: "Säv. X, sanoit. Y" },
  });
});
