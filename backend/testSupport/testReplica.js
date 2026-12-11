import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';

export async function startTestReplica() {
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-stage-e-replica-'));
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  const address = '127.0.0.1:' + port;
  const replicaSet = 'campusfixTestReplica';
  const child = spawn(process.env.CAMPUSFIX_TEST_MONGOD || 'mongod', [
    '--bind_ip', '127.0.0.1', '--port', String(port), '--replSet', replicaSet, '--dbpath', directory,
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let lastLog = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      lastLog = (lastLog + String(chunk).split('\n')
        .filter((line) => /listening|replSetInitiate|Error starting|Failed to set up/i.test(line)).join('\n')).slice(-3000);
    });
  }
  let startupError;
  child.on('error', (error) => { startupError = error; });
  const closed = new Promise((resolve) => child.once('close', resolve));
  let client;
  async function stop() {
    await client?.close();
    if (child.exitCode === null && child.signalCode === null && !startupError) child.kill();
    await closed;
  }
  try {
    let initialized = false;
    let lastError;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (startupError) throw new Error('Could not start test mongod. Set CAMPUSFIX_TEST_MONGOD if needed.', { cause: startupError });
      if (child.exitCode !== null) throw new Error('Isolated test mongod exited during startup.');
      let hello;
      try {
        if (!client) {
          client = new mongoose.mongo.MongoClient(`mongodb://${address}/?directConnection=true`, {
            serverSelectionTimeoutMS: 1000,
          });
          await client.connect();
        }
        hello = await client.db('admin').command({ hello: 1 });
      } catch (error) {
        lastError = error;
        await client?.close();
        client = undefined;
      }
      if (hello && !initialized) {
        await client.db('admin').command({
          replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host: address }],
            settings: { electionTimeoutMillis: 3000 } },
        });
        initialized = true;
      } else if (hello?.isWritablePrimary && hello.setName === replicaSet) {
        return { uri: `mongodb://${address}/campusfix_test?replicaSet=${replicaSet}`, stop };
      }
      await delay(250);
    }
    throw new Error('Isolated test replica did not become primary. ' + lastError?.message + ' ' + lastLog);
  } catch (error) {
    await stop();
    throw error;
  }
}
