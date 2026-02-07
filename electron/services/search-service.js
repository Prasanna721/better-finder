import { Worker } from 'worker_threads';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class SearchService {
  constructor(options = {}) {
    this.worker = null;
    this.pending = new Map();
    this.nextId = 1;
    this.readyPromise = null;
    this.resolveReady = null;
    this.rejectReady = null;
    this.total = 0;
    this.isReady = false;
    this.onReady = options.onReady || null;
  }

  async init() {
    const workerPath = path.join(__dirname, 'search-worker.js');
    this.worker = new Worker(workerPath, { type: 'module' });

    this.readyPromise = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });

    this.worker.on('message', (msg) => {
      if (!msg || !msg.type) return;

      if (msg.type === 'ready') {
        this.total = msg.total || 0;
        this.isReady = true;
        this.resolveReady?.(msg);
        if (this.onReady) this.onReady(msg);
        console.log(`[main] search worker ready: ${this.total} items`);
        return;
      }

      if (msg.type === 'response') {
        const pending = this.pending.get(msg.requestId);
        if (pending) {
          this.pending.delete(msg.requestId);
          pending.resolve(msg.data);
        }
        return;
      }

      if (msg.type === 'error') {
        const pending = this.pending.get(msg.requestId);
        if (pending) {
          this.pending.delete(msg.requestId);
          pending.reject(new Error(msg.error || 'Search worker error'));
        } else {
          if (!this.isReady) {
            this.rejectReady?.(new Error(msg.error || 'Search worker failed to initialize'));
          } else {
            console.error('Search worker error:', msg.error);
          }
        }
      }
    });

    this.worker.on('error', (err) => {
      this.rejectReady?.(err);
      console.error('Search worker crashed:', err);
    });

    this.worker.on('exit', (code) => {
      if (code !== 0) {
        const err = new Error(`Search worker exited with code ${code}`);
        this.rejectReady?.(err);
        console.error(err);
      }
    });

    return this.readyPromise;
  }

  async search(query, limit = 10) {
    await this.readyPromise;
    if (!query || !query.trim()) return [];
    return this._call('search', { query, limit });
  }

  async getStatus() {
    await this.readyPromise;
    return {
      total: this.total,
      indexed: this.total,
      isIndexing: false,
      cacheSize: this.total
    };
  }

  dispose() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending.clear();
  }

  _call(type, payload) {
    const requestId = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.worker.postMessage({ type, requestId, ...payload });
    });
  }
}
