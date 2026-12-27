export type Requirement = {
  id: string;
  text: string;
  approved: boolean;
};

export type InputFile = {
  id: string;
  projectId: string;
  name: string;
  type: string;
  size: number;
  addedAt: number;
  blob: Blob;
};

export type Project = {
  id: string;
  name: string;
  brief: string;
  requirements: Requirement[];
  createdAt: number;
  updatedAt: number;
};

export type Snapshot = {
  id: string;
  projectId: string;
  name: string;
  createdAt: number;
  project: Project;
};

export const MAX_INPUT_SIZE = 8 * 1024 * 1024;
export const MAX_PROJECT_SIZE = 24 * 1024 * 1024;
export const MAX_PROJECT_INPUTS = 12;

export function newId(): string {
  return crypto.randomUUID();
}

export function makeRequirements(brief: string): Requirement[] {
  return brief
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((text) => ({ id: newId(), text, approved: false }));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
