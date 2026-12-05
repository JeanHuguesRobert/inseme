import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { runCorpusSleepHarness } from "../../../scripts/run-corpus-sleep-cycle-harness.js";

describe("Corpus Sleep Cycle CI Harness (Issue #116)", { timeout: 30000 }, () => {
  let tmpDir;
  let signalPath;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-harness-test-"));
    signalPath = path.join(tmpDir, ".preempt");
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it("rejects execution if concurrency group violates background tier rules", async () => {
    const res = await runCorpusSleepHarness({
      concurrencyGroup: "foreground-job-99",
      dryRun: true,
      writeBack: false,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toBe("concurrency_validation_failed");
  });

  it("executes a dry-run sleep cycle and generates structured preemption evidence", async () => {
    const scripts = path.join(tmpDir, "scripts");
    fs.mkdirSync(scripts);
    fs.writeFileSync(
      path.join(scripts, "run-corpus-sleep-cycle.js"),
      'if (!process.argv.includes("--skip-consolidation") || !process.argv.includes("--skip-repo-sync")) process.exit(1); console.log(JSON.stringify({status:"completed",candidate_signals:7,metrics:{coverage:{unique_pairs_sampled:2}}}));'
    );
    const res = await runCorpusSleepHarness({
      root: tmpDir,
      budgetMs: 3000,
      maxPairs: 2,
      dryRun: true,
      writeBack: false,
    });

    expect(res.ok).toBe(true);
    expect(["completed", "preempted", "completed_partial"]).toContain(res.status);
    expect(res.evidence).toBeDefined();
    expect(res.evidence.schema).toBe("cop.preemption-receipt/v1");
    expect(res.evidence.tier).toBe("background_preemptible");
    expect(res.evidence.details.pairs_evaluated).toBe(2);
    expect(res.evidence.details.candidate_signals).toBe(7);
  });
  it("uses public cache mode without attempting canonical write-back", async () => {
    const scripts = path.join(tmpDir, "scripts");
    fs.mkdirSync(scripts);
    fs.writeFileSync(
      path.join(scripts, "run-corpus-sleep-cycle.js"),
      `
      const args = process.argv.slice(2);
      for (const flag of ["--skip-consolidation", "--registry", "--published-cache-root", "--published-cache-only", "--repo-sync-force", "--no-cop-evidence"]) {
        if (!args.includes(flag)) process.exit(1);
      }
      if (args.includes("--skip-repo-sync")) process.exit(2);
      console.log(JSON.stringify({status:"completed"}));
    `
    );
    const res = await runCorpusSleepHarness({
      root: tmpDir,
      budgetMs: 3000,
      registryPath: path.join(tmpDir, "registry.json"),
      cacheRoot: path.join(tmpDir, "cache"),
      writeBack: true,
    });
    expect(res.ok).toBe(true);
    expect(res.writeBack).toBeNull();
  });
  it("never attempts write-back after a crashed engine", async () => {
    const scripts = path.join(tmpDir, "scripts");
    fs.mkdirSync(scripts);
    fs.writeFileSync(path.join(scripts, "run-corpus-sleep-cycle.js"), "process.exit(1);");
    const res = await runCorpusSleepHarness({ root: tmpDir, budgetMs: 3000 });
    expect(res.ok).toBe(false);
    expect(res.writeBack).toBeNull();
    expect(res.evidence.outcome).toBe("failed");
  });
});
