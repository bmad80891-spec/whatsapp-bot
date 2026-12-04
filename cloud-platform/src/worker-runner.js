require("dotenv").config();

const { createClient } = require("@supabase/supabase-js");
const { runInboxBatch } = require("./inbox-worker");

const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const pollMs = Math.max(1000, Number(process.env.WORKER_POLL_MS || 3000));
const batchSize = Math.min(100, Math.max(1, Number(process.env.WORKER_BATCH_SIZE || 20)));

if (!url || !serviceRoleKey) {
  console.error("SUPABASE_URL and server-only SUPABASE_SERVICE_ROLE_KEY are required.");
  process.exit(1);
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
let stopping = false;

process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  console.log("Inbox worker started", { pollMs, batchSize });
  while (!stopping) {
    try {
      const result = await runInboxBatch(supabase, batchSize);
      if (result.claimed > 0) {
        console.log("Inbox batch processed", {
          claimed: result.claimed,
          processed: result.results.filter((item) => item.status === "processed").length,
          ignored: result.results.filter((item) => item.status === "ignored").length,
          retryScheduled: result.results.filter((item) => item.status === "retry_scheduled").length,
          exhausted: result.results.filter((item) => item.status === "exhausted").length,
        });
      }
    } catch (error) {
      console.error("Inbox worker cycle failed", { code: error.message || "WORKER_FAILED" });
    }
    if (!stopping) await sleep(pollMs);
  }
  console.log("Inbox worker stopped");
}

main().catch(() => process.exit(1));
