import type { InputFile, Project, Snapshot } from "./model";

const DATABASE_NAME = "byok-studio";
const DATABASE_VERSION = 1;

type StoreName = "projects" | "inputs" | "snapshots";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("projects")) {
        database.createObjectStore("projects", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("inputs")) {
        const inputs = database.createObjectStore("inputs", { keyPath: "id" });
        inputs.createIndex("projectId", "projectId", { unique: false });
      }
      if (!database.objectStoreNames.contains("snapshots")) {
        const snapshots = database.createObjectStore("snapshots", { keyPath: "id" });
        snapshots.createIndex("projectId", "projectId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local project storage."));
    request.onblocked = () => reject(new Error("Project storage upgrade is blocked by another open Studio tab."));
  });
}

async function request<T>(
  storeName: StoreName,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    let failure: Error | null = null;
    const result = run(transaction.objectStore(storeName));
    result.onerror = () => {
      failure = result.error ?? new Error("Local storage operation failed.");
    };
    transaction.oncomplete = () => {
      database.close();
      if (failure) reject(failure);
      else resolve(result.result);
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? failure ?? new Error("Local storage transaction was aborted."));
    };
    transaction.onerror = () => {
      failure = transaction.error ?? new Error("Local storage transaction failed.");
    };
  });
}

async function allByProject<T>(storeName: "inputs" | "snapshots", projectId: string): Promise<T[]> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const result = transaction.objectStore(storeName).index("projectId").getAll(projectId);
    result.onerror = () => reject(result.error ?? new Error("Could not read local project data."));
    transaction.oncomplete = () => {
      database.close();
      resolve(result.result as T[]);
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("Local storage read failed."));
    };
  });
}

export const database = {
  listProjects: () => request<Project[]>("projects", "readonly", (store) => store.getAll()),
  saveProject: (project: Project) => request<IDBValidKey>("projects", "readwrite", (store) => store.put(project)),
  getInputs: (projectId: string) => allByProject<InputFile>("inputs", projectId),
  saveInput: (input: InputFile) => request<IDBValidKey>("inputs", "readwrite", (store) => store.put(input)),
  deleteInput: (id: string) => request<undefined>("inputs", "readwrite", (store) => store.delete(id)),
  getSnapshots: (projectId: string) => allByProject<Snapshot>("snapshots", projectId),
  saveSnapshot: (snapshot: Snapshot) =>
    request<IDBValidKey>("snapshots", "readwrite", (store) => store.put(snapshot)),
  deleteProject: async (projectId: string) => {
    const database = await openDatabase();
    return new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(["projects", "inputs", "snapshots"], "readwrite");
      transaction.objectStore("projects").delete(projectId);
      for (const storeName of ["inputs", "snapshots"] as const) {
        const store = transaction.objectStore(storeName);
        const index = store.index("projectId");
        const cursorRequest = index.openKeyCursor(IDBKeyRange.only(projectId));
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        cursorRequest.onerror = () => transaction.abort();
      }
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error ?? new Error("Could not delete the project."));
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error ?? new Error("Could not delete the project."));
      };
    });
  },
};
