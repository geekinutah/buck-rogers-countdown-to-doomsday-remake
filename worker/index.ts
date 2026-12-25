const ALLOWED_HOSTS = new Set(['buckrogers.smexagon.io', 'localhost', '127.0.0.1']);

const CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
};

function inferContentType(key: string): string {
  const dot = key.lastIndexOf('.');
  if (dot === -1) return 'application/octet-stream';
  return CONTENT_TYPES[key.slice(dot).toLowerCase()] ?? 'application/octet-stream';
}

function isAllowedOriginHost(urlStr: string | null): boolean {
  if (!urlStr) return false;
  try {
    const parsed = new URL(urlStr);
    return ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Protects private R2 media from open public scraping & third-party hotlinking.
 * Permits only same-origin browser subresource requests (img/video/audio/fetch)
 * originating from buckrogers.smexagon.io (or localhost in local wrangler dev).
 */
function isAuthorizedAppMediaRequest(request: Request): boolean {
  const secFetchSite = request.headers.get('Sec-Fetch-Site');
  const secFetchMode = request.headers.get('Sec-Fetch-Mode');
  const secFetchDest = request.headers.get('Sec-Fetch-Dest');
  const referer = request.headers.get('Referer');
  const origin = request.headers.get('Origin');

  // Block direct top-level browser tab navigation to raw media URLs
  if (secFetchMode === 'navigate' || secFetchDest === 'document') {
    return false;
  }

  // Modern browsers (Chrome/Edge/Firefox/Safari 16.4+) send Sec-Fetch-Site: same-origin
  if (secFetchSite === 'same-origin') {
    if (referer && !isAllowedOriginHost(referer)) return false;
    if (origin && !isAllowedOriginHost(origin)) return false;
    return true;
  }

  // Explicitly block cross-site / same-site-different-subdomain / direct-none requests
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return false;
  }

  // Fallback for older browsers without Fetch Metadata headers: require matching Referer or Origin
  return isAllowedOriginHost(referer) || isAllowedOriginHost(origin);
}

function parseSingleByteRange(
  rangeHeader: string | null,
  size: number
): { offset: number; length: number; end: number } | null {
  if (!rangeHeader || size <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  let start: number;
  let end: number;
  if (!startStr) {
    const suffix = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr ? Math.min(size - 1, Number.parseInt(endStr, 10)) : size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || start > end) {
    return null;
  }
  return { offset: start, length: end - start + 1, end };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/hd_assets/')) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      });
    }

    if (!isAuthorizedAppMediaRequest(request)) {
      return new Response('Forbidden: Direct public access to private game media is disabled.', {
        status: 403,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          Vary: 'Origin, Referer, Sec-Fetch-Site',
        },
      });
    }

    let key: string;
    try {
      key = decodeURIComponent(url.pathname.slice(1));
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (!key.startsWith('hd_assets/') || key.includes('..') || key.includes('\0')) {
      return new Response('Bad Request', { status: 400 });
    }

    if (request.method === 'HEAD') {
      const head = await env.HD_ASSETS.head(key);
      if (!head) {
        return new Response('Not Found', { status: 404 });
      }
      const headers = new Headers();
      head.writeHttpMetadata(headers);
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', inferContentType(key));
      }
      headers.set('ETag', head.httpEtag);
      headers.set('Accept-Ranges', 'bytes');
      headers.set('Content-Length', String(head.size));
      headers.set('Cache-Control', 'private, max-age=86400');
      headers.set('Vary', 'Origin, Referer, Sec-Fetch-Site');
      return new Response(null, { status: 200, headers });
    }

    const rangeHeader = request.headers.get('Range');
    const object = await env.HD_ASSETS.get(key, {
      range: rangeHeader ? request.headers : undefined,
      onlyIf: request.headers,
    });

    if (!object) {
      return new Response('Not Found', { status: 404 });
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', inferContentType(key));
    }
    headers.set('ETag', object.httpEtag);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', 'private, max-age=86400');
    headers.set('Vary', 'Origin, Referer, Sec-Fetch-Site');

    // Conditional request satisfied (If-None-Match / If-Modified-Since)
    if (!('body' in object) || object.body === null) {
      return new Response(null, { status: 304, headers });
    }

    if (rangeHeader) {
      const parsedRange = parseSingleByteRange(rangeHeader, object.size);
      if (parsedRange) {
        headers.set('Content-Range', `bytes ${parsedRange.offset}-${parsedRange.end}/${object.size}`);
        headers.set('Content-Length', String(parsedRange.length));
        return new Response(object.body, { status: 206, headers });
      }
    }

    headers.set('Content-Length', String(object.size));
    return new Response(object.body, { status: 200, headers });
  },
} satisfies ExportedHandler<Env>;
