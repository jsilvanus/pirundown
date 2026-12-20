/**
 * Resolves a camera preset reference from a rundown to the preset number picam stores for the camera.
 *
 * Rules (Juha, 2026-12-20): a preset written as `{ number, name }` is looked up by name in picam's presets for the
 * camera. When no preset of that name exists, the number is used. A bare number is used as is. A bare name (the
 * older form, no number) is passed on unchanged, as before this resolver existed; migrate it to `{ number, name }`.
 */

export interface PresetRef {
  number?: number | undefined;
  name?: string | undefined;
}

export type PresetResolution =
  | { ok: true; presetId: number | string; via: "name" | "number" | "name-passthrough" };

export interface CameraPresetResolverOptions {
  /** picam base URL. When unset, names cannot be resolved and only numbers are used. */
  picamUrl?: string | undefined;
  fetchFn?: typeof fetch;
  /** How long a camera's preset list is reused. Default 30 s. */
  cacheTtlMs?: number;
  now?: () => number;
}

interface PicamPresetEntry {
  id: number;
  name?: string | undefined;
}

export class CameraPresetResolver {
  private readonly picamUrl: string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, { at: number; presets: PicamPresetEntry[] }>();

  constructor(options: CameraPresetResolverOptions = {}) {
    this.picamUrl = options.picamUrl?.replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? fetch;
    this.cacheTtlMs = options.cacheTtlMs ?? 30_000;
    this.now = options.now ?? Date.now;
  }

  /** The picam camera id for a rundown camera id: 1 becomes "cam1", "cam2" stays "cam2". */
  static picamCameraId(id: number | string): string {
    const text = String(id).trim();
    return /^cam/i.test(text) ? text : `cam${text}`;
  }

  async resolve(cameraId: number | string, ref: PresetRef): Promise<PresetResolution> {
    const name = ref.name?.trim();
    // A bare name (no number) keeps the old behaviour: it is passed on unchanged, without a picam lookup.
    if (name && ref.number === undefined) return { ok: true, presetId: name, via: "name-passthrough" };
    if (name) {
      const presets = await this.listPresets(cameraId);
      const wanted = name.toLocaleLowerCase("fi");
      const match = presets?.find((p) => p.name?.trim().toLocaleLowerCase("fi") === wanted);
      if (match) return { ok: true, presetId: match.id, via: "name" };
    }
    if (ref.number !== undefined && Number.isInteger(ref.number) && ref.number >= 0 && ref.number <= 254) {
      return { ok: true, presetId: ref.number, via: "number" };
    }
    throw new Error(`Camera ${cameraId}: preset reference has neither a name nor a number`);
  }

  /** Stored presets for a camera, or null when picam cannot be read (the caller then falls back to the number). */
  private async listPresets(cameraId: number | string): Promise<PicamPresetEntry[] | null> {
    if (!this.picamUrl) return null;
    const picamId = CameraPresetResolver.picamCameraId(cameraId);
    const cached = this.cache.get(picamId);
    if (cached && this.now() - cached.at < this.cacheTtlMs) return cached.presets;
    try {
      const res = await this.fetchFn(`${this.picamUrl}/api/v1/cameras/${encodeURIComponent(picamId)}`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { presets?: unknown };
      const presets = Array.isArray(body.presets)
        ? body.presets
            .filter((p): p is PicamPresetEntry => typeof p === "object" && p !== null && typeof (p as PicamPresetEntry).id === "number")
            .map((p) => ({ id: p.id, name: p.name }))
        : [];
      this.cache.set(picamId, { at: this.now(), presets });
      return presets;
    } catch {
      return null;
    }
  }
}

/** Turns a rundown preset value (string, number or `{ number, name }`) into a PresetRef. */
export function toPresetRef(preset: unknown): PresetRef {
  if (typeof preset === "number") return { number: preset };
  if (typeof preset === "string") {
    const trimmed = preset.trim();
    return /^\d+$/.test(trimmed) ? { number: Number(trimmed) } : { name: trimmed };
  }
  if (typeof preset === "object" && preset !== null) {
    const p = preset as { number?: unknown; name?: unknown };
    return {
      number: typeof p.number === "number" ? p.number : undefined,
      name: typeof p.name === "string" ? p.name : undefined,
    };
  }
  return {};
}
