import dns from 'dns/promises';
import http from 'http';
import https from 'https';
import { promisify } from 'util';
import zlib from 'zlib';
import { assertSafeResolvedIp, validateOutboundUrl } from './security.js';

/**
 * Outbound HTTP for administrator-configured URLs.
 *
 * DNS is resolved exactly once per connection, inside the socket's own `lookup`
 * hook, and every returned address is validated there. The socket can therefore
 * only connect to an address that passed the check (no rebinding window). The
 * hostname is still used for the Host header, TLS SNI and certificate checks.
 */

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/** The only headers forwarded to a different origin; everything else may be a credential. */
const CROSS_ORIGIN_SAFE_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'user-agent']);

const decoders = {
  gzip: promisify(zlib.gunzip),
  'x-gzip': promisify(zlib.gunzip),
  deflate: promisify(zlib.inflate),
  br: promisify(zlib.brotliDecompress),
};

function pinnedLookup(fieldName, ssrfOptions) {
  return (hostname, options, callback) => {
    dns
      .lookup(hostname, { all: true, verbatim: true, family: options?.family || 0 })
      .then(
        (records) => {
          if (!records?.length) {
            throw new Error(`DNS resolution failed for ${fieldName} (${hostname}): no records.`);
          }
          for (const rec of records) assertSafeResolvedIp(rec.address, fieldName, ssrfOptions);
          return records;
        },
        (err) => {
          throw new Error(`DNS resolution failed for ${fieldName} (${hostname}): ${err.code || err.message}`);
        }
      )
      .then(
        (records) =>
          options?.all ? callback(null, records) : callback(null, records[0].address, records[0].family),
        (err) => callback(err)
      );
  };
}

function hasHeader(headers, name) {
  return Object.keys(headers).some((k) => k.toLowerCase() === name);
}

/** Serializes a body the way fetch() did, so existing callers keep their wire format. */
function prepareBody(method, headers, body) {
  const out = { ...headers };
  if (!hasHeader(out, 'accept')) out.Accept = '*/*';
  if (!hasHeader(out, 'user-agent')) out['User-Agent'] = 'MoonlitAnime';
  if (!hasHeader(out, 'accept-encoding')) out['Accept-Encoding'] = 'gzip, deflate, br';

  let payload = null;
  if (body !== undefined && body !== null) {
    let defaultType = 'text/plain;charset=UTF-8';
    if (Buffer.isBuffer(body)) {
      payload = body;
      defaultType = null;
    } else if (body instanceof URLSearchParams) {
      payload = Buffer.from(body.toString());
      defaultType = 'application/x-www-form-urlencoded;charset=UTF-8';
    } else {
      payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    }
    if (defaultType && !hasHeader(out, 'content-type')) out['Content-Type'] = defaultType;
    out['Content-Length'] = String(payload.length);
  } else if (['POST', 'PUT', 'PATCH'].includes(method)) {
    out['Content-Length'] = '0';
  }
  return { headers: out, payload };
}

