import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A unique database per run keeps browser tests away from local interview data.
const database = join(tmpdir(), `vouch-e2e-${randomUUID()}.db`);
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command:
        "../../.venv/bin/uvicorn vouch.main:app --app-dir ../../services/api --host 127.0.0.1 --port 8100",
      url: "http://127.0.0.1:8100/health",
      env: {
        DATABASE_URL: `sqlite:///${database}`,
        VOUCH_MODE: "development",
        STT_BASE_URL: "",
      },
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
      url: "http://127.0.0.1:3100",
      env: {
        API_INTERNAL_URL: "http://127.0.0.1:8100",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      reuseExistingServer: false,
      timeout: 120000,
    },
  ],
});
