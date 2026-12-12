const assert = require('assert');
const Utils = require('./utils');

const ok = Utils.parsePic3OnArgs(['-1001', '-1002', '123,@abc_def,self', 'ghi', 'chú']);
assert.deepStrictEqual(ok, {
  sourceGroupId: '-1001',
  destGroupId: '-1002',
  allowed: ['123', '@abc_def', 'self'],
  caption: 'ghi chú',
});
assert.ok(Utils.parsePic3OnArgs(['-1001', '-1002']).error);
assert.ok(Utils.parsePic3OnArgs(['abc', '-1002', '1']).error);
assert.ok(Utils.parsePic3OnArgs(['-1001', '-1001', '1']).error);
assert.ok(Utils.parsePic3OnArgs(['-1001', '-1001001'.replace('-1001001', '-1001'), '1']).error);
assert.ok(Utils.parsePic3OnArgs(['-1001', '-1002', 'x y']).error);
assert.ok(Utils.parsePic3OnArgs(['-1001', '-1002', '12a']).error);

assert.strictEqual(Utils.buildPic3Caption('', '', 1), '#1');
assert.strictEqual(Utils.buildPic3Caption('gốc', '', 2), 'gốc\n#2');
assert.strictEqual(Utils.buildPic3Caption('', 'riêng', 3), 'riêng\n#3');
assert.strictEqual(Utils.buildPic3Caption('gốc', 'riêng', 4), 'gốc\nriêng\n#4');
const long = Utils.buildPic3Caption('a'.repeat(2000), 'b', 12);
assert.ok(long.length <= 1024 && long.endsWith('\n#12'));

const settings = { pic3Settings: { '-1001234': [{ id: 'r1', enabled: true }] } };
assert.strictEqual(Utils.getPic3RulesForGroup(settings, '-1001234').length, 1);
assert.strictEqual(Utils.getPic3RulesForGroup(settings, '-100-1234'.replace('-100-', '-100')).length, 1);
assert.strictEqual(Utils.getPic3RulesForGroup(settings, '-999').length, 0);

assert.deepStrictEqual(Utils.parsePic3Ids('1,2,1,@ab_c').allowed, ['1', '2', '@ab_c']);
assert.ok(Utils.parsePic3Ids('').error);
assert.ok(Utils.parsePic3Ids('1,x y').error);

assert.strictEqual(Utils.getPicFwdRulesForGroup({ pic4Settings: { '-1001234': [{ id: 'r' }] } }, 'pic4Settings', '-1234').length, 1);
assert.strictEqual(Utils.getPicFwdRulesForGroup({ pic4Settings: {} }, 'pic4Settings', '-1').length, 0);
assert.strictEqual(typeof Utils.classifyVnTransferBillOpenAI, 'function');

console.log('pic3 tests OK');
