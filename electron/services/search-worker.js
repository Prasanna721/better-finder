import { parentPort } from 'worker_threads';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import hnswlib from 'hnswlib-node';
import ortPkg from 'onnxruntime-node';
import { Tokenizer } from '@huggingface/tokenizers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SPACE = 'ip';
const INDEX_DIR = path.join(os.homedir(), '.better-finder');
const INDEX_FILE = path.join(INDEX_DIR, 'hnsw.index');
const META_FILE = path.join(INDEX_DIR, 'hnsw.meta.json');
const DATA_FILE = path.join(__dirname, '../data/static-docs.json');
const MODEL_PATH = '/Users/prasanna/Desktop/model_qint8_arm64.onnx';
const TOKENIZER_JSON = path.join(__dirname, '../models/all-MiniLM-L6-v2/tokenizer.json');
const TOKENIZER_CONFIG = path.join(__dirname, '../models/all-MiniLM-L6-v2/tokenizer_config.json');
const MAX_LEN = 128;

const { HierarchicalNSW } = hnswlib;
const ort = ortPkg?.default ?? ortPkg;

let items = [];
let index = null;
let ready = false;
let tokenizer = null;
let session = null;
let embedDim = null;
let padId = 0;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function formatText(item) {
  const ext = (item.extension || '').replace('.', '');
  const folder = item.parentFolder || '';
  return `${item.fileName} ${ext} in ${folder}`;
}

function computeModelHash() {
  const stat = fs.statSync(MODEL_PATH);
  const hash = crypto.createHash('md5');
  hash.update(`${stat.size}-${stat.mtimeMs}`);
  return hash.digest('hex');
}

function computeDataHash(list) {
  const hash = crypto.createHash('md5');
  for (const item of list) {
    hash.update(item.filePath || '');
    hash.update('|');
    hash.update(item.fileName || '');
    hash.update('\n');
  }
  return hash.digest('hex');
}

function loadItems() {
  const raw = fs.readFileSync(DATA_FILE, 'utf-8');
  return JSON.parse(raw);
}

function loadIndexIfValid(meta) {
  if (!fs.existsSync(INDEX_FILE) || !fs.existsSync(META_FILE)) return false;
  try {
    const savedMeta = JSON.parse(fs.readFileSync(META_FILE, 'utf-8'));
    if (!savedMeta || savedMeta.dim !== meta.dim) return false;
    if (savedMeta.count !== meta.count) return false;
    if (savedMeta.hash !== meta.hash) return false;
    if (savedMeta.modelHash !== meta.modelHash) return false;

    index = new HierarchicalNSW(SPACE, meta.dim);
    index.readIndexSync(INDEX_FILE);
    return true;
  } catch {
    return false;
  }
}

function normalizeVector(vec) {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vec.length; i++) {
    vec[i] /= norm;
  }
  return vec;
}

function createInt64Tensor(data, dims) {
  const arr = new BigInt64Array(data.length);
  for (let i = 0; i < data.length; i++) {
    arr[i] = BigInt(data[i]);
  }
  return new ort.Tensor('int64', arr, dims);
}

function padToMax(ids, mask, typeIds) {
  const outIds = ids.slice(0, MAX_LEN);
  const outMask = mask.slice(0, MAX_LEN);
  const outType = (typeIds && typeIds.length ? typeIds : []).slice(0, MAX_LEN);

  while (outIds.length < MAX_LEN) outIds.push(padId);
  while (outMask.length < MAX_LEN) outMask.push(0);
  while (outType.length < MAX_LEN) outType.push(0);

  return { ids: outIds, mask: outMask, typeIds: outType };
}

function encodeBatch(texts) {
  const batchIds = [];
  const batchMask = [];
  const batchType = [];

  for (const text of texts) {
    const enc = tokenizer.encode(text, { add_special_tokens: true, return_token_type_ids: true });
    const padded = padToMax(enc.ids, enc.attention_mask, enc.token_type_ids || []);
    batchIds.push(...padded.ids);
    batchMask.push(...padded.mask);
    batchType.push(...padded.typeIds);
  }

  return {
    inputIds: batchIds,
    attentionMask: batchMask,
    tokenTypeIds: batchType
  };
}

