const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const sourceDirectories = ["src", "frontend\\js", "scripts", "test"];
const entryFiles = [
  "server.js",
  "frontend\\js\\landing.js",
  "frontend\\index.html",
  "frontend\\css\\landing.css",
  "frontend\\pages\\dashboard.html",
  "frontend\\css\\dashboard.css"
];

function collectJavaScriptFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectJavaScriptFiles(entryPath);
    return entry.isFile() && entry.name.endsWith(".js") ? [entryPath] : [];
  });
}

for (const file of entryFiles) {
  if (!fs.existsSync(path.join(root, file))) {
    throw new Error(`Required application file is missing: ${file}`);
  }
}

const sourceFiles = sourceDirectories.flatMap(directory =>
  collectJavaScriptFiles(path.join(root, directory))
);

for (const file of [path.join(root, "server.js"), ...sourceFiles]) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
}

console.log("Static application checks passed (no compilation step is required).");
