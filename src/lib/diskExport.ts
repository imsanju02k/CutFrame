/**
 * Real browser-native local drive / folder selection & zero-OOM disk streaming
 * powered by the File System Access API (Chrome, Edge, Brave, Opera).
 *
 * Browsers cannot silently list raw OS drive letters (C:\, D:\) for security,
 * so users pick any local drive/folder once via the native OS picker and we
 * persist the real FileSystemDirectoryHandle in IndexedDB so it appears in the
 * Export destination dropdown on every visit.
 */

const DB_NAME = "cutframe_export_drives";
const DB_VERSION = 1;
const STORE_NAME = "folders";

export interface SavedDriveFolder {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  addedAt: number;
}

interface FsWindow extends Window {
  showSaveFilePicker?: (opts?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (opts?: {
    mode?: "read" | "readwrite";
    startIn?: "desktop" | "documents" | "downloads" | "music" | "pictures" | "videos";
  }) => Promise<FileSystemDirectoryHandle>;
}

interface PermissionCapableHandle {
  queryPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

export function supportsSaveFilePicker(): boolean {
  return typeof window !== "undefined" && "showSaveFilePicker" in window;
}

export function supportsDirectDiskWrite(): boolean {
  return supportsSaveFilePicker() || supportsDirectoryPicker();
}

function openDriveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listSavedDriveFolders(): Promise<SavedDriveFolder[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const db = await openDriveDb();
    return await new Promise<SavedDriveFolder[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result || []) as SavedDriveFolder[];
        list.sort((a, b) => b.addedAt - a.addedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export function isInCrossOriginIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function pickAndSaveDriveFolder(): Promise<SavedDriveFolder | null> {
  const w = window as FsWindow;
  if (!w.showDirectoryPicker) {
    throw new Error(
      "Your browser does not support direct drive selection. Use Chrome or Edge to stream renders straight to disk."
    );
  }
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await w.showDirectoryPicker({
      mode: "readwrite",
      startIn: "videos",
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return null;
    }
    if (err instanceof DOMException && err.name === "SecurityError") {
      throw new Error(
        isInCrossOriginIframe()
          ? "Local drive pickers are blocked inside the embedded preview frame. Open your live site in a full browser tab to pick a folder on D:\\ drive."
          : "Windows blocks raw root drives like D:\\ directly. Create or select a subfolder like D:\\Renders instead."
      );
    }
    throw new Error(
      err instanceof Error
        ? `${err.message} (Tip: pick a subfolder like D:\\Renders instead of root D:\\.)`
        : "Could not access selected drive folder."
    );
  }

  const entry: SavedDriveFolder = {
    id: `drv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: handle.name || "Local Folder",
    handle,
    addedAt: Date.now(),
  };

  try {
    const db = await openDriveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Still return entry for current session even if handle serialization fails
  }

  return entry;
}

export async function removeSavedDriveFolder(id: string): Promise<void> {
  try {
    const db = await openDriveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

async function ensureWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const p = handle as unknown as PermissionCapableHandle;
  try {
    if (p.queryPermission) {
      const state = await p.queryPermission({ mode: "readwrite" });
      if (state === "granted") return true;
    }
    if (p.requestPermission) {
      const next = await p.requestPermission({ mode: "readwrite" });
      return next === "granted";
    }
    return true;
  } catch {
    return false;
  }
}

export async function openWritableInFolder(
  folder: SavedDriveFolder,
  filename: string
): Promise<{
  writable: FileSystemWritableFileStream;
  fileName: string;
  locationLabel: string;
}> {
  const granted = await ensureWritePermission(folder.handle);
  if (!granted) {
    throw new Error(`Write permission denied for "${folder.name}". Please allow access or pick another drive/folder.`);
  }
  const fileHandle = await folder.handle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  return {
    writable,
    fileName: fileHandle.name || filename,
    locationLabel: folder.name,
  };
}

export async function openWritableViaSavePicker(
  filename: string,
  extension: "mp4" | "webm"
): Promise<{
  writable: FileSystemWritableFileStream;
  fileName: string;
  locationLabel: string;
} | null> {
  const w = window as FsWindow;
  if (!w.showSaveFilePicker) {
    return null;
  }
  const mime = extension === "mp4" ? "video/mp4" : "video/webm";
  let fileHandle: FileSystemFileHandle;
  try {
    fileHandle = await w.showSaveFilePicker({
      suggestedName: filename,
      types: [
        {
          description: `${extension.toUpperCase()} Video`,
          accept: { [mime]: [`.${extension}`] },
        },
      ],
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return null;
    }
    if (err instanceof DOMException && err.name === "SecurityError") {
      throw new Error(
        isInCrossOriginIframe()
          ? "Direct disk save is blocked inside the embedded preview frame. Open your live site in a full Chrome/Edge tab to save directly to D:\\ drive."
          : "Choose a subfolder inside D:\\ (e.g. D:\\Renders) and retry."
      );
    }
    throw err;
  }
  const writable = await fileHandle.createWritable();
  return {
    writable,
    fileName: fileHandle.name || filename,
    locationLabel: "Selected Local Drive",
  };
}
