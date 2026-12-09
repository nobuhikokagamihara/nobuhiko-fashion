import type { NextFunction, Request, Response } from 'express';
import zlib from 'node:zlib';

const COMPRESSIBLE_TYPE =
  /^(application\/json|application\/javascript|text\/html|text\/css|text\/plain|image\/svg\+xml)/i;

export function selectAcceptedEncoding(acceptEncodingHeader: string | undefined): 'br' | 'gzip' | null {
  if (!acceptEncodingHeader) return null;
  const lower = acceptEncodingHeader.toLowerCase();
  if (lower.includes('br')) return 'br';
  if (lower.includes('gzip')) return 'gzip';
  return null;
}

/**
 * Zero-dependency Brotli/Gzip response compression middleware for dynamic API JSON and static text assets.
 * Preserves Cache-Control / ETag headers and skips already-encoded or small (<512B) payloads.
 */
export function compressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const encoding = selectAcceptedEncoding(
    typeof req.headers['accept-encoding'] === 'string' ? req.headers['accept-encoding'] : undefined
  );
  if (!encoding || req.method === 'HEAD') {
    next();
    return;
  }

  const origEnd = res.end.bind(res);
  const chunks: Buffer[] = [];
  let bypassed = false;

  const origWrite = res.write.bind(res);
  res.write = ((chunk: unknown, ...args: unknown[]) => {
    if (bypassed) {
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
    }
    if (chunk !== undefined && chunk !== null) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return true;
  }) as Response['write'];

  res.end = ((chunk?: unknown, ...args: unknown[]) => {
    if (bypassed || res.headersSent || res.getHeader('Content-Encoding')) {
      bypassed = true;
      return (origEnd as (...a: unknown[]) => Response)(chunk, ...args);
    }

    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    const contentType = String(res.getHeader('Content-Type') || '');
    const raw = Buffer.concat(chunks);

    if (!COMPRESSIBLE_TYPE.test(contentType) || raw.byteLength < 512) {
      bypassed = true;
      return origEnd(raw);
    }

    try {
      const compressed =
        encoding === 'br'
          ? zlib.brotliCompressSync(raw, {
              params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : zlib.gzipSync(raw, { level: 6 });

      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Content-Length', String(compressed.byteLength));
      const existingVary = String(res.getHeader('Vary') || '');
      if (!existingVary.toLowerCase().includes('accept-encoding')) {
        res.setHeader('Vary', existingVary ? `${existingVary}, Accept-Encoding` : 'Accept-Encoding');
      }
      bypassed = true;
      return origEnd(compressed);
    } catch {
      bypassed = true;
      return origEnd(raw);
    }
  }) as Response['end'];

  next();
}
