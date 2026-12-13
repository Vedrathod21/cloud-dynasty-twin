import crypto from "node:crypto";
import { AppConfig } from "../config.js";
import { Logger } from "../logger.js";
import { NotFoundError } from "../middleware/errorHandler.js";
import { TwinDatabase } from "../twin/db.js";
import { assertSafeOutboundUrl } from "./urlGuard.js";

export type WebhookEventType =
  | "run.completed"
  | "job.completed"
  | "scenario.created"
  | "model.imported"
  | "webhook.test";

export class WebhookService {
  constructor(
    private readonly db: TwinDatabase,
    private readonly logger: Logger,
    private readonly config: AppConfig,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async register(input: {
    name: string;
    url: string;
    events: WebhookEventType[];
    secret?: string;
    createdBy: string;
  }) {
    const validatedUrl = await assertSafeOutboundUrl(input.url, {
      allowedHostsCsv: this.config.ALLOWED_INTEGRATION_HOSTS,
    });
    const id = `wh_${crypto.randomBytes(6).toString("hex")}`;
    this.db.createWebhook({
      id,
      name: input.name,
      url: validatedUrl.toString(),
      events: input.events,
      secret_hmac: input.secret ?? null,
      created_by: input.createdBy,
    });
    return {
      id,
      name: input.name,
      url: validatedUrl.toString(),
      events: input.events,
      has_secret: Boolean(input.secret),
      active: true,
    };
  }

  async dispatchEvent(
    event: WebhookEventType,
    payload: Record<string, unknown>
  ): Promise<void> {
    const hooks = this.db
      .listActiveWebhooksWithSecret()
      .filter((h) => h.events.includes(event));
    if (hooks.length === 0) return;

    await Promise.allSettled(
      hooks.map((h) => this.deliverOne(h, event, payload))
    );
  }

  async sendTest(webhookId: string): Promise<{
    webhook_id: string;
    ok: boolean;
    status_code: number | null;
    error: string | null;
  }> {
    const hook = this.db
      .listActiveWebhooksWithSecret()
      .find((h) => h.id === webhookId);
    if (!hook) throw new NotFoundError("Webhook subscription not found");
    return this.deliverOne(hook, "webhook.test", {
      message: "Cloud Dynasty Digital Twin webhook connectivity verification",
      ts: new Date().toISOString(),
    });
  }

  private async deliverOne(
    hook: {
      id: string;
      url: string;
      secret_hmac: string | null;
    },
    event: WebhookEventType,
    payload: Record<string, unknown>
  ): Promise<{
    webhook_id: string;
    ok: boolean;
    status_code: number | null;
    error: string | null;
  }> {
    const deliveryId = crypto.randomUUID();
    const body = JSON.stringify({
      id: deliveryId,
      event,
      timestamp: new Date().toISOString(),
      data: payload,
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Twin-Event": event,
      "X-Twin-Delivery": deliveryId,
    };
    if (hook.secret_hmac) {
      const sig = crypto
        .createHmac("sha256", hook.secret_hmac)
        .update(body)
        .digest("hex");
      headers["X-Twin-Signature"] = `sha256=${sig}`;
    }

    try {
      const safeUrl = await assertSafeOutboundUrl(hook.url, {
        allowedHostsCsv: this.config.ALLOWED_INTEGRATION_HOSTS,
      });
      const res = await this.fetchImpl(safeUrl.toString(), {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      this.db.recordWebhookDelivery(hook.id, event, res.status, res.ok);
      return {
        webhook_id: hook.id,
        ok: res.ok,
        status_code: res.status,
        error: res.ok ? null : `HTTP ${res.status}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.db.recordWebhookDelivery(hook.id, event, null, false, msg);
      this.logger.warn("webhook_delivery_failed", {
        webhookId: hook.id,
        event,
        error: msg,
      });
      return {
        webhook_id: hook.id,
        ok: false,
        status_code: null,
        error: msg,
      };
    }
  }
}
