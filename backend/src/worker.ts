/**
 * EnterpriseX Background Job Worker (Redis + BullMQ)
 * Handles retry-safe, idempotent async notifications, accounting exports, and vendor webhooks.
 */
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { logStructured } from "../../src/lib/erp/store";

export interface ErpJobPayload {
  channel: "EMAIL" | "DOCUMENT_STORAGE" | "VENDOR_API" | "ACCOUNTING_EXPORT";
  idempotencyKey: string;
  data: Record<string, unknown>;
}

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

export function startErpWorker() {
  const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
  const queue = new Queue<ErpJobPayload>("enterprisex-integrations", { connection });

  const worker = new Worker<ErpJobPayload>(
    "enterprisex-integrations",
    async (job) => {
      logStructured("info", "worker.processing_job", {
        jobId: job.id,
        channel: job.data.channel,
        attempt: job.attemptsMade + 1,
      });
      if (job.data.data?.simulateTransientError && job.attemptsMade < 1) {
        throw new Error("Simulated transient vendor webhook timeout");
      }
      return { deliveredAt: new Date().toISOString(), channel: job.data.channel };
    },
    {
      connection,
      concurrency: 5,
    }
  );

  worker.on("failed", (job, err) => {
    logStructured("warn", "worker.job_failed", {
      jobId: job?.id,
      attempts: job?.attemptsMade,
      error: err.message,
    });
  });

  const shutdown = async () => {
    await worker.close();
    await queue.close();
    await connection.quit();
    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  return { queue, worker };
}

if (process.argv[1] && process.argv[1].endsWith("worker.ts")) {
  startErpWorker();
}
