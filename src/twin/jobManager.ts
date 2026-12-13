import crypto from "node:crypto";
import { Worker } from "node:worker_threads";
import { Logger } from "../logger.js";
import { TwinDatabase } from "./db.js";
import { WorkerJobKind, WorkerTask, executeTwinJob } from "./simWorker.js";

interface QueuedItem {
  id: string;
  task: WorkerTask;
  onComplete?: (result: unknown) => void;
}

export class JobManager {
  private readonly queue: QueuedItem[] = [];
  private activeCount = 0;
  private readonly activeWorkers = new Set<Worker>();
  private closed = false;

  constructor(
    private readonly db: TwinDatabase,
    private readonly logger: Logger,
    private readonly maxConcurrent = 2
  ) {}

  enqueue(
    kind: WorkerJobKind,
    payload: Record<string, unknown>,
    createdBy: string,
    onComplete?: (result: unknown) => void
  ): string {
    const id = `job_${crypto.randomBytes(8).toString("hex")}`;
    this.db.createJob(id, kind, payload, createdBy);
    this.queue.push({ id, task: { kind, payload }, onComplete });
    this.pump();
    return id;
  }

  private pump(): void {
    if (this.closed) return;
    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.runOne(next);
    }
  }

  private runOne(item: QueuedItem): void {
    this.activeCount++;
    try {
      this.db.markJobRunning(item.id);
    } catch {
      this.activeCount--;
      return;
    }

    const isTs = import.meta.url.endsWith(".ts");
    const workerUrl = new URL(
      isTs ? "./simWorker.ts" : "./simWorker.js",
      import.meta.url
    );

    let settled = false;
    const finish = (ok: boolean, data: unknown) => {
      if (settled) return;
      settled = true;
      this.activeCount--;
      if (!this.closed) {
        try {
          if (ok) {
            this.db.completeJob(item.id, data);
            item.onComplete?.(data);
          } else {
            this.db.failJob(item.id, String(data));
          }
        } catch (err) {
          this.logger.error("job_persist_failed", {
            jobId: item.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      this.pump();
    };

    // Serverless environments (e.g. Vercel) freeze execution after HTTP response; complete inline.
    if (process.env.VERCEL === "1" || process.env.VERCEL === "true") {
      try {
        const res = executeTwinJob(item.task);
        finish(true, res);
      } catch (inlineErr) {
        finish(
          false,
          inlineErr instanceof Error ? inlineErr.message : String(inlineErr)
        );
      }
      return;
    }

    try {
      const worker = new Worker(workerUrl, {
        workerData: item.task,
        execArgv: isTs ? ["--import", "tsx"] : [],
      });
      this.activeWorkers.add(worker);

      worker.on("message", (msg: { ok: boolean; result?: unknown; error?: string }) => {
        this.activeWorkers.delete(worker);
        if (msg.ok) {
          finish(true, msg.result);
        } else {
          finish(false, msg.error ?? "Worker failed");
        }
      });

      worker.on("error", (err: unknown) => {
        this.activeWorkers.delete(worker);
        this.logger.warn("worker_error_fallback_inline", {
          jobId: item.id,
          error: err instanceof Error ? err.message : String(err),
        });
        // Safe fallback if worker runtime flags fail in restricted test runner
        try {
          const res = executeTwinJob(item.task);
          finish(true, res);
        } catch (inlineErr) {
          finish(
            false,
            inlineErr instanceof Error ? inlineErr.message : String(inlineErr)
          );
        }
      });

      worker.on("exit", (code) => {
        this.activeWorkers.delete(worker);
        if (!settled && code !== 0) {
          finish(false, `Worker exited with code ${code}`);
        }
      });
    } catch (err) {
      // Fallback inline execution if Worker spawning is unavailable
      this.logger.warn("worker_spawn_fallback", {
        jobId: item.id,
        error: err instanceof Error ? err.message : String(err),
      });
      setImmediate(() => {
        try {
          const res = executeTwinJob(item.task);
          finish(true, res);
        } catch (inlineErr) {
          finish(
            false,
            inlineErr instanceof Error ? inlineErr.message : String(inlineErr)
          );
        }
      });
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.queue.length = 0;
    const terminations = Array.from(this.activeWorkers).map((w) => w.terminate());
    await Promise.allSettled(terminations);
    this.activeWorkers.clear();
  }
}
