import crypto from 'node:crypto';
import zlib from 'node:zlib';

export interface CachedPayload {
  etag: string;
  jsonBuffer: Buffer;
  gzipBuffer: Buffer;
  brotliBuffer: Buffer;
  byteSize: number;
  createdAt: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  byteSize: number;
}

export interface CacheStats {
  entries: number;
  maxEntries: number;
  estimatedBytes: number;
  maxObjectBytes: number;
  hits: number;
  misses: number;
  evictions: number;
  invalidations: number;
  hitRatio: number;
}

export interface CacheStore {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number, byteSize?: number): void;
  delete(key: string): boolean;
  invalidateNamespace(prefix: string): number;
  getStats(): CacheStats;
}

/**
 * Bounded LRU + TTL in-memory CacheManager with single-flight stampede protection
 * and pre-compressed Brotli/Gzip HTTP payload support.
 * Implements CacheStore so a distributed Redis store can replace it without caller changes.
 */
export class CacheManager implements CacheStore {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;
  private readonly maxObjectBytes: number;

  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private invalidations = 0;
  private totalBytes = 0;

  constructor(options?: { maxEntries?: number; maxObjectBytes?: number }) {
    this.maxEntries = options?.maxEntries ?? 500;
    this.maxObjectBytes = options?.maxObjectBytes ?? 512 * 1024;
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.totalBytes = Math.max(0, this.totalBytes - entry.byteSize);
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number, byteSize = 256): void {
    if (ttlMs <= 0 || byteSize > this.maxObjectBytes) {
      return;
    }
    const existing = this.store.get(key);
    if (existing) {
      this.totalBytes = Math.max(0, this.totalBytes - existing.byteSize);
      this.store.delete(key);
    }

    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.store.get(oldestKey);
      if (oldest) {
        this.totalBytes = Math.max(0, this.totalBytes - oldest.byteSize);
      }
      this.store.delete(oldestKey);
      this.evictions += 1;
    }

    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      byteSize,
    });
    this.totalBytes += byteSize;
  }

  delete(key: string): boolean {
    const existing = this.store.get(key);
    if (!existing) return false;
    this.totalBytes = Math.max(0, this.totalBytes - existing.byteSize);
    return this.store.delete(key);
  }

  invalidateNamespace(prefix: string): number {
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (key.startsWith(prefix)) {
        this.totalBytes = Math.max(0, this.totalBytes - entry.byteSize);
        this.store.delete(key);
        removed += 1;
      }
    }
    this.invalidations += removed;
    return removed;
  }

  /**
   * Single-flight cache-aside helper preventing cache stampedes under concurrent misses.
   */
  async getOrCompute<T>(
    key: string,
    ttlMs: number,
    compute: () => Promise<{ value: T; byteSize?: number }> | { value: T; byteSize?: number }
  ): Promise<T> {
    const cached = this.get<T>(key);
    if (cached !== undefined) {
      return cached;
    }

    const active = this.inFlight.get(key);
    if (active) {
      return active as Promise<T>;
    }

    const promise = (async () => {
      try {
        const result = await compute();
        this.set(key, result.value, ttlMs, result.byteSize ?? 256);
        return result.value;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  getStats(): CacheStats {
    const totalLookups = this.hits + this.misses;
    return {
      entries: this.store.size,
      maxEntries: this.maxEntries,
      estimatedBytes: this.totalBytes,
      maxObjectBytes: this.maxObjectBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      invalidations: this.invalidations,
      hitRatio: totalLookups > 0 ? Number((this.hits / totalLookups).toFixed(4)) : 0,
    };
  }
}

export function buildCachedHttpPayload(data: unknown): CachedPayload {
  const jsonString = JSON.stringify(data);
  const jsonBuffer = Buffer.from(jsonString, 'utf8');
  const etag = `"${crypto.createHash('sha256').update(jsonBuffer).digest('base64url').slice(0, 22)}"`;
  const gzipBuffer = zlib.gzipSync(jsonBuffer, { level: 6 });
  const brotliBuffer = zlib.brotliCompressSync(jsonBuffer, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  });

  return {
    etag,
    jsonBuffer,
    gzipBuffer,
    brotliBuffer,
    byteSize: jsonBuffer.byteLength + gzipBuffer.byteLength + brotliBuffer.byteLength,
    createdAt: Date.now(),
  };
}
