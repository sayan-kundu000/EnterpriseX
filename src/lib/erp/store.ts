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
let blobDiag: { ok: boolean; consistency: string; detail: string } = {
  ok: false,
  consistency: "untested",
  detail: "not initialized",
};

export function getBlobDiag() {
  return { ...blobDiag };
}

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

function timedBlobFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const signal = AbortSignal.timeout(2500);
  return globalThis.fetch(input, { ...init, signal });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function readFromNetlifyBlobs(): Promise<ErpDatabaseState | null> {
  if (!isNetlifyRuntime()) return null;
  const { getStore } = await import("@netlify/blobs");
  for (const consistency of ["strong", "eventual"] as const) {
    try {
      const store = getStore({
        name: BLOB_STORE_NAME,
        consistency,
        fetch: timedBlobFetch as typeof fetch,
      });
      const data = await withTimeout(
        store.get(BLOB_KEY, { type: "json" }),
        3500,
        `blobs.get(${consistency})`
      );
      blobDiag = {
        ok: true,
        consistency,
        detail: data ? "loaded" : "empty",
      };
      if (data && typeof data === "object") {
        return data as ErpDatabaseState;
      }
      return null;
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      blobDiag = { ok: false, consistency, detail: msg };
      logStructured("warn", "blobs.read_fallback", { consistency, error: msg });
    }
  }
  return null;
}

async function writeToNetlifyBlobs(state: ErpDatabaseState): Promise<boolean> {
  if (!isNetlifyRuntime()) return false;
  const { getStore } = await import("@netlify/blobs");
  for (const consistency of ["strong", "eventual"] as const) {
    try {
      const store = getStore({
        name: BLOB_STORE_NAME,
        consistency,
        fetch: timedBlobFetch as typeof fetch,
      });
      await withTimeout(store.setJSON(BLOB_KEY, state), 3500, `blobs.set(${consistency})`);
      blobDiag = { ok: true, consistency, detail: "saved" };
      return true;
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      blobDiag = { ok: false, consistency, detail: msg };
      logStructured("warn", "blobs.write_fallback", { consistency, error: msg });
    }
  }
  return false;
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
