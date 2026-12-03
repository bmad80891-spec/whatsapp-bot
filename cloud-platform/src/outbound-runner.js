require("dotenv").config();

const { createClient } = require("@supabase/supabase-js");
const { runOutboundBatch } = require("./outbound-worker");
const { createKmsClient, createKmsTokenAdapter } = require("./kms-token-resolver");

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const region = process.env.AWS_REGION;
const keyId = process.env.META_TOKEN_KMS_KEY_ID;
const keyVersion = process.env.META_TOKEN_KMS_KEY_VERSION;
const graphApiVersion = process.env.META_GRAPH_API_VERSION;
const pollMs = Math.max(1000, Number(process.env.OUTBOUND_POLL_MS || 3000));
const batchSize = Math.min(100, Math.max(1, Number(process.env.OUTBOUND_BATCH_SIZE || 20)));

if (!supabaseUrl || !serviceRoleKey || !region || !keyId || !keyVersion || !graphApiVersion) {
  console.error("Database, AWS KMS, key version, and Meta Graph API configuration are required.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const kms = createKmsTokenAdapter({ client: createKmsClient(region), keyId, keyVersion });
let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  console.log("Outbound worker started", { pollMs, batchSize, graphApiVersion });
  while (!stopping) {
    try {
      const result = await runOutboundBatch(supabase, {
        batchSize,
        graphApiVersion,
        tokenResolver: kms.resolveAccessToken,
      });
      if (result.claimed > 0) {
        console.log("Outbound batch processed", {
          claimed: result.claimed,
          sent: result.results.filter((item) => item.status === "sent").length,
          cancelled: result.results.filter((item) => item.status === "cancelled").length,
          failed: result.results.filter((item) => item.status === "failed").length,
          retryScheduled: result.results.filter((item) => item.status === "retry_scheduled").length,
          unknown: result.results.filter((item) => item.status === "unknown").length,
        });
      }
    } catch (error) {
      console.error("Outbound worker cycle failed", { code: error.message || "OUTBOUND_WORKER_FAILED" });
    }
    if (!stopping) await sleep(pollMs);
  }
  console.log("Outbound worker stopped");
}

main().catch(() => process.exit(1));
