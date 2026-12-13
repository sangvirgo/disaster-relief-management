const http = require('node:http');
const https = require('node:https');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const originalMiddleware = config.server.enhanceMiddleware;
const requestHeaders = [
  'accept', 'authorization', 'content-type', 'content-length', 'idempotency-key',
  'x-tracking-code', 'x-tracking-secret', 'x-donation-secret', 'x-correlation-id',
];

// Browser requests go through Metro so development does not require a CORS change on the API.
config.server.enhanceMiddleware = (middleware, server) => {
  const next = originalMiddleware?.(middleware, server) ?? middleware;
  return (request, response, done) => {
    const path = request.url?.match(/^\/reliva-api(\/(?:identity|response|logistics)\/[^?#]*)(\?[^#]*)?$/);
    if (!path) return next(request, response, done);

    function fail(status, code, message) {
      if (response.headersSent) return response.end();
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ code, message }));
    }

    const site = request.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') {
      return fail(403, 'FORBIDDEN', 'Yêu cầu phải đến từ trang Reliva đang mở.');
    }
    try {
      const base = process.env.EXPO_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:8080/api/v1';
      const target = new URL(base.replace(/\/+$/, '') + path[1] + (path[2] || ''));
      if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
        !/^\/api\/v1\/(identity|response|logistics)\//.test(target.pathname)) {
        return fail(502, 'UPSTREAM_UNAVAILABLE', 'Địa chỉ API Reliva chưa hợp lệ.');
      }
      const headers = Object.fromEntries(requestHeaders.filter((name) => request.headers[name] !== undefined)
        .map((name) => [name, request.headers[name]]));
      const upstream = (target.protocol === 'https:' ? https : http).request(target,
        { method: request.method, headers }, (result) => {
          const responseHeaders = { ...result.headers };
          delete responseHeaders.connection;
          delete responseHeaders['set-cookie'];
          delete responseHeaders['transfer-encoding'];
          response.writeHead(result.statusCode || 502, responseHeaders);
          result.on('error', () => response.end());
          result.pipe(response);
        });
      upstream.setTimeout(150_000, () => upstream.destroy());
      upstream.on('error', () => fail(502, 'UPSTREAM_UNAVAILABLE', 'Không thể kết nối tới API Reliva. Vui lòng thử lại.'));
      response.on('close', () => upstream.destroy());
      request.pipe(upstream);
    } catch {
      fail(502, 'UPSTREAM_UNAVAILABLE', 'Địa chỉ API Reliva chưa hợp lệ.');
    }
  };
};

module.exports = config;
