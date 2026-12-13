import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default("0.0.0.0"),
  TWIN_DB: z.string().min(1).default("data/twin.db"),
  TWIN_API_KEYS: z.string().default(""),
  TWIN_MAX_RUNS: z.coerce.number().int().min(2).max(500).default(100),
  TWIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(60),
  TWIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
  CORS_ORIGINS: z.string().default(""),
  ERPNEXT_URL: z.string().default(""),
  ERPNEXT_KEY: z.string().default(""),
  ERPNEXT_SECRET: z.string().default(""),
  ALLOWED_INTEGRATION_HOSTS: z.string().default(""),
  GEMINI_API_KEY: z.string().default(""),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const effectiveEnv: NodeJS.ProcessEnv = { ...env };
  if (!effectiveEnv.TWIN_DB && (effectiveEnv.VERCEL === "1" || effectiveEnv.VERCEL === "true")) {
    effectiveEnv.TWIN_DB = "/tmp/cloud-dynasty-twin.db";
  }
  const parsed = EnvSchema.safeParse(effectiveEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
