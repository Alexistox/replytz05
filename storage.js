const fs = require('fs');
const crypto = require('crypto');
const config = require('./config');

const LEGACY_COLLECTION = 'kv';
const DEBOUNCE_MS = 1000;
const RETRY_MS = 30000;
const GROUPS_COLLECTION = 'groups';

// Cài đặt theo nhóm: mỗi nhóm là một document trong collection `groups`, gom mọi lệnh đang bật của nhóm đó.
const GROUP_MAPS = [
  'groupSettings',
  'pic2Settings',
  'pic3Settings',
  'pic4Settings',
  'pic5Settings',
  'pic5QrRemarksByGroup',
  'mirrorTriggers',
  'picFwdPins',
];
// Danh sách rule: nhóm sở hữu rule nằm trong một trường của rule
const GROUP_LISTS = { forwardRules: 'sourceGroupId', forward2Rules: 'destGroupId' };

// Mỗi key: collection riêng, mỗi mục là một document (xem được như bảng trong Compass/Atlas)
const KEYS = {
  settings: { collection: 'settings', extra: [GROUPS_COLLECTION], toEntries: settingsToEntries, fromEntries: settingsFromEntries, lossReason: settingsLossReason },
  'pic-links': { collection: 'pic_links', toEntries: linksToEntries, fromEntries: linksFromEntries },
};

function log(msg) {
  console.log(`[${new Date().toLocaleString('vi-VN')}] ${msg}`);
}

function describeError(err) {
  return String(err?.message || err).replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, 'mongodb://***');
}

function hashOf(value) {
  return crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex');
}

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// settings.json -> cài đặt chung: mỗi khóa một document {_id, value} trong `settings`;
// cài đặt theo nhóm: mỗi nhóm một document {_id: groupId, pic5Settings, forwardRules...} trong `groups`.
// Khóa đã tách vẫn giữ một document {split: 'groups'} trong `settings`, phần không gắn được với nhóm nào nằm ở value.
function settingsToEntries(obj) {
  const out = [];
  const groups = new Map();
  const groupDoc = (id) => {
    if (!groups.has(id)) groups.set(id, { _id: id });
    return groups.get(id);
  };
  for (const k of Object.keys(obj || {})) {
    const v = obj[k];
    if (GROUP_MAPS.includes(k) && isPlainObject(v)) {
      for (const [gid, item] of Object.entries(v)) groupDoc(gid)[k] = item === undefined ? null : item;
      out.push({ _id: k, value: {}, split: GROUPS_COLLECTION });
    } else if (GROUP_LISTS[k] && Array.isArray(v)) {
      const rest = [];
      v.forEach((rule, order) => {
        const gid = rule && rule[GROUP_LISTS[k]];
        if (!gid) {
          rest.push({ order, rule });
          return;
        }
        const doc = groupDoc(String(gid));
        (doc[k] = doc[k] || []).push({ order, rule });
      });
      out.push({ _id: k, value: rest, split: GROUPS_COLLECTION });
    } else {
      out.push({ _id: k, value: v === undefined ? null : v });
    }
  }
  return [...[...groups.values()].map((d) => ({ col: GROUPS_COLLECTION, doc: d })), ...out];
}

function settingsFromEntries(docs, extra = {}) {
  const out = {};
  const lists = {};
  const split = new Set(docs.filter((d) => d.split).map((d) => d._id));
  for (const d of docs) {
    if (d.split && GROUP_LISTS[d._id]) lists[d._id] = [...(d.value || [])];
    else out[d._id] = d.split ? { ...d.value } : d.value;
  }
  for (const g of extra[GROUPS_COLLECTION] || []) {
    for (const k of GROUP_MAPS) {
      // Khóa chưa tách trong `settings` (nâng cấp dở dang) thì dùng bản gộp ở đó
      if (g[k] === undefined || !split.has(k)) continue;
      out[k][g._id] = g[k];
    }
    for (const k of Object.keys(GROUP_LISTS)) {
      if (g[k] && lists[k]) lists[k].push(...g[k]);
    }
  }
  for (const [k, items] of Object.entries(lists)) {
    out[k] = items.sort((a, b) => a.order - b.order).map((x) => x.rule);
  }
  return out;
}

function settingsGroupIds(obj) {
  const ids = new Set();
  for (const k of GROUP_MAPS) if (isPlainObject(obj?.[k])) Object.keys(obj[k]).forEach((id) => ids.add(id));
  for (const [k, field] of Object.entries(GROUP_LISTS)) {
    if (Array.isArray(obj?.[k])) obj[k].forEach((r) => r && r[field] && ids.add(String(r[field])));
  }
  return ids;
}

// File bị ghi đè bằng dữ liệu test hoặc mặc định: mất hết admin hoặc mất quá nửa số nhóm so với MongoDB
function settingsLossReason(fileValue, mongoValue) {
  if (!isPlainObject(fileValue)) return 'sai định dạng';
  const admins = (v) => (Array.isArray(v?.adminUsers) ? v.adminUsers.length : 0);
  if (admins(mongoValue) > 0 && admins(fileValue) === 0) return 'không còn admin nào';
  const before = settingsGroupIds(mongoValue);
  const after = settingsGroupIds(fileValue);
  const lost = [...before].filter((id) => !after.has(id)).length;
  return lost * 2 > before.size ? `mất ${lost}/${before.size} nhóm` : null;
}

