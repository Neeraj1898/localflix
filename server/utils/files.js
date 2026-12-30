import path from 'node:path';
import { realpath, lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';

export const videoTypes = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime',
};
export function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}
export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// IDs resolve to indexed files only. Recheck every path component on every read,
// so a directory replaced with a symlink after a scan cannot escape the root.
export async function safePath(root, relative) {
  const candidate = path.resolve(root, relative);
  if (!inside(root, candidate)) throw httpError(404, 'File not found.');
  let current = root;
  for (const part of path.relative(root, candidate).split(path.sep)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink()) throw httpError(404, 'Symbolic links are not served.');
  }
  const resolved = await realpath(candidate);
  if (!inside(root, resolved)) throw httpError(404, 'File not found.');
  return resolved;
}

export async function safeOpen(root, relative) {
  const resolved = await safePath(root, relative);
  const handle = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw httpError(404, 'File not found.');
    // Detect replacement between validation and open (trusted local owner model).
    const check = await lstat(await safePath(root, relative));
    if (check.ino !== stat.ino || check.dev !== stat.dev) throw httpError(409, 'File changed. Rescan the library.');
    return { handle, stat };
  } catch (error) {
    await handle.close();
    throw error;
  }
}
