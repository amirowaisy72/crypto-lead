'use strict';
/**
 * Data store with two backends behind one small API:
 *   get(name, fallback)  -> stored JSON value (object or array)
 *   set(name, value)     -> persist a JSON value
 *   readAll(name)        -> array collection (defaults to [])
 *   append(name, record) -> push onto an array collection
 *
 *  - Upstash Redis (Vercel KV): used when KV_REST_API_URL and
 *    KV_REST_API_TOKEN are present in the environment. Each value is a
 *    single Redis key holding JSON. This is the mode for the LIVE app:
 *    data is in the cloud, so the admin panel and sales team can reach
 *    it from anywhere.
 *
 *  - Local JSON files (default): each value lives in data/<name>.json.
 *    All writes are serialised through a single promise queue and
 *    written atomically (temp file + rename), so concurrent requests
 *    can never corrupt a file or lose an update.
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch {
  // Read-only filesystem (serverless). The file backend is unused there.
  // KV mode is active whenever this happens in practice.
}

// The Vercel Upstash integration may inject either the KV_* names or the
// UPSTASH_REDIS_REST_* names; accept both.
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KV_ENABLED = Boolean(KV_URL && KV_TOKEN);

let redis = null;
if (KV_ENABLED) {
  const { Redis } = require('@upstash/redis');
  redis = new Redis({
    url: KV_URL,
    token: KV_TOKEN,
  });
}

/* ------------------------------------------------------- serialisation */
let queue = Promise.resolve();

function serialised(run) {
  // Chain onto the queue so writes happen one at a time.
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

/* -------------------------------------------------------- file backend */
function fileFor(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

async function getFromFiles(name, fallback) {
  try {
    const raw = await fs.promises.readFile(fileFor(name), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

async function setToFiles(name, value) {
  const tmp = `${fileFor(name)}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await fs.promises.rename(tmp, fileFor(name));
  return value;
}

/* ---------------------------------------------------------- KV backend */
function kvKey(name) {
  return `sel:${name}`;
}

async function getFromKv(name, fallback) {
  // @upstash/redis parses JSON values automatically.
  const value = await redis.get(kvKey(name));
  return value === null || value === undefined ? fallback : value;
}

async function setToKv(name, value) {
  await redis.set(kvKey(name), value);
  return value;
}

/* -------------------------------------------------------------- public */
function get(name, fallback) {
  return KV_ENABLED ? getFromKv(name, fallback) : getFromFiles(name, fallback);
}

function set(name, value) {
  return serialised(() => (KV_ENABLED ? setToKv(name, value) : setToFiles(name, value)));
}

async function readAll(name) {
  const rows = await get(name, []);
  return Array.isArray(rows) ? rows : [];
}

function append(name, record) {
  return serialised(async () => {
    const rows = await readAll(name);
    rows.push(record);
    if (KV_ENABLED) await setToKv(name, rows);
    else await setToFiles(name, rows);
    return record;
  });
}

/** Replace a whole array collection (used for CRUD updates/deletes). */
function writeAll(name, rows) {
  return set(name, rows);
}

module.exports = { get, set, readAll, append, writeAll, DATA_DIR, KV_ENABLED };