// pic-links.json -> mỗi liên kết QR/bill là một document (giữ nguyên các trường của bản ghi)
function linksToEntries(list) {
  const arr = Array.isArray(list) ? list : [];
  const ids = arr.map((r) => (r && r.id !== undefined && r.id !== null ? String(r.id) : null));
  const unique = ids.every((v) => v !== null) && new Set(ids).size === ids.length;
  return arr.map((r, i) => ({ ...r, _id: unique ? ids[i] : `i${i}`, _order: i }));
}

function linksFromEntries(docs) {
  return [...docs]
    .sort((a, b) => (a._order || 0) - (b._order || 0))
    .map((d) => {
      const { _id, _order, updatedAt, ...rest } = d;
      return rest;
    });
}

class MongoStorage {
  constructor() {
    this.reset();
  }

  reset() {
    this.client = null;
    this.db = null;
    this.enabled = false;
    this.files = {};
    this.pending = new Map();
    this.synced = new Map(); // key -> Map(_id -> hash)
    this.timer = null;
    this.retryTimer = null;
    this.saving = null;
    this.lastSyncAt = null;
    this.lastError = null;
    this.reason = 'chưa cấu hình MONGODB_URI';
  }

  // files: { settings: '/path/settings.json', 'pic-links': '/path/pic-links.json' }
  async init(files, { db } = {}) {
    if (this.client) await this.client.close().catch(() => {});
    this.reset();
    this.files = files || {};

    if (!db) {
      if (!config.mongoUri) return this.disable('chưa đặt MONGODB_URI');
      if (!config.mongoDb) {
        return this.disable('có MONGODB_URI nhưng thiếu MONGODB_DB (không dùng DB mặc định để tránh ghi nhầm)');
      }
    }

    try {
      if (db) {
        this.db = db;
      } else {
        const { MongoClient } = require('mongodb');
        this.client = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
        await this.client.connect();
        this.db = this.client.db(config.mongoDb);
      }
      for (const key of Object.keys(this.files)) {
        if (KEYS[key]) await this.syncKey(key);
      }
      this.enabled = true;
      this.reason = '';
      log(`🍃 MongoDB đã kết nối (db: ${config.mongoDb || 'test-fake'})`);
    } catch (err) {
      this.lastError = describeError(err);
      this.enabled = false;
      this.db = null;
      this.reason = `lỗi kết nối: ${this.lastError}`;
      log(`⚠️ MongoDB không dùng được, chạy bằng file: ${this.lastError}`);
      if (this.client) this.client.close().catch(() => {});
      this.client = null;
    }
    return this.enabled;
  }

  disable(reason) {
    this.reason = reason;
    if (config.mongoUri || config.mongoDb) log(`⚠️ MongoDB tắt: ${reason}`);
    return false;
  }

  async syncKey(key) {
    const file = this.files[key];
    const def = KEYS[key];
    const docs = await this.db.collection(def.collection).find({}).toArray();
    const extra = {};
    for (const name of def.extra || []) extra[name] = await this.db.collection(name).find({}).toArray();
    const allDocs = [[def.collection, docs], ...Object.entries(extra)].flatMap(([col, list]) => list.map((doc) => ({ col, doc })));

    let fileMtime = 0;
    let fileValue;
    try {
      if (fs.existsSync(file)) {
        fileMtime = fs.statSync(file).mtimeMs;
        fileValue = JSON.parse(fs.readFileSync(file, 'utf8'));
      }
    } catch (_) {
      fileValue = undefined;
    }

    let mongoValue;
    let mongoTime = 0;
    if (docs.length > 0) {
      mongoValue = def.fromEntries(docs, extra);
      for (const { doc: d } of allDocs) {
        const t = d.updatedAt ? new Date(d.updatedAt).getTime() : 0;
        if (t > mongoTime) mongoTime = t;
      }
    } else {
      // Dữ liệu cũ dạng một chuỗi JSON trong collection kv (bản trước)
      const legacy = await this.db.collection(LEGACY_COLLECTION).findOne({ _id: key });
      if (legacy && typeof legacy.json === 'string') {
        try {
          mongoValue = JSON.parse(legacy.json);
          mongoTime = legacy.updatedAt ? new Date(legacy.updatedAt).getTime() : 0;
          log(`🍃 ${key}: chuyển từ bản JSON cũ (kv) sang bảng ${def.collection}`);
        } catch (_) {
          mongoValue = undefined;
        }
      }
    }

    this.synced.set(
      key,
      new Map(allDocs.map(({ col, doc }) => [`${col}/${doc._id}`, { hash: this.entryHash(key, doc), id: doc._id, col }]))
    );

    // MongoDB luôn được ghi sau file, nên file mới hơn nghĩa là còn thay đổi chưa kịp đẩy lên (bot bị tắt ngang, Mongo lỗi).
    let fileNewer = fileValue !== undefined && fileMtime > mongoTime;
    if (fileNewer && mongoValue !== undefined && def.lossReason) {
      const reason = def.lossReason(fileValue, mongoValue);
      if (reason) {
        const aside = `${file}.rejected-${Date.now()}`;
        fs.copyFileSync(file, aside);
        log(`🛡️ ${key}: file local bất thường (${reason}), giữ cài đặt trên MongoDB. Bản file cất ở ${aside}`);
        fileNewer = false;
      }
    }
    if (mongoValue !== undefined && !fileNewer) {
      this.writeFile(file, key, mongoValue);
      if (mongoTime > 0) fs.utimesSync(file, new Date(mongoTime), new Date(mongoTime));
      // Bản cũ (kv, hoặc cài đặt nhóm còn gộp chung) được chuyển sang cấu trúc hiện tại; giống nhau thì không ghi gì
      await this.writeEntries(key, mongoValue);
      log(`🍃 Nạp ${key} từ MongoDB`);
      return;
    }
    if (mongoValue !== undefined) {
      log(`🍃 ${key}: file local mới hơn MongoDB, giữ file và đồng bộ lên Mongo`);
    }
    if (fileValue !== undefined) {
      await this.writeEntries(key, fileValue);
      log(`🍃 Đã đẩy ${key} từ file lên MongoDB`);
    }
  }

