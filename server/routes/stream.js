import { pipeline } from 'node:stream/promises';
import { safeOpen } from '../utils/files.js';
import { parseRange } from '../utils/range.js';

export function streamOpened(openSource) {
  return async (req, res) => {
    const { handle, stat, mime } = await openSource(req);
    let streaming = false;
    try {
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      res.set({ 'Accept-Ranges': 'bytes', 'Content-Type': mime,
        'Cache-Control': 'private, no-store', ETag: etag, 'Last-Modified': stat.mtime.toUTCString() });
      // HEAD ignores Range and describes the entire representation.
      let rangeHeader = req.method === 'HEAD' ? null : req.headers.range;
      const ifRange = req.headers['if-range'];
      if (ifRange && ifRange !== etag && !(Date.parse(ifRange) >= Math.floor(stat.mtimeMs / 1000) * 1000)) rangeHeader = null;
      const range = parseRange(rangeHeader, stat.size);
      if (range?.invalid) { res.status(416).set('Content-Range', `bytes */${stat.size}`).end(); return; }
      if (range) {
        res.status(206).set({ 'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`, 'Content-Length': String(range.end - range.start + 1) });
      } else res.set('Content-Length', String(stat.size));
      if (req.method === 'HEAD' || stat.size === 0) { res.end(); return; }
      const stream = handle.createReadStream(range ? { start: range.start, end: range.end } : {});
      streaming = true; // createReadStream owns and closes the file descriptor.
      try { await pipeline(stream, res); }
      catch (error) {
        // Seeking/navigation intentionally aborts the previous stream.
        if (!['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'ABORT_ERR'].includes(error.code)) throw error;
      }
    } finally { if (!streaming) await handle.close(); }
  };
}

export function streamRoute(library) {
  return streamOpened(async req => {
    const movie = library.get(req.params.id);
    return { ...await safeOpen(library.root, movie.relativePath), mime: movie.mime };
  });
}
