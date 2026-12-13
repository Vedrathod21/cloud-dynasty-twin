export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SENSITIVE_KEYS = new Set([
  "x-api-key",
  "authorization",
  "api_key",
  "apikey",
  "secret",
  "password",
  "token",
  "key",
]);

function sanitizeMeta(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeMeta(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export class Logger {
  constructor(private readonly level: LogLevel = "info") {}

  private write(lvl: Exclude<LogLevel, "silent">, msg: string, meta?: Record<string, unknown>) {
    if (LEVEL_RANK[lvl] < LEVEL_RANK[this.level]) return;
    const entry: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level: lvl,
      msg,
    };
    if (meta && Object.keys(meta).length > 0) {
      entry.meta = sanitizeMeta(meta);
    }
    const line = JSON.stringify(entry);
    if (lvl === "error") {
      console.error(line);
    } else if (lvl === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  debug(msg: string, meta?: Record<string, unknown>) {
    this.write("debug", msg, meta);
  }
  info(msg: string, meta?: Record<string, unknown>) {
    this.write("info", msg, meta);
  }
  warn(msg: string, meta?: Record<string, unknown>) {
    this.write("warn", msg, meta);
  }
  error(msg: string, meta?: Record<string, unknown>) {
    this.write("error", msg, meta);
  }
}
