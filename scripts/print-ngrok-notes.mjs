import fs from "node:fs";
import path from "node:path";

const notesPath = path.join(process.cwd(), "docs", "ngrok-local-dev.md");

console.log(fs.readFileSync(notesPath, "utf8"));
