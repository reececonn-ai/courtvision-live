// Run before a release: npm run stamp
// version.txt is a fingerprint of index.html, which names every other file's version.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = path => fileURLToPath(new URL("../public/" + path, import.meta.url));
export const fingerprint = () => createHash("sha256").update(readFileSync(at("index.html"), "utf8").replace(/\r\n/g, "\n")).digest("hex").slice(0, 12);
export const stamped = () => readFileSync(at("version.txt"), "utf8").trim();
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(at("version.txt"), fingerprint() + "\n");
  console.log("version", fingerprint());
}
