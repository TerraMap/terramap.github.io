import { describe, expect, it, vi } from 'vitest';
import { fileFromDrop, isFileChangedError, rememberSource, rereadFile } from '../lib/fileSource';

function worldFile(contents: string, name = 'World.wld'): File {
  return new File([contents], name);
}

/** A stand-in for a FileSystemFileHandle whose file on disk can be changed. */
function fakeHandle(initial: string) {
  let contents = initial;
  const handle = {
    kind: 'file' as const,
    getFile: vi.fn(() => Promise.resolve(worldFile(contents))),
  };
  return { handle, save: (next: string) => { contents = next; } };
}

/** A stand-in for a drop event's DataTransfer, as different browsers provide it. */
function fakeDataTransfer(file: File | undefined, getAsFileSystemHandle?: () => Promise<unknown>): DataTransfer {
  return {
    files: file ? [file] : [],
    items: file ? [{ kind: 'file', getAsFileSystemHandle }] : [],
  } as unknown as DataTransfer;
}

describe('rereadFile', () => {
  it('returns a file with no remembered source unchanged (e.g. from a file input)', async () => {
    const file = worldFile('v1');
    expect(await rereadFile(file)).toBe(file);
  });

  it('reads the current contents from a remembered source, and can do so again', async () => {
    const { handle, save } = fakeHandle('v1');
    const file = rememberSource(await handle.getFile(), () => handle.getFile());

    save('v2');
    const second = await rereadFile(file);
    expect(await second.text()).toBe('v2');

    save('v3');
    const third = await rereadFile(second);
    expect(await third.text()).toBe('v3');
  });
});

describe('isFileChangedError', () => {
  it.each([
    ['NotReadableError', 'Chromium'],
    ['NotFoundError', 'WebKit'],
  ])('recognizes %s (%s, reading a file that was saved after it was picked)', (name) => {
    expect(isFileChangedError(new DOMException('changed', name))).toBe(true);
    // Errors from the world loader worker arrive as plain { name, message } objects.
    expect(isFileChangedError({ name, message: 'changed' })).toBe(true);
  });

  it.each([
    new DOMException('cancelled', 'AbortError'),
    new Error('Invalid world file'),
    { message: 'no name' },
    'NotReadableError',
    null,
    undefined,
  ])('does not treat %o as a changed file', (error) => {
    expect(isFileChangedError(error)).toBe(false);
  });
});

describe('fileFromDrop', () => {
  it('returns undefined when nothing was dropped', () => {
    expect(fileFromDrop(fakeDataTransfer(undefined))).toBeUndefined();
  });

  it('uses the plain file where the browser gives no handles (Safari, Firefox)', async () => {
    const file = worldFile('v1');
    const dropped = fileFromDrop(fakeDataTransfer(file));
    expect(dropped?.file).toBe(file);
    const withSource = await dropped!.withSource;
    expect(withSource).toBe(file);
    expect(await rereadFile(withSource)).toBe(file);
  });

  it('remembers the handle where the browser gives one, so reload reads the latest save', async () => {
    const { handle, save } = fakeHandle('v1');
    const dropped = fileFromDrop(fakeDataTransfer(worldFile('v1'), () => Promise.resolve(handle)));
    const withSource = await dropped!.withSource;
    expect(await withSource.text()).toBe('v1');

    save('v2');
    expect(await (await rereadFile(withSource)).text()).toBe('v2');
  });

  it('still opens the dropped file if the browser refuses a handle (e.g. a blocked folder)', async () => {
    const file = worldFile('v1');
    const dropped = fileFromDrop(fakeDataTransfer(file, () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))));
    expect(await dropped!.withSource).toBe(file);
  });

  it('uses the plain file if the handle is not a file or is missing', async () => {
    const file = worldFile('v1');
    const directory = fileFromDrop(fakeDataTransfer(file, () => Promise.resolve({ kind: 'directory' })));
    expect(await directory!.withSource).toBe(file);
    const missing = fileFromDrop(fakeDataTransfer(file, () => Promise.resolve(null)));
    expect(await missing!.withSource).toBe(file);
  });
});
