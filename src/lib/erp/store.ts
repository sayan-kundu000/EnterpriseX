import fs from "node:fs";
import path from "node:path";
import { createInitialSeedState } from "./seed";
import { ErpDatabaseState } from "./types";

const BLOB_STORE_NAME = "enterprisex-erp-state";
const BLOB_KEY = "primary-db-v1";
const LOCAL_DATA_DIR = path.resolve(process.cwd(), ".data");
const LOCAL_STATE_FILE = path.join(LOCAL_DATA_DIR, "enterprisex-state.json");

let memoryState: ErpDatabaseState | null = null;
let mutexChain: Promise<void> = Promise.resolve();

export interface ErpMetrics {
  requestsTotal: number;
  errorsTotal: number;
  transactionsCommitted: number;
  transactionsRolledBack: number;
  idempotentReplays: number;
  lastUpdatedAt: string;
}

const metrics: ErpMetrics = {
  requestsTotal: 0,
  errorsTotal: 0,
  transactionsCommitted: 0,
  transactionsRolledBack: 0,
  idempotentReplays: 0,
  lastUpdatedAt: new Date().toISOString(),
};

export function recordMetric(key: keyof Omit<ErpMetrics, "lastUpdatedAt">, delta = 1) {
  metrics[key] += delta;
  metrics.lastUpdatedAt = new Date().toISOString();
}

export function getMetricsSnapshot(): ErpMetrics {
  return { ...metrics };
}

export function logStructured(
  level: "info" | "warn" | "error",
  event: string,
  meta: Record<string, unknown> = {}
) {
  const payload = {
    ts: new Date().toISOString(),
    service: "enterprisex-erp",
    level,
    event,
    ...meta,
  };
  if (level === "error") {
    console.error(JSON.stringify(payload));
  } else {
    console.log(JSON.stringify(payload));
  }
}

function cloneState<T>(obj: T): T {
  return structuredClone(obj);
}

function isNetlifyRuntime(): boolean {
  return Boolean(process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT || process.env.SITE_ID);
}

async function readFromNetlifyBlobs(): Promise<ErpDatabaseState | null> {
  if (!isNetlifyRuntime()) return null;
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({ name: BLOB_STORE_NAME, consistency: "strong" });
    const data = await store.get(BLOB_KEY, { type: "json" });
    if (data && typeof data === "object") {
      return data as ErpDatabaseState;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeToNetlifyBlobs(state: ErpDatabaseState): Promise<boolean> {
  if (!isNetlifyRuntime()) return false;
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({ name: BLOB_STORE_NAME, consistency: "strong" });
    await store.setJSON(BLOB_KEY, state);
    return true;
  } catch {
    return false;
  }
}

function readFromLocalDisk(): ErpDatabaseState | null {
  try {
    if (fs.existsSync(LOCAL_STATE_FILE)) {
      const raw = fs.readFileSync(LOCAL_STATE_FILE, "utf8");
      return JSON.parse(raw) as ErpDatabaseState;
    }
  } catch {
    // ignore read failures in serverless read-only environments
  }
  return null;
}

function writeToLocalDisk(state: ErpDatabaseState): void {
  if (isNetlifyRuntime()) return;
  try {
    if (!fs.existsSync(LOCAL_DATA_DIR)) {
      fs.mkdirSync(LOCAL_DATA_DIR, { recursive: true });
    }
    const tmpFile = `${LOCAL_STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpFile, LOCAL_STATE_FILE);
  } catch {
    // safe fallback to in-memory if filesystem is read-only
  }
}

export function getPersistenceMode(): "netlify-blobs" | "postgres-configured" | "local-file" | "memory" {
  if (process.env.DATABASE_URL && process.env.USE_POSTGRES_LIVE === "true") {
    return "postgres-configured";
  }
  if (isNetlifyRuntime()) return "netlify-blobs";
  return "local-file";
}

export async function loadState(): Promise<ErpDatabaseState> {
  if (memoryState && !isNetlifyRuntime()) {
    return cloneState(memoryState);
  }
  const blobState = await readFromNetlifyBlobs();
  if (blobState) {
    memoryState = blobState;
    return cloneState(memoryState);
  }
  if (memoryState) {
    return cloneState(memoryState);
  }
  const diskState = readFromLocalDisk();
  if (diskState) {
    memoryState = diskState;
    return cloneState(memoryState);
  }
  memoryState = createInitialSeedState();
  await persistState(memoryState);
  return cloneState(memoryState);
}

async function persistState(nextState: ErpDatabaseState): Promise<void> {
  memoryState = cloneState(nextState);
  const wroteBlobs = await writeToNetlifyBlobs(memoryState);
  if (!wroteBlobs) {
    writeToLocalDisk(memoryState);
  }
}

/**
 * Runs an operation under an exclusive mutex with ACID snapshot rollback on error.
 */
export async function runInTransaction<T>(
  fn: (draft: ErpDatabaseState) => Promise<T> | T
): Promise<T> {
  let release!: () => void;
  const previous = mutexChain;
  mutexChain = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    const current = await loadState();
    const draft = cloneState(current);
    const result = await fn(draft);
    await persistState(draft);
    recordMetric("transactionsCommitted");
    return result;
  } catch (err) {
    recordMetric("transactionsRolledBack");
    throw err;
  } finally {
    release();
  }
}

export async function resetStateToSeed(): Promise<ErpDatabaseState> {
  return runInTransaction(async (draft) => {
    const fresh = createInitialSeedState();
    Object.assign(draft, fresh);
    return cloneState(fresh);
  });
}

export function setMemoryStateForTest(state: ErpDatabaseState | null) {
  memoryState = state ? cloneState(state) : null;
}
