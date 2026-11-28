// Reloading a world has to read the file's *current* contents from disk, but a
// File object doesn't always allow that:
//  - Chromium browsers (Chrome, Edge, Brave...) record a file's modification
//    time when it is picked, and reading it after it changes on disk (e.g.
//    Terraria saving the world) fails with a NotReadableError.
//  - WebKit (Safari, and the native app's webview) does the same, failing with
//    a NotFoundError ("The object can not be found here.").
//  - Files the native app reads by path are read into memory, so they never change.
// Wherever a file comes from a source that can be read again (a native path or
// a dropped file's File System Access handle), we remember how, so reload can
// get a fresh copy. Otherwise reload asks the user to open the file again.

type Reread = () => Promise<File>;

const rereaders = new WeakMap<File, Reread>();

/** Remembers how to read `file` again from its source, and returns it. */
export function rememberSource(file: File, reread: Reread): File {
  rereaders.set(file, reread);
  return file;
}

/**
 * Returns the current contents of `file` from its source, or `file` itself when
 * there is no source to read again (e.g. a file from an <input type="file">).
 */
export async function rereadFile(file: File): Promise<File> {
  const reread = rereaders.get(file);
  if (!reread) return file;
  return rememberSource(await reread(), reread);
}

/** Whether reading the file failed because it changed on disk after it was picked. */
export function isFileChangedError(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('name' in error)) return false;
  return error.name === 'NotReadableError' || error.name === 'NotFoundError';
}

// Drag-and-drop in Chromium browsers can give a File System Access handle,
// which can be read again. Not for files dropped from folders Chrome blocks
// (see below), though: those are read as plain files.
//
// Open World deliberately uses a plain <input type="file"> rather than the File
// System Access picker (showOpenFilePicker): Chrome refuses to open files from
// folders it considers "system" folders, which include Terraria's default save
// folder on macOS (~/Library/Application Support/Terraria) and, on Windows,
// Steam Cloud saves under Program Files. Cancelling that refusal looks the same to the page as the
// user cancelling, so there's no way to fall back to another picker.
function fromHandle(handle: FileSystemFileHandle): Promise<File> {
  const reread = () => handle.getFile();
  return reread().then((file) => rememberSource(file, reread));
}

/**
 * The file from a drop, remembering its File System Access handle where the
 * browser provides one. Must be called synchronously in the drop handler: the
 * DataTransfer is emptied once the event returns.
 */
export function fileFromDrop(dataTransfer: DataTransfer): { file: File; withSource: Promise<File> } | undefined {
  const file = dataTransfer.files[0] as File | undefined;
  if (!file) return undefined;
  const item = dataTransfer.items?.[0] as (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
  if (item?.kind !== 'file' || typeof item.getAsFileSystemHandle !== 'function') {
    return { file, withSource: Promise.resolve(file) };
  }
  const withSource = item.getAsFileSystemHandle()
    .then((handle) => handle?.kind === 'file' ? fromHandle(handle as FileSystemFileHandle) : file)
    .catch(() => file);
  return { file, withSource };
}
