import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import test from 'node:test';
import mongoose from 'mongoose';
import { createServerlessHandler } from '../serverless.js';
import { reportDestination, reportLoginQuery } from '../../frontend/src/services/reportDestination.js';

const root = new URL('../../', import.meta.url);
const config = JSON.parse(await readFile(new URL('vercel.json', root), 'utf8'));
const output = new URL(config.outputDirectory + '/', root);
const origin = 'https://campusfix.example.test';
const uri = 'mongodb://127.0.0.1:27017/campusfix_test';
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.webp': 'image/webp', '.png': 'image/png',
};

// Model only the documented route fields used by this project. This is not Vercel's router.
function createRoutingSimulation(api) {
  return async (request, response) => {
    const url = new URL(request.url, origin);
    let destination = url.pathname;
    for (const rule of config.routes) {
      const match = new RegExp(rule.src).exec(url.pathname);
      if (!match || (rule.methods && !rule.methods.includes(request.method))) continue;
      for (const [key, value] of Object.entries(rule.headers ?? {})) response.setHeader(key, value);
      if (rule.continue) continue;
      destination = rule.dest;
      if (destination === '/api/index') {
        const [transform] = rule.transforms;
        assert.equal(transform.type, 'request.path');
        assert.equal(transform.op, 'set');
        request.url = transform.args.replace(/\$(\w+)/g, (_, name) => match.groups[name]) + url.search;
        return api(request, response);
      }
      break;
    }
    try {
      const asset = await readFile(new URL('.' + destination, output));
      response.setHeader('Content-Type', contentTypes[extname(destination)]);
      response.end(request.method === 'HEAD' ? undefined : asset);
    } catch (error) {
      if (!['ENOENT', 'EISDIR'].includes(error.code)) throw error;
      response.writeHead(404).end();
    }
  };
}

test('single-project config builds from both lockfiles and targets one API function', async () => {
  assert.equal(config.framework, 'vite');
  assert.equal(config.installCommand, 'npm ci --prefix backend --omit=dev --engine-strict && npm ci --prefix frontend --include=dev --engine-strict');
  assert.equal(config.buildCommand, 'npm --prefix frontend run build');
  assert.equal(config.outputDirectory, 'frontend/dist');
  assert.deepEqual(Object.keys(config.functions), ['api/index.mjs']);
  await readFile(new URL('api/index.mjs', root));
  const backend = JSON.parse(await readFile(new URL('backend/package-lock.json', root), 'utf8'));
  const frontend = JSON.parse(await readFile(new URL('frontend/package-lock.json', root), 'utf8'));
  for (const dependency of ['bcrypt', 'sharp', '@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64']) {
    assert.ok(backend.packages['node_modules/' + dependency]);
  }
  assert.ok(frontend.packages['node_modules/vite']);
});

test('API dispatch keeps encoded queries, repeated keys, cookies and the request body', async (t) => {
  const server = createServer(createRoutingSimulation(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    response.end(JSON.stringify({
      method: request.method, url: request.url, cookie: request.headers.cookie,
      body: Buffer.concat(chunks).toString('utf8'),
    }));
  })).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const path = '/api/complaints/42?search=Lamp%20Repair&tag=one&tag=two';
  const body = JSON.stringify({ title: 'Lamp repair' });
  const cookie = 'fixture=value';
  const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
    method: 'PATCH', body, headers: { Cookie: cookie, 'Content-Type': 'application/json' },
  });
  assert.deepEqual(await response.json(), { method: 'PATCH', url: path, cookie, body });
});

test('local routing simulation serves the Vite build and forwards API requests without a path header', async (t) => {
  const handler = createServerlessHandler({
    NODE_ENV: 'production', CLIENT_URL: origin, JWT_SECRET: randomBytes(40).toString('hex'), MONGO_URI: uri,
  });
  const server = createServer(createRoutingSimulation(handler)).listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await mongoose.disconnect();
  });
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const index = await readFile(new URL('index.html', output), 'utf8');
  const browserRoutes = ['/', '/about', '/login', '/register', '/student', '/staff', '/admin',
    '/student/complaints/123', '/student/profile', '/student/notifications', '/report?location=DEMO-A-101'];
  for (const path of browserRoutes) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.equal(new URL(response.url).pathname + new URL(response.url).search, path);
    assert.equal(await response.text(), index, path);
    assert.match(response.headers.get('content-security-policy'), /img-src 'self' data: blob:/);
  }
  assert.equal((await fetch(base + '/student/complaints/123', { method: 'HEAD' })).status, 200);
  assert.equal(reportDestination(reportLoginQuery('?location=DEMO-A-101')), '/report?location=DEMO-A-101');
  const publicAssets = ['/images/campus-building.webp', '/images/campusfix-icon.png'];
  for (const name of await readdir(new URL('assets/', output))) publicAssets.push('/assets/' + name);
  assert.ok(publicAssets.some((asset) => index.includes(asset) && asset.endsWith('.js')));
  assert.ok(publicAssets.some((asset) => index.includes(asset) && asset.endsWith('.css')));
  for (const asset of publicAssets) {
    const response = await fetch(base + asset);
    assert.equal(response.status, 200, asset);
    assert.equal(response.headers.get('content-type'), contentTypes[extname(asset)]);
    if (asset.endsWith('.js')) assert.doesNotMatch(await response.text(), /(?:localhost|127\.0\.0\.1):5000|\.onrender\.com/);
    else await response.arrayBuffer();
  }
  for (const path of ['/assets/no-file.js', '/assets/missing', '/images/missing.png', '/missing.css',
    '/backend/uploads/complaints/fixture', '/uploads/repair-photo']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  const health = await fetch(base + '/api/health?ping=1', { headers: { 'X-Original-URL': '/api/missing' } });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).data.database, 'connected');
  assert.equal(mongoose.connection.name, 'campusfix_test');
  for (const path of ['/api', '/api/', '/API/missing', '/api/missing?check=1', '/api/index']) {
    const response = await fetch(base + path, { headers: { Accept: 'text/html', 'X-Original-URL': '/api/health' } });
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), { success: false, message: 'Route not found' });
  }
  for (const path of ['/api/auth/me', '/api/dashboard/admin', '/api/complaints/123/images/complaint']) {
    assert.equal((await fetch(base + path)).status, 401, path);
  }
  const login = (requestOrigin, body) => fetch(base + '/api/auth/login?from=report', {
    method: 'POST', body, headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
  });
  assert.equal((await login('https://other.example.test', '{}')).status, 403);
  const invalid = await login(origin, '{');
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).message, 'Invalid JSON request.');
});