async function embedBatch(texts) {
  const batchSize = texts.length;
  const encoded = encodeBatch(texts);

  const feeds = {
    input_ids: createInt64Tensor(encoded.inputIds, [batchSize, MAX_LEN]),
    attention_mask: createInt64Tensor(encoded.attentionMask, [batchSize, MAX_LEN]),
    token_type_ids: createInt64Tensor(encoded.tokenTypeIds, [batchSize, MAX_LEN])
  };

  const output = await session.run(feeds);
  const firstKey = Object.keys(output)[0];
  const tensor = output[firstKey];
  const [batch, seq, hidden] = tensor.dims;
  embedDim = hidden;

  const data = tensor.data;
  const vectors = [];

  for (let b = 0; b < batch; b++) {
    const vec = new Float32Array(hidden);
    let count = 0;
    for (let s = 0; s < seq; s++) {
      const maskVal = encoded.attentionMask[b * MAX_LEN + s];
      if (maskVal === 0) continue;
      const offset = (b * seq + s) * hidden;
      for (let h = 0; h < hidden; h++) {
        vec[h] += data[offset + h];
      }
      count++;
    }

    if (count > 0) {
      for (let h = 0; h < hidden; h++) {
        vec[h] /= count;
      }
    }

    vectors.push(normalizeVector(vec));
  }

  return vectors;
}

async function buildIndex(meta) {
  index = new HierarchicalNSW(SPACE, meta.dim);
  index.initIndex(meta.count, 16, 200, 100);

  const batchSize = 16;
  for (let i = 0; i < items.length; i += batchSize) {
    const batchItems = items.slice(i, i + batchSize);
    const texts = batchItems.map(formatText);
    const vectors = await embedBatch(texts);

    for (let j = 0; j < batchItems.length; j++) {
      index.addPoint(Array.from(vectors[j]), i + j);
    }
  }

  ensureDir(INDEX_DIR);
  index.writeIndexSync(INDEX_FILE);
  fs.writeFileSync(META_FILE, JSON.stringify(meta));
}

async function embedQuery(query) {
  const [vector] = await embedBatch([query]);
  return vector;
}

async function search(query, limit) {
  if (!ready || !index) return [];
  const qv = await embedQuery(query);
  const result = index.searchKnn(Array.from(qv), limit);
  const neighbors = result.neighbors || [];
  const distances = result.distances || [];

  const out = [];
  for (let i = 0; i < neighbors.length; i++) {
    const id = neighbors[i];
    if (id === undefined || id < 0 || id >= items.length) continue;
    out.push({
      score: distances[i] ?? 0,
      metadata: items[id]
    });
  }
  return out;
}

async function init() {
  if (!fs.existsSync(MODEL_PATH)) {
    throw new Error(`ONNX model not found at ${MODEL_PATH}`);
  }

  const tokenizerJson = JSON.parse(fs.readFileSync(TOKENIZER_JSON, 'utf-8'));
  const tokenizerConfig = JSON.parse(fs.readFileSync(TOKENIZER_CONFIG, 'utf-8'));
  tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);

  const padToken = tokenizerConfig.pad_token || '[PAD]';
  padId = tokenizer.token_to_id(padToken) ?? 0;

  session = await ort.InferenceSession.create(MODEL_PATH);

  items = loadItems();
  const modelHash = computeModelHash();
  const dummy = await embedBatch(['warmup']);
  const dim = embedDim || dummy[0].length;

  const meta = {
    dim,
    count: items.length,
    hash: computeDataHash(items),
    modelHash
  };

  const loaded = loadIndexIfValid(meta);
  if (!loaded) {
    buildIndex(meta);
  }

  ready = true;
  parentPort?.postMessage({ type: 'ready', total: items.length });
}

parentPort?.on('message', (msg) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'search') {
    (async () => {
      try {
        console.log('[worker] search:', msg.query);
        const data = await search(msg.query || '', msg.limit || 10);
        parentPort?.postMessage({
          type: 'response',
          requestId: msg.requestId,
          data
        });
      } catch (err) {
        parentPort?.postMessage({
          type: 'error',
          requestId: msg.requestId,
          error: err?.message || 'Search failed'
        });
      }
    })();
  }
});

init().catch((err) => {
  parentPort?.postMessage({
    type: 'error',
    requestId: null,
    error: err?.message || 'Worker init failed'
  });
});
