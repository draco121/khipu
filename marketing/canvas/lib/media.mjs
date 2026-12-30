import fs from 'node:fs';
import path from 'node:path';

const MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.srt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export function resolveSafeMediaPath(marketingRoot, rawSubpath) {
  if (typeof rawSubpath !== 'string' || !rawSubpath) {
    return { ok: false, status: 400, error: 'Missing media path' };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawSubpath);
  } catch {
    return { ok: false, status: 400, error: 'Malformed path encoding' };
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { ok: false, status: 403, error: 'Path traversal forbidden' };
  }

  const normalizedSegments = decoded.replace(/^\/+/, '').split('/');
  if (normalizedSegments.some((seg) => seg === '..' || seg === '.')) {
    return { ok: false, status: 403, error: 'Path traversal forbidden' };
  }

  // Allow callers to pass either `videos/day01/x.mp4` or `marketing/videos/day01/x.mp4`
  const cleanedRel =
    normalizedSegments[0] === 'marketing'
      ? normalizedSegments.slice(1).join('/')
      : normalizedSegments.join('/');

  if (!cleanedRel) {
    return { ok: false, status: 400, error: 'Empty media path' };
  }

  const rootReal = fs.realpathSync(path.resolve(marketingRoot));
  const candidate = path.resolve(rootReal, cleanedRel);
  const relCheck = path.relative(rootReal, candidate);
  if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    return { ok: false, status: 403, error: 'Path outside marketing/ is forbidden' };
  }

  if (!fs.existsSync(candidate)) {
    return { ok: false, status: 404, error: 'Media file not found' };
  }

  let targetReal;
  try {
    targetReal = fs.realpathSync(candidate);
  } catch {
    return { ok: false, status: 404, error: 'Media file not found' };
  }

  const realRelCheck = path.relative(rootReal, targetReal);
  if (!realRelCheck || realRelCheck.startsWith('..') || path.isAbsolute(realRelCheck)) {
    return { ok: false, status: 403, error: 'Symlink escape outside marketing/ is forbidden' };
  }

  const stat = fs.statSync(targetReal);
  if (!stat.isFile()) {
    return { ok: false, status: 404, error: 'Media path is not a file' };
  }

  const ext = path.extname(targetReal).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  return { ok: true, filePath: targetReal, size: stat.size, contentType };
}

export function serveMediaFile(req, res, marketingRoot, rawSubpath) {
  const resolved = resolveSafeMediaPath(marketingRoot, rawSubpath);
  if (!resolved.ok) {
    res.writeHead(resolved.status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: false, error: resolved.error }));
    return;
  }

  const { filePath, size, contentType } = resolved;
  const rangeHeader = req.headers.range;

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Number.parseInt(match[2], 10) : size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }

    const clampedEnd = Math.min(end, size - 1);
    const chunkSize = clampedEnd - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${clampedEnd}/${size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(chunkSize),
      'Content-Type': contentType,
      'Cache-Control': 'private, no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end: clampedEnd }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Accept-Ranges': 'bytes',
    'Content-Length': String(size),
    'Content-Type': contentType,
    'Cache-Control': 'private, no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}
