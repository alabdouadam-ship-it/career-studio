import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const files = readdirSync("tests")
  .filter((name) => name.endsWith(".test.ts") || name.endsWith(".test.mjs"))
  .sort()
  .map((name) => join("tests", name));

const result = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", ...files],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
