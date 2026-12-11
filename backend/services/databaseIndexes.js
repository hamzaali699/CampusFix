import { isDeepStrictEqual } from 'node:util';
import { User } from '../models/User.js';
import { Complaint } from '../models/Complaint.js';
import { Category } from '../models/Category.js';
import { Location } from '../models/Location.js';
import { Notification } from '../models/Notification.js';
import { Feedback } from '../models/Feedback.js';
import { imageBucketName } from './imageStorage.js';
import { authCounters } from './hostedRateLimit.js';
import { eligibilityGuards } from './staffEligibility.js';

const required = [
  ...[User, Complaint, Category, Location, Notification, Feedback].map((model) => [
    model.collection.name, [...model.schema.indexes(), ...(model === Complaint
      ? [[{ student: 1, 'statusHistory.notificationPending': 1 },
        { partialFilterExpression: { 'statusHistory.notificationPending': true } }]] : [])],
  ]),
  [authCounters, [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]]],
  [eligibilityGuards, []],
  [imageBucketName + '.files', [[{ filename: 1, uploadDate: 1 }, {}]]],
  [imageBucketName + '.chunks', [[{ files_id: 1, n: 1 }, { unique: true }]]],
];

function sameSpec(index, key, options) {
  return isDeepStrictEqual(Object.entries(index.key), Object.entries(key)) &&
    ['unique', 'sparse', 'partialFilterExpression', 'expireAfterSeconds', 'collation', 'hidden'].every((option) =>
      isDeepStrictEqual(index[option] ?? optionsDefault(option), options[option] ?? optionsDefault(option)));
}

function optionsDefault(option) {
  return ['unique', 'sparse', 'hidden'].includes(option) ? false : undefined;
}

export async function manageIndexes(db, provision = false) {
  for (const [name, indexes] of required) {
    const collection = db.collection(name);
    let existing;
    try {
      existing = await collection.listIndexes().toArray();
    } catch (error) {
      if (error.code !== 26) throw error;
      existing = [];
    }
    for (const [key, options] of [[{ _id: 1 }, { name: '_id_' }], ...indexes]) {
      const indexName = options.name ?? Object.entries(key).flat().join('_');
      if (existing.some((index) => sameSpec(index, key, options))) continue;
      if (existing.some((index) => index.name === indexName ||
          isDeepStrictEqual(Object.entries(index.key), Object.entries(key)))) {
        throw new Error(`Conflicting index: ${name}.${indexName}`);
      }
      if (!provision) throw new Error(`Missing index: ${name}.${indexName}`);
      if (indexName === '_id_') {
        try {
          await db.createCollection(name);
        } catch (error) {
          if (error.code !== 48) throw error;
        }
      } else await collection.createIndex(key, { ...options, name: indexName });
    }
  }
  const guards = db.collection(eligibilityGuards);
  if (provision) {
    await guards.updateOne({ _id: 'complaint-eligibility' }, { $setOnInsert: { version: 0 } }, { upsert: true });
    await manageIndexes(db);
  } else if (!await guards.findOne({ _id: 'complaint-eligibility', version: { $type: 'number' } })) {
    throw new Error('Missing complaint eligibility guard.');
  }
}

export function createIndexReadiness(verify, clock = Date.now) {
  let pending;
  let retryAt = 0;
  return async function ensureIndexes() {
    if (!pending || clock() >= retryAt) {
      retryAt = Infinity;
      pending = Promise.resolve().then(verify).then(() => {
        retryAt = clock() + 60000;
      }, (error) => {
        retryAt = clock() + 5000;
        throw error;
      });
    }
    await pending;
  };
}