  entryHash(key, entry) {
    const { updatedAt, ...rest } = entry;
    return hashOf(Object.keys(rest).sort().map((k) => [k, rest[k]]));
  }

  writeFile(file, key, value) {
    const text = key === 'settings' ? JSON.stringify(value, null, 2) : JSON.stringify(value);
    fs.writeFileSync(file, text);
  }

  // Chỉ ghi các document thay đổi và xóa các document không còn
  async writeEntries(key, value) {
    const entries = KEYS[key].toEntries(value);
    const synced = this.synced.get(key) || new Map();
    const next = new Map();
    const now = new Date();
    const main = KEYS[key].collection;
    const upserts = new Map(); // collection -> ops
    const deletes = new Map();
    const add = (map, col, op) => map.set(col, [...(map.get(col) || []), op]);
    for (const item of entries) {
      const { col, doc } = item.col && item.doc ? item : { col: main, doc: item };
      const id = `${col}/${doc._id}`;
      const h = this.entryHash(key, doc);
      next.set(id, { hash: h, id: doc._id, col });
      if (synced.get(id)?.hash !== h) {
        add(upserts, col, { replaceOne: { filter: { _id: doc._id }, replacement: { ...doc, updatedAt: now }, upsert: true } });
      }
    }
    for (const [id, old] of synced) {
      if (!next.has(id)) add(deletes, old.col, { deleteOne: { filter: { _id: old.id } } });
    }
    // Ghi `groups` trước `settings`, xóa sau cùng: đứt giữa chừng vẫn không mất cài đặt nhóm
    const order = (map) => [...map].sort(([a], [b]) => (a === main) - (b === main));
    for (const [col, ops] of [...order(upserts), ...order(deletes)]) {
      await this.db.collection(col).bulkWrite(ops, { ordered: false });
    }
    this.synced.set(key, next);
    this.lastSyncAt = Date.now();
    this.lastError = null;
  }

  // Gọi sau khi đã ghi file; gộp các lần ghi liên tiếp, chỉ gửi bản mới nhất.
  scheduleSave(key, data) {
    if (!this.enabled || !KEYS[key]) return;
    try {
      this.pending.set(key, JSON.stringify(data));
    } catch (_) {
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch(() => {});
    }, DEBOUNCE_MS);
    this.timer.unref?.();
  }

  async flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.saving) {
      await this.saving.catch(() => {});
    }
    if (!this.enabled || this.pending.size === 0) return;
    const batch = new Map(this.pending);
    this.pending.clear();
    this.saving = (async () => {
      for (const [key, json] of batch) {
        try {
          await this.writeEntries(key, JSON.parse(json));
        } catch (err) {
          this.lastError = describeError(err);
          log(`⚠️ MongoDB ghi ${key} lỗi (giữ file, thử lại sau): ${this.lastError}`);
          if (!this.pending.has(key)) this.pending.set(key, json);
          this.armRetry();
        }
      }
    })();
    try {
      await this.saving;
    } finally {
      this.saving = null;
    }
  }

  armRetry() {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.flush().catch(() => {});
    }, RETRY_MS);
    this.retryTimer.unref?.();
  }

  async close() {
    await this.flush().catch(() => {});
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.client) await this.client.close().catch(() => {});
  }

  status() {
    return {
      enabled: this.enabled,
      db: this.enabled ? config.mongoDb : null,
      pending: this.pending.size,
      lastSyncAt: this.lastSyncAt ? new Date(this.lastSyncAt).toISOString() : null,
      lastError: this.lastError,
      reason: this.enabled ? null : this.reason,
    };
  }
}

module.exports = new MongoStorage();
