import assert from "node:assert/strict";
import { test } from "node:test";
import { createProjectFiles } from "../src/export.ts";
import { formatBytes, makeRequirements } from "../src/model.ts";
import { createZip } from "../src/zip.ts";

test("makeRequirements trims list markers, skips blank lines, and caps the plan", () => {
  const items = makeRequirements("  - First screen\n\n2) Save changes\n  • Show status  ");
  assert.deepEqual(items.map((item) => item.text), ["First screen", "Save changes", "Show status"]);
  assert.ok(items.every((item) => !item.approved && item.id.length > 0));
  assert.equal(makeRequirements(Array.from({ length: 22 }, (_, index) => `Item ${index}`).join("\n")).length, 20);
});

test("formatBytes displays bounded local file sizes", () => {
  assert.equal(formatBytes(100), "100 B");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(1_572_864), "1.5 MB");
});

test("createZip returns a readable uncompressed archive with named files", async () => {
  const bytes = new Uint8Array(await createZip({ "README.md": "# Local", "src/main.jsx": "export {};" }).arrayBuffer());
  const archive = new TextDecoder().decode(bytes);
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  assert.ok(archive.includes("README.md"));
  assert.ok(archive.includes("src/main.jsx"));
  assert.ok(archive.includes("# Local"));
  assert.equal(new DataView(bytes.buffer).getUint32(bytes.length - 22, true), 0x06054b50);
});

test("export contains a locked, runnable React starter and honest validation statuses", () => {
  const files = createProjectFiles({
    id: "project",
    name: "Ritual App",
    brief: "A private habit tracker",
    requirements: [{ id: "r1", text: "Keep progress on device", approved: true }],
    createdAt: 1,
    updatedAt: 1,
  });
  const manifest = JSON.parse(files["package.json"]!) as { name: string };
  const lock = JSON.parse(files["package-lock.json"]!) as { name: string; packages: Record<string, { name?: string }> };
  assert.equal(manifest.name, "ritual-app");
  assert.equal(lock.name, manifest.name);
  assert.equal(lock.packages[""]?.name, manifest.name);
  assert.ok(files["src/main.tsx"]?.includes("Keep progress on device"));
  assert.ok(files["validation-report.md"]?.includes("Production build: Not run"));
});
