import packageLock from "../package-lock.json" with { type: "json" };
import type { Project } from "./model";

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character]!;
  });
}

function projectName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "studio-project";
}

export function createProjectFiles(project: Project): Record<string, string> {
  const requirements = project.requirements
    .map((requirement) => `- [${requirement.approved ? "x" : " "}] ${requirement.text}`)
    .join("\n");
  const name = projectName(project.name);
  const lock = structuredClone(packageLock);
  lock.name = name;
  lock.packages[""].name = name;

  const manifest = {
    name,
    private: true,
    version: "0.1.0",
    type: "module",
    scripts: { dev: "vite", build: "tsc -b && vite build", lint: "oxlint", preview: "vite preview" },
    dependencies: packageLock.packages[""].dependencies,
    devDependencies: packageLock.packages[""].devDependencies,
  };

  const approvedRequirements = project.requirements.filter((item) => item.approved).map((item) => item.text);
  const firstBriefLine = project.brief.split(/\r?\n/).find((line) => line.trim()) || "Your project starts here.";
  const appSource = `import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const approvedScope: string[] = ${JSON.stringify(approvedRequirements, null, 2)};

function App() {
  return (
    <main className="page">
      <span className="badge">Approved project starter</span>
      <h1>{${JSON.stringify(project.name)}}</h1>
      <p className="description">{${JSON.stringify(firstBriefLine)}}</p>
      <section className="requirements">
        <h2>Approved scope</h2>
        {approvedScope.length > 0
          ? <ul>{approvedScope.map((item) => <li key={item}>{item}</li>)}</ul>
          : <p>Add and approve requirements in your Studio project.</p>}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
`;

  return {
    "README.md": `# ${project.name}

A React + Vite starter scaffold created with BYOK Studio.

## Run locally

\`\`\`sh
npm ci
npm run dev
\`\`\`

## Approved project scope

${requirements || "No requirements have been approved."}

## Validation status

This is a starter scaffold, not generated application behavior. BYOK Studio has not run the build or tests for this export. See \`validation-report.md\` before relying on it.
`,
    "package.json": JSON.stringify(manifest, null, 2),
    "package-lock.json": JSON.stringify(lock, null, 2),
    "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="An exportable React project starter." />
    <title>${escapeHtml(project.name)}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({ plugins: [react()] });
`,
    "tsconfig.json": JSON.stringify(
      { files: [], references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }] },
      null,
      2,
    ),
    "tsconfig.app.json": JSON.stringify({
      compilerOptions: {
        target: "ES2023",
        useDefineForClassFields: true,
        lib: ["ES2023", "DOM", "DOM.Iterable"],
        types: ["vite/client"],
        module: "ESNext",
        skipLibCheck: true,
        moduleResolution: "bundler",
        allowImportingTsExtensions: true,
        verbatimModuleSyntax: true,
        moduleDetection: "force",
        noEmit: true,
        jsx: "react-jsx",
        strict: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        noFallthroughCasesInSwitch: true,
      },
      include: ["src"],
    }, null, 2),
    "tsconfig.node.json": JSON.stringify({
      compilerOptions: {
        target: "ES2023",
        lib: ["ES2023"],
        module: "ESNext",
        skipLibCheck: true,
        moduleResolution: "bundler",
        verbatimModuleSyntax: true,
        moduleDetection: "force",
        noEmit: true,
        strict: true,
      },
      include: ["vite.config.ts"],
    }, null, 2),
    ".oxlintrc.json": JSON.stringify({ rules: { "no-unused-vars": "error" } }, null, 2),
    ".env.example": "# Do not put private credentials in client-exposed VITE_* values.\n",
    "src/main.tsx": appSource,
    "src/styles.css": `:root {
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #241837;
  background: #fffaf2;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
}
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; min-height: 100vh; }
.page { max-width: 760px; margin: 12vh auto; padding: 32px; }
.badge { display: inline-block; border-radius: 20px; background: #ffdbc3; padding: 8px 12px; color: #713d48; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
h1 { margin: 28px 0 16px; font-size: clamp(36px, 7vw, 68px); line-height: 1.04; letter-spacing: -.05em; }
.description { max-width: 600px; color: #756c7d; font-size: 18px; line-height: 1.7; }
.requirements { margin-top: 42px; border: 1px solid #eee6da; border-radius: 20px; background: #fff; padding: 24px; }
.requirements h2 { margin-top: 0; font-size: 17px; }
.requirements li { padding: 9px 0; color: #62586b; line-height: 1.5; }
@media (max-width: 600px) { .page { margin: 6vh auto; padding: 24px; } }
`,
    "studio-plan.md": `# Approved plan

## Brief

${project.brief || "No brief added yet."}

## Requirements

${requirements || "No requirements added yet."}
`,
    "validation-report.md": `# Validation report

- Syntax check: Not run
- Type check: Not run
- Preview execution: Not run
- Production build: Not run
- Security checks: Not run

The Studio exported a starter scaffold. No project build or generated-code validation has been performed.
`,
  };
}
