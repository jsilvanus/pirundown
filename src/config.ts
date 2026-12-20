import { join } from "node:path";

export interface AppConfig {
  port: number;
  host: string;
  apiKey?: string | undefined;
  pigatewayUrl: string;
  picamUrl: string;
  /** PiGraphics template used for hymn numbers with target pigraphics (PIRUNDOWN_HYMN_GRAPHIC_TEMPLATE, default "hymn"). */
  hymnGraphicTemplateId: string;
  pitallyUrl: string;
  piprogramUrl: string;
  piembedUrl: string;
  autoConnectGateway: boolean;
  defaultRundownPath?: string | undefined;
  storageDir: string;
}

export function loadConfig(env = process.env): AppConfig {
  return {
    port: parseInt(env.PIRUNDOWN_PORT ?? "3400", 10),
    host: env.PIRUNDOWN_HOST ?? "0.0.0.0",
    apiKey: env.PIRUNDOWN_API_KEY,
    pigatewayUrl: (env.PIRUNDOWN_PIGATEWAY_URL ?? env.PIGATEWAY_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, ""),
    picamUrl: (env.PIRUNDOWN_PICAM_URL ?? env.PICAM_URL ?? "http://127.0.0.1:3102").replace(/\/+$/, ""),
    hymnGraphicTemplateId: env.PIRUNDOWN_HYMN_GRAPHIC_TEMPLATE ?? "hymn",
    pitallyUrl: (env.PIRUNDOWN_PITALLY_URL ?? env.PITALLY_URL ?? "http://127.0.0.1:3107").replace(/\/+$/, ""),
    piprogramUrl: (env.PIRUNDOWN_PIPROGRAM_URL ?? env.PIPROGRAM_URL ?? "http://127.0.0.1:3200").replace(/\/+$/, ""),
    piembedUrl: (env.PIRUNDOWN_PIEMBED_URL ?? env.PIEMBED_URL ?? "http://127.0.0.1:3300").replace(/\/+$/, ""),
    autoConnectGateway: env.PIRUNDOWN_AUTO_CONNECT_GATEWAY !== "false",
    defaultRundownPath: env.PIRUNDOWN_DEFAULT_RUNDOWN_PATH,
    storageDir: env.PIRUNDOWN_STORAGE_DIR ?? join(process.cwd(), "storage"),
  };
}
