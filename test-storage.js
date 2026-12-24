const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-test-'));
process.env.PIC_LINKS_FILE = path.join(tmp, 'pic-links.json');
const settingsFile = path.join(tmp, 'settings.json');

const config = require('./config');
config.settingsFile = settingsFile;
const Storage = require('./storage');
const Utils = require('./utils');

assert(Utils.picLinksFile().startsWith(os.tmpdir()), 'không được dùng file thật');

function fakeDb() {
  const cols = new Map();
  const db = {
    cols,
    fail: false,
    writes: 0,
    collection(name) {
      if (!cols.has(name)) cols.set(name, new Map());
      const docs = cols.get(name);
      return {
        async findOne({ _id }) {
          return docs.get(_id) || null;
        },
        find() {
          return { toArray: async () => [...docs.values()].map((d) => JSON.parse(JSON.stringify(d))) };
        },
        async bulkWrite(ops) {
          if (db.fail) throw new Error('mongodb+srv://u:secret@host down');
          for (const op of ops) {
            db.writes++;
            if (op.replaceOne) docs.set(op.replaceOne.filter._id, { ...op.replaceOne.replacement });
            if (op.deleteOne) docs.delete(op.deleteOne.filter._id);
          }
        },
      };
    },
  };
  return db;
}

const files = { settings: settingsFile, 'pic-links': process.env.PIC_LINKS_FILE };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // 1. Không cấu hình: chạy bằng file, không lỗi
  config.mongoUri = '';
  config.mongoDb = '';
  assert.strictEqual(await Storage.init(files), false);
  Utils.saveSettings({ a: 1 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), { a: 1 });
  assert.strictEqual(Storage.status().enabled, false);

  // 2. Có URI nhưng thiếu DB: từ chối
  config.mongoUri = 'mongodb+srv://u:p@host/';
  assert.strictEqual(await Storage.init(files), false);
  assert(/MONGODB_DB/.test(Storage.status().reason));
  config.mongoUri = '';

  // 3. Mongo trống: đẩy file hiện có lên, mỗi khóa/liên kết là một document
  const db = fakeDb();
  fs.writeFileSync(settingsFile, JSON.stringify({ calEnabled: true, groupSettings: { '-100': { replyEnabled: true } } }));
  fs.writeFileSync(files['pic-links'], JSON.stringify([{ id: 1, info: { amount: 5 } }, { id: 2 }]));
  assert.strictEqual(await Storage.init(files, { db }), true);
  const sdocs = db.cols.get('settings');
  assert.deepStrictEqual([...sdocs.keys()].sort(), ['calEnabled', 'groupSettings']);
  const gdocs = db.cols.get('groups');
  assert.deepStrictEqual(gdocs.get('-100').groupSettings, { replyEnabled: true }, 'mỗi nhóm một document');
  assert.strictEqual(sdocs.get('calEnabled').value, true);
  const ldocs = db.cols.get('pic_links');
  assert.deepStrictEqual([...ldocs.keys()].sort(), ['1', '2']);
  assert.strictEqual(ldocs.get('1').info.amount, 5);
  assert(!db.cols.has('kv') || db.cols.get('kv').size === 0);

  // 4. Gộp ghi (debounce) và chỉ ghi document thay đổi
  db.writes = 0;
  const cur = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  for (let i = 0; i < 20; i++) {
    cur.groupSettings['-100'].n = i;
    Utils.saveSettings(cur);
  }
  assert.strictEqual(db.writes, 0, 'chưa ghi ngay');
  await sleep(1300);
  assert.strictEqual(db.writes, 1, 'chỉ nhóm -100 đổi');
  assert.strictEqual(gdocs.get('-100').groupSettings.n, 19);
  delete cur.calEnabled;
  Utils.saveSettings(cur);
  await Storage.flush();
  assert(!sdocs.has('calEnabled'), 'khóa bị xóa thì xóa document');
  Utils.savePicLinks([{ id: 2 }, { id: 3, qrDecoded: true }]);
  await Storage.flush();
  assert.deepStrictEqual([...ldocs.keys()].sort(), ['2', '3']);

  // 5. Mongo có dữ liệu, file mất/cũ: nạp từ Mongo về file, giữ đúng thứ tự pic-links
  fs.unlinkSync(settingsFile);
  fs.writeFileSync(files['pic-links'], '[]');
  const old = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(files['pic-links'], old, old);
  assert.strictEqual(await Storage.init(files, { db }), true);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).groupSettings['-100'].n, 19);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(files['pic-links'], 'utf8')), [{ id: 2 }, { id: 3, qrDecoded: true }]);

  // 6. File mới hơn Mongo rất nhiều (Mongo từng lỗi): giữ file
  const age = (d, ms = 3600 * 1000) => {
    for (const name of ['settings', 'groups']) for (const x of d.cols.get(name).values()) x.updatedAt = new Date(Date.now() - ms);
  };
  age(db);
  const offline = { offline: true, groupSettings: { '-100': { n: 20 } } };
  fs.writeFileSync(settingsFile, JSON.stringify(offline));
  assert.strictEqual(await Storage.init(files, { db }), true);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), offline);
  assert.deepStrictEqual([...sdocs.keys()].sort(), ['groupSettings', 'offline']);
  assert.strictEqual(gdocs.get('-100').groupSettings.n, 20);

  // 7. Di chuyển từ bản JSON cũ (collection kv)
  const db2 = fakeDb();
  db2.collection('kv');
  db2.cols.get('kv').set('settings', { _id: 'settings', json: JSON.stringify({ adminUsers: [1, 2] }), updatedAt: new Date() });
  fs.unlinkSync(settingsFile);
  assert.strictEqual(await Storage.init(files, { db: db2 }), true);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), { adminUsers: [1, 2] });
  assert.deepStrictEqual(db2.cols.get('settings').get('adminUsers').value, [1, 2]);

  // 8. Mongo lỗi khi ghi: file vẫn ghi, không ném lỗi, URI không lộ, thử lại được
  db2.fail = true;
  const logs = [];
  const origLog = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  assert.strictEqual(Utils.saveSettings({ down: 1 }), true);
  await Storage.flush();
  console.log = origLog;
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), { down: 1 });
  assert(Storage.status().lastError && !/secret/.test(Storage.status().lastError));
  assert(!logs.join('\n').includes('secret'));
  assert.strictEqual(Storage.status().pending, 1);
  db2.fail = false;
  await Storage.flush();
  assert.deepStrictEqual([...db2.cols.get('settings').keys()], ['down']);
  assert.strictEqual(Storage.status().pending, 0);
  if (Storage.retryTimer) clearTimeout(Storage.retryTimer);

  // 9. Cài đặt nhóm: nâng cấp từ bản gộp chung, khởi động lại phải y nguyên
  const real = {
    adminUsers: ['1', '2'],
    calEnabled: true,
    groupSettings: { '-1': { replyEnabled: true, replyStk: '99' }, '-2': { replyEnabled: false } },
    pic2Settings: { '-1': [{ id: 'a', enabled: true }] },
    pic3Settings: {},
    pic5Settings: { '-1': [{ id: 'b', enabled: true, destGroupId: '-2', counter: 7 }] },
    forwardRules: [
      { sourceGroupId: '-1', destGroupId: '-2', trigger: '1' },
      { sourceGroupId: '-3', destGroupId: '-1', trigger: '2' },
      { sourceGroupId: '-1', destGroupId: '-3', trigger: '3' },
      { destGroupId: '-4', trigger: 'rule cũ thiếu nhóm nguồn' },
    ],
    forward2Rules: [{ destGroupId: '-2', trigger: 'x' }],
  };
  const read = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  const quiet = async (fn) => {
    const seen = [];
    console.log = (...a) => seen.push(a.join(' '));
    try { await fn(); } finally { console.log = origLog; }
    return seen.join('\n');
  };
  const db3 = fakeDb();
  db3.collection('settings');
  for (const [k, value] of Object.entries(real)) db3.cols.get('settings').set(k, { _id: k, value, updatedAt: new Date() });
  fs.unlinkSync(settingsFile);
  await Storage.init(files, { db: db3 });
  assert.deepStrictEqual(read(), real);
  const g3 = db3.cols.get('groups');
  assert.deepStrictEqual([...g3.keys()].sort(), ['-1', '-2', '-3']);
  assert.strictEqual(g3.get('-1').pic5Settings[0].counter, 7);
  assert.strictEqual(g3.get('-1').forwardRules.length, 2);
  assert.deepStrictEqual(db3.cols.get('settings').get('groupSettings').value, {});
  fs.unlinkSync(settingsFile);
  db3.writes = 0;
  await Storage.init(files, { db: db3 });
  assert.deepStrictEqual(read(), real, 'mất file vẫn khôi phục đủ, đúng thứ tự rule');
  assert.strictEqual(db3.writes, 0, 'khởi động lại không ghi gì');

  // Đổi một nhóm chỉ ghi document của nhóm đó; tắt hết thì document mất
  const live = read();
  live.pic5Settings['-1'][0].counter = 8;
  Utils.saveSettings(live);
  await Storage.flush();
  assert.strictEqual(db3.writes, 1);
  live.forwardRules.splice(1, 1);
  Utils.saveSettings(live);
  await Storage.flush();
  assert(!g3.has('-3'));

  // Bot bị tắt ngang trước khi kịp đẩy lên: thay đổi cuối trong file không bị mất
  await sleep(20);
  live.groupSettings['-2'].replyEnabled = true;
  Utils.saveSettings(live);
  Storage.pending.clear();
  await Storage.init(files, { db: db3 });
  assert.strictEqual(read().groupSettings['-2'].replyEnabled, true);
  assert.strictEqual(g3.get('-2').groupSettings.replyEnabled, true);

  // File bị ghi đè bằng dữ liệu test/mặc định: giữ MongoDB, cất file lạ
  const good = read();
  for (const bad of [{ pic3Settings: { '-1001': [] } }, { ...config.defaultSettings }, { adminUsers: ['1'], groupSettings: { '-9': {} } }]) {
    age(db3);
    fs.writeFileSync(settingsFile, JSON.stringify(bad));
    const out = await quiet(() => Storage.init(files, { db: db3 }));
    assert(/🛡️ settings/.test(out), out);
    assert.deepStrictEqual(read(), good);
    assert.deepStrictEqual(db3.cols.get('settings').get('adminUsers').value, ['1', '2']);
  }
  assert.strictEqual(fs.readdirSync(tmp).filter((f) => f.includes('.rejected-')).length, 3);

  // Nâng cấp đứt giữa chừng: `groups` đã ghi nhưng `settings` còn bản gộp
  const db4 = fakeDb();
  db4.collection('settings');
  db4.collection('groups');
  for (const [k, value] of Object.entries(real)) db4.cols.get('settings').set(k, { _id: k, value, updatedAt: new Date() });
  db4.cols.get('groups').set('-1', { _id: '-1', groupSettings: { replyEnabled: false }, forwardRules: [{ order: 0, rule: real.forwardRules[0] }], updatedAt: new Date() });
  fs.unlinkSync(settingsFile);
  await Storage.init(files, { db: db4 });
  assert.deepStrictEqual(read(), real);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('storage tests OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
