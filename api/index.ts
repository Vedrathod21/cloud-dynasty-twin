import type { IncomingMessage, ServerResponse } from "node:http";
import { AppInstance, createApp } from "../server.js";

let cachedInstance: AppInstance | null = null;

function getInstance(): AppInstance {
  if (!cachedInstance) {
    cachedInstance = createApp({
      NODE_ENV: process.env.NODE_ENV === "test" ? "test" : "production",
    });
  }
  return cachedInstance;
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  const rawUrl = req.url ?? "/";
  const parsed = new URL(rawUrl, "http://localhost");
  const rewrittenPath = parsed.searchParams.get("__path");
  if (rewrittenPath && rewrittenPath.startsWith("/")) {
    parsed.searchParams.delete("__path");
    const qs = parsed.searchParams.toString();
    req.url = qs ? `${rewrittenPath}?${qs}` : rewrittenPath;
  }

  const instance = getInstance();
  instance.app(req as never, res as never);
}
