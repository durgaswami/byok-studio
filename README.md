# BYOK Studio

A local-first foundation for a Web app studio that makes scope and validation visible. This repository is an early, runnable MVP—not a complete AI app builder and not a claim of production-ready generated apps.

## What works today

- Create, rename, and reopen local projects.
- Edit a project brief and an approval checklist.
- Save projects and checkpoints in browser IndexedDB.
- Add and remove up to 12 local image, Markdown, or plain-text references (8 MB each).
- Review a static, sandboxed scaffold preview.
- Restore a checkpoint, delete a project and its local data, and export a ZIP starter with a validation report.
- Run the app without an account, backend, telemetry, provider key, or external font request.

## Explicitly not implemented

This version does **not** connect to an AI provider, store credentials, analyze imported files, generate or execute app code, run project builds/tests/security checks, or deploy anything. The checklist refresh copies non-empty brief lines; it does not use AI. The preview is static scaffold content, not a generated application. Exported validation statuses are marked “Not run.” The export is a starter scaffold; generate its dependency lockfile with `npm install` in the exported project before relying on reproducible installs.

## Run locally

Requires Node.js 22.12+ and npm.

```sh
npm install
npm run dev
```

Quality checks:

```sh
npm test
npm run lint
npm run build
```

## Local data and privacy

Projects, checkpoint copies, and imported reference blobs stay in this browser's IndexedDB. IndexedDB is not encrypted storage. The browser may clear or evict it; export work you need to keep. Delete a project's local records from **Settings & privacy**. Clearing all browser site data also deletes local projects.

The current app makes no provider requests and sends no project content to a server. A future provider integration must show the exact provider, model, and files before transmission and must not silently switch providers. Adding a third-party service changes this data-flow statement and requires updating this documentation.

## Product boundary

The first supported product target is Web. The package and exported starter use React and Vite. Android, PDF/video/Figma ingestion, cloud sync, provider integrations, and arbitrary legacy-project conversion are out of scope until the local create–review–edit–export loop has reliable tests and explicit permission gates.
