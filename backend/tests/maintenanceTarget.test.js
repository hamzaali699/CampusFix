import assert from 'node:assert/strict';
import test from 'node:test';
import { assertMaintenanceDatabase, indexMaintenanceTarget, localMaintenanceTarget } from '../config/maintenanceTarget.js';

test('maintenance writes accept explicit loopback databases and reject unsafe targets', () => {
  for (const uri of ['mongodb://127.0.0.1:27018/campusfix_test', 'mongodb://[::1]/campusfix_demo']) {
    const target = localMaintenanceTarget(uri);
    assert.equal(target.uri, uri);
    assert.doesNotThrow(() => assertMaintenanceDatabase({ name: target.database }, target));
    assert.throws(() => assertMaintenanceDatabase({ name: 'admin' }, target));
  }
  for (const uri of ['mongodb://localhost/campusfix', 'mongodb://127.0.0.1.example.test/campusfix',
    'mongodb://127.0.0.1@remote.example.test/campusfix', 'mongodb://127.0.0.1,remote.example.test/campusfix',
    'mongodb://127.0.0.1/campusfix?replicaSet=external', 'mongodb://127.0.0.1/admin',
    'mongodb://127.0.0.1/', 'mongodb+srv://example.mongodb.net/campusfix']) {
    assert.throws(() => localMaintenanceTarget(uri), /not authorized/);
  }
});
test('hosted index verification requires exact authorization and rejects writes', () => {
  const env = { MONGO_URI: 'mongodb+srv://fictional:fictional@example.mongodb.net/campusfix?authSource=admin',
    MAINTENANCE_HOST: 'example.mongodb.net', MAINTENANCE_DATABASE: 'campusfix' };
  assert.equal(indexMaintenanceTarget(['--verify', '--authorized-hosted'], env).provision, false);
  assert.equal(indexMaintenanceTarget(['--provision', '--local-test'], {}).provision, true);
  assert.throws(() => indexMaintenanceTarget(['--provision', '--authorized-hosted'], env));
  assert.throws(() => indexMaintenanceTarget(['--verify', '--local'], env));
  assert.throws(() => indexMaintenanceTarget(['--verify', '--authorized-hosted'], {...env, MAINTENANCE_HOST: 'other.mongodb.net'}));
  assert.throws(() => indexMaintenanceTarget(['--verify', '--authorized-hosted'], {...env, MAINTENANCE_DATABASE: 'other'}));
  assert.throws(() => indexMaintenanceTarget(['--verify', '--authorized-hosted'], {...env, MONGO_URI: env.MONGO_URI + '&tls=false'}));
});

test('maintenance CLI entry points enforce effective connection options before any write', async () => {
  const { spawnSync } = await import('node:child_process');
  const { createRequire } = await import('node:module');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const { tmpdir } = await import('node:os');
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const require = createRequire(import.meta.url);
  const root = new URL('../', import.meta.url);
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-maintenance-guard-'));
  try {
    await writeFile(join(directory, '.env'), '# Fictional CLI guard test.\n');
    const preload = 'data:text/javascript,' + encodeURIComponent(
      'import mongoose from ' + JSON.stringify(pathToFileURL(require.resolve('mongoose')).href) + ';' +
      'mongoose.connect = async (_uri, options) => {' +
      'console.log(JSON.stringify({ direct: options.directConnection ?? null, ' +
      'autoIndex: options.autoIndex, autoCreate: options.autoCreate }));' +
      'throw new Error("Stop after inspecting options"); };'
    );
    const invoke = (file, args, MONGO_URI) => {
      const script = new URL('scripts/' + file, root);
      const invocation = fileURLToPathForTest(script);
      return spawnSync(process.execPath, ['--import', preload, invocation, ...args], {
        cwd: directory,
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '', NODE_ENV: 'development', MONGO_URI,
          MAINTENANCE_HOST: 'example.mongodb.net', MAINTENANCE_DATABASE: 'campusfix' },
        timeout: 10000,
      });
    };
    function fileURLToPathForTest(url) { return require('node:url').fileURLToPath(url); }

    for (const [file, args] of [
      ['initAdmin.js', []],
      ['resetAdminPassword.js', []],
      ['seedComplaintCatalog.js', []],
      ['prepareIndexes.js', ['--provision', '--local']],
    ]) {
      const local = invoke(file, args, 'mongodb://127.0.0.1:27018/campusfix_test');
      assert.ifError(local.error);
      assert.equal(local.status, 1, local.stderr);
      assert.deepEqual(JSON.parse(local.stdout.trim()), { direct: true, autoIndex: false, autoCreate: false });

      for (const uri of [
        'mongodb://remote.example.test/campusfix_test',
        'mongodb://127.0.0.1@remote.example.test/campusfix_test',
        'mongodb://127.0.0.1,remote.example.test/campusfix_test',
        'mongodb://127.0.0.1/campusfix_test?directConnection=false',
      ]) {
        const blocked = invoke(file, args, uri);
        assert.ifError(blocked.error);
        assert.equal(blocked.status, 1);
        assert.equal(blocked.stdout.trim(), '');
      }
    }

    const hostedUri = 'mongodb+srv://fictional:fictional@example.mongodb.net/campusfix?authSource=admin';
    const verify = invoke('prepareIndexes.js', ['--verify', '--authorized-hosted'], hostedUri);
    assert.ifError(verify.error);
    assert.equal(verify.status, 1);
    assert.deepEqual(JSON.parse(verify.stdout.trim()), { direct: null, autoIndex: false, autoCreate: false });
    const provision = invoke('prepareIndexes.js', ['--provision', '--authorized-hosted'], hostedUri);
    assert.ifError(provision.error);
    assert.equal(provision.status, 1);
    assert.equal(provision.stdout.trim(), '');
  } finally {
    await rm(join(directory, '.env'), { force: true });
    await require('node:fs/promises').rmdir(directory);
  }
});