function sendOnce(target, { method, headers, body, timeoutMs, allowInsecureTls, fieldName, ssrfOptions, maxBytes, rawBuffer = false }) {
  const prepared = prepareBody(method, headers, body);
  const transport = target.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    let settled = false;
    let req = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const fail = (err) => {
      finish(reject, err);
      req?.destroy();
    };
    // Whole-exchange deadline (not an idle timeout), covering DNS, connect and body.
    const timer = setTimeout(() => {
      const err = new Error(`Request timed out after ${timeoutMs}ms`);
      err.code = 'ETIMEDOUT';
      fail(err);
    }, timeoutMs);

    try {
      req = transport.request(
        target,
        {
          method,
          headers: prepared.headers,
          // A fresh socket each time: a pooled one may have been opened under different rules.
          agent: false,
          lookup: pinnedLookup(fieldName, ssrfOptions),
          ...(allowInsecureTls ? { rejectUnauthorized: false } : {}),
        },
        (res) => {
          const chunks = [];
          let size = 0;
          const tooLarge = () => new Error(`Response from ${fieldName} exceeds ${maxBytes} bytes.`);
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) fail(tooLarge());
            else chunks.push(chunk);
          });
          res.on('error', fail);
          res.on('aborted', () => fail(new Error(`Connection to ${fieldName} closed before the response completed.`)));
          res.on('end', async () => {
            try {
              let buffer = Buffer.concat(chunks);
              const decode = decoders[String(res.headers['content-encoding'] || '').trim().toLowerCase()];
              if (decode && buffer.length) buffer = await decode(buffer, { maxOutputLength: maxBytes });
              finish(resolve, {
                status: res.statusCode || 0,
                headers: res.headers,
                text: rawBuffer ? '' : buffer.toString('utf8'),
                ...(rawBuffer ? { buffer } : {}),
              });
            } catch (err) {
              fail(err.code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : err);
            }
          });
        }
      );
      req.on('error', fail);
      req.end(prepared.payload ?? undefined);
    } catch (err) {
      fail(err);
    }
  });
}

/** Same host over http -> https on default ports is the usual reverse-proxy upgrade. */
function keepsCredentials(from, to) {
  if (from.origin === to.origin) return true;
  return (
    from.protocol === 'http:' &&
    to.protocol === 'https:' &&
    from.hostname === to.hostname &&
    from.port === '' &&
    to.port === ''
  );
}

/**
 * Sends a request, following redirects manually so that each hop is validated and
 * pinned the same way, and credentials never follow a redirect to another origin.
 */
export async function safeRequest(
  url,
  {
    fieldName = 'url',
    method = 'GET',
    headers = {},
    body = undefined,
    timeoutMs = 12000,
    allowInsecureTls = false,
    maxRedirects = 3,
    maxBytes = DEFAULT_MAX_BYTES,
    ssrfOptions = {},
    rawBuffer = false,
  } = {}
) {
  let target = new URL(validateOutboundUrl(url, fieldName, ssrfOptions));
  let currentMethod = String(method).toUpperCase();
  let currentHeaders = { ...headers };
  let currentBody = body;

  for (let hop = 0; ; hop += 1) {
    const res = await sendOnce(target, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      timeoutMs,
      allowInsecureTls,
      fieldName: hop ? `${fieldName} redirect` : fieldName,
      ssrfOptions,
      maxBytes,
      rawBuffer,
    });
    const location = res.headers.location;
    if (!REDIRECT_STATUSES.has(res.status) || !location) return res;

    if (hop >= maxRedirects) {
      const err = new Error(`Too many redirects (>${maxRedirects}) for ${fieldName}.`);
      err.status = 400;
      throw err;
    }
    const next = new URL(String(location), target);
    // Validate syntax and IP literals (which never reach the DNS lookup hook).
    validateOutboundUrl(next.toString(), `${fieldName} redirect`, ssrfOptions);

    if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST')) {
      currentMethod = 'GET';
      currentBody = undefined;
      currentHeaders = Object.fromEntries(
        Object.entries(currentHeaders).filter(([k]) => !/^content-(type|length)$/i.test(k))
      );
    }
    if (!keepsCredentials(target, next)) {
      if (currentBody !== undefined && currentBody !== null) {
        throw new Error(`Blocked redirect of a request body to a different origin for ${fieldName}.`);
      }
      currentHeaders = Object.fromEntries(
        Object.entries(currentHeaders).filter(([k]) => CROSS_ORIGIN_SAFE_HEADERS.has(k.toLowerCase()))
      );
    }
    target = next;
  }
}

/** Minimal fetch()-shaped wrapper for simple callers (webhooks, local AI backends). */
export async function safeFetch(url, options = {}) {
  const res = await safeRequest(url, options);
  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    headers: res.headers,
    text: async () => res.text,
    json: async () => JSON.parse(res.text),
  };
}

