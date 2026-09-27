import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const publicDirectory = new URL("../public/", import.meta.url);

// PDF.js requires the worker and browser library to have the same version.
// Refresh this asset after every dependency installation or upgrade.
await mkdir(publicDirectory, { recursive: true });
await copyFile(
  require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
  new URL("pdf.worker.min.mjs", publicDirectory),
);
console.log("Copied the matching PDF.js worker to public/pdf.worker.min.mjs");
