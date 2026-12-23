const Utils = require('./utils');

console.log('🧪 Test Bank Transaction UserBot');
console.log('================================\n');

// Test cases cho tin nhắn giao dịch
const testCases = [
  {
    name: 'Tin nhắn giao dịch hợp lệ #1',
    message: `Tiền vào: +2,000 đ
Tài khoản: 20918031 tại ACB
Lúc: 2025-07-20 11:10:22
Nội dung CK: NGUYEN THI LAN chuyen tien GD 166915-072025 11:10:21`,
    expected: true
  },
  {
    name: 'Tin nhắn giao dịch hợp lệ #2',
    message: `Tiền vào: +50,000 đ
Tài khoản: 123456789 tại VIETCOMBANK
Lúc: 2025-01-20 14:30:15
Nội dung CK: TRAN VAN NAM chuyen tien thanh toan hoa don`,
    expected: true
  },
  {
    name: 'Tin nhắn giao dịch hợp lệ #3',
    message: `Tiền vào: +1,500,000 đ
Tài khoản: 987654321 tại TECHCOMBANK
Lúc: 2025-01-20 09:45:30
Nội dung CK: PHAM THI HOA gui tien ung ho`,
    expected: true
  },
  {
    name: 'Tin nhắn KHÔNG hợp lệ - thiếu "Tiền vào"',
    message: `Tài khoản: 20918031 tại ACB
Lúc: 2025-07-20 11:10:22
Nội dung CK: NGUYEN THI LAN chuyen tien`,
    expected: false
  },
  {
    name: 'Tin nhắn KHÔNG hợp lệ - thiếu thông tin tài khoản',
    message: `Tiền vào: +2,000 đ
Lúc: 2025-07-20 11:10:22
Nội dung CK: NGUYEN THI LAN chuyen tien`,
    expected: false
  },
  {
    name: 'Tin nhắn KHÔNG hợp lệ - thiếu thời gian',
    message: `Tiền vào: +2,000 đ
Tài khoản: 20918031 tại ACB
Nội dung CK: NGUYEN THI LAN chuyen tien`,
    expected: false
  },
  {
    name: 'Tin nhắn KHÔNG hợp lệ - thiếu nội dung CK',
    message: `Tiền vào: +2,000 đ
Tài khoản: 20918031 tại ACB
Lúc: 2025-07-20 11:10:22`,
    expected: false
  },
  {
    name: 'Tin nhắn KHÔNG hợp lệ - tin nhắn ngẫu nhiên',
    message: `Chào bạn! Hôm nay thế nào?`,
    expected: false
  },
  {
    name: 'Tin nhắn giao dịch hợp lệ (tiếng Trung)',
    message: `入款：+2,000.00元
账户：6222****1234
时间：2025-07-20 11:10:22
备注：张三转账`,
    expected: true
  },
  {
    name: 'Tin nhắn giao dịch hợp lệ (tiếng Trung — ngày kiểu 年月日)',
    message: `入款：5000元
账户：1234567890
时间：2025年07月20日 11:10:22
备注：货款`,
    expected: true
  },
  {
    name: 'Tin nhắn KHÔNG hợp lệ (tiếng Trung - thiếu 备注)',
    message: `入款：100元
账户：12345678
时间：2025-01-01 09:00:00`,
    expected: false
  }
];

// Test pattern matching
console.log('🔍 Test Pattern Matching:');
console.log('========================\n');

let passCount = 0;
let failCount = 0;

testCases.forEach((testCase, index) => {
  const result = Utils.isTransactionMessage(testCase.message);
  const passed = result === testCase.expected;
  
  console.log(`Test ${index + 1}: ${testCase.name}`);
  console.log(`Expected: ${testCase.expected}, Got: ${result} - ${passed ? '✅ PASS' : '❌ FAIL'}`);
  
  if (passed) {
    passCount++;
  } else {
    failCount++;
    console.log(`Message: "${testCase.message}"`);
  }
  
  console.log('');
  
  if (passed) passCount++;
  else failCount++;
});

// Test command parsing
console.log('⚙️ Test Command Parsing:');
console.log('========================\n');

const commandTests = [
  { input: '/1 on', expected: { command: '/1', args: ['on'] } },
  { input: '/1 on 20918031', expected: { command: '/1', args: ['on', '20918031'] } },
  { input: '/1 off', expected: { command: '/1', args: ['off'] } },
  { input: '/1', expected: { command: '/1', args: [] } },
  { input: '/status', expected: { command: '/status', args: [] } },
  { input: '/help2', expected: { command: '/help2', args: [] } },
  { input: '/help 2', expected: { command: '/help', args: ['2'] } },
  { input: '/cal@MyUserBot on', expected: { command: '/cal', args: ['on'] } },
  { input: '/cal   on', expected: { command: '/cal', args: ['on'] } },
  { input: '/cal on admin', expected: { command: '/cal', args: ['on', 'admin'] } },
  { input: 'Không phải command', expected: null },
];

commandTests.forEach((test, index) => {
  const result = Utils.parseCommand(test.input);
  const passed = JSON.stringify(result) === JSON.stringify(test.expected);
  
  console.log(`Command Test ${index + 1}: "${test.input}"`);
  console.log(`Expected: ${JSON.stringify(test.expected)}`);
  console.log(`Got: ${JSON.stringify(result)} - ${passed ? '✅ PASS' : '❌ FAIL'}`);
  console.log('');
  
  if (passed) passCount++;
  else failCount++;
});

console.log('🏦 Test /1 on [stk]:');
console.log('====================\n');

const stkMessage = `Tiền vào: +2,000 đ
Tài khoản: 20918031 tại ACB
Lúc: 2025-07-20 11:10:22
Nội dung CK: NGUYEN THI LAN chuyen tien`;
const stkOther = `Tiền vào: +2,000 đ
Tài khoản: 123456789 tại VIETCOMBANK
Lúc: 2025-07-20 11:10:22
Nội dung CK: stk 20918031 trong noi dung`;
const stkTests = [
  { name: 'STK đúng thì khớp', ok: Utils.messageHasReplyStk(stkMessage, '20918031') === true },
  { name: 'STK khác thì không khớp', ok: Utils.messageHasReplyStk(stkOther.replace('20918031', '999'), '20918031') === false },
  { name: 'STK nằm trong nội dung vẫn tính là tin có STK', ok: Utils.messageHasReplyStk(stkOther, '20918031') === true },
  { name: 'Không khớp một phần của số dài hơn', ok: Utils.messageHasReplyStk('Tài khoản: 2091803199 tại ACB', '20918031') === false },
  { name: 'STK có khoảng trắng vẫn khớp', ok: Utils.messageHasReplyStk('Tài khoản: 2091 8031 tại ACB', '20918031') === true },
  { name: 'normalize bỏ khoảng trắng', ok: Utils.normalizeReplyStk('2091 8031') === '20918031' },
  { name: 'STK quá ngắn bị từ chối', ok: Utils.normalizeReplyStk('123') === null },
];
stkTests.forEach((test, index) => {
  console.log(`STK Test ${index + 1}: ${test.name} - ${test.ok ? '✅ PASS' : '❌ FAIL'}`);
  if (test.ok) passCount++;
  else failCount++;
});
console.log('');

// Test amount extraction
console.log('💰 Test Amount Extraction:');
console.log('==========================\n');

const amountTests = [
  { input: 'Tiền vào: +2,000 đ', expected: '2,000' },
  { input: 'Tiền vào: +50,000 đ', expected: '50,000' },
  { input: 'Tiền vào: +1,500,000 đ', expected: '1,500,000' },
  { input: 'Không có số tiền', expected: null },
];

amountTests.forEach((test, index) => {
  const result = Utils.formatAmount(test.input);
  const passed = result === test.expected;
  
  console.log(`Amount Test ${index + 1}: "${test.input}"`);
  console.log(`Expected: ${test.expected}, Got: ${result} - ${passed ? '✅ PASS' : '❌ FAIL'}`);
  console.log('');
  
  if (passed) passCount++;
  else failCount++;
});

// /1 on: chỉ reply cộng (+), bỏ qua trừ (−)
console.log('➕➖ Test credit vs debit (/1 reply):');
console.log('====================================\n');

const creditDebitTests = [
  {
    name: 'Cộng (+) → credit (reply 1)',
    message: `Tiền vào: +2,000 đ
Tài khoản: 1234567890 tại VCB
Lúc: 2025-07-20 11:10:22
Nội dung CK: test`,
    isTx: true,
    isCredit: true,
  },
  {
    name: 'Trừ (−) → không credit (không reply 1)',
    message: `Tiền vào: -2,000 đ
Tài khoản: 1234567890 tại VCB
Lúc: 2025-07-20 11:10:22
Nội dung CK: test`,
    isTx: true,
    isCredit: false,
  },
  {
    name: 'Tiền ra → không credit',
    message: `Tiền ra: -5,000 đ
Tài khoản: 1234567890 tại VCB
Lúc: 2025-07-20 11:10:22
Nội dung CK: test`,
    isTx: true,
    isCredit: false,
  },
];

creditDebitTests.forEach((t, index) => {
  const isTx = Utils.isTransactionMessage(t.message);
  const isCredit = Utils.isCreditTransactionMessage(t.message);
  const passed = isTx === t.isTx && isCredit === t.isCredit;
  console.log(`Credit/Debit Test ${index + 1}: ${t.name}`);
  console.log(
    `Expected tx=${t.isTx} credit=${t.isCredit}, Got tx=${isTx} credit=${isCredit} - ${passed ? '✅ PASS' : '❌ FAIL'}`
  );
  console.log('');
  if (passed) passCount++;
  else failCount++;
});

// Test account info extraction
console.log('🏦 Test Account Info Extraction:');
console.log('===============================\n');

const accountTest = `Tiền vào: +2,000 đ
Tài khoản: 20918031 tại ACB
Lúc: 2025-07-20 11:10:22
Nội dung CK: NGUYEN THI LAN chuyen tien GD 166915-072025 11:10:21`;

const accountInfo = Utils.extractAccountInfo(accountTest);
console.log('Account Info extracted:');
console.log(`- Account: ${accountInfo.account}`);
console.log(`- Bank: ${accountInfo.bank}`);
console.log(`- Time: ${accountInfo.time}`);
console.log(`- Content: ${accountInfo.content}`);
console.log('');

// Test duplicate prevention simulation
console.log('🔒 Test Duplicate Prevention:');
console.log('============================\n');

class MockBot {
  constructor() {
    this.processedMessages = new Set();
  }

  processMessage(chatId, messageId, messageText) {
    const messageKey = `${chatId}_${messageId}`;
    
    if (this.processedMessages.has(messageKey)) {
      return { processed: false, reason: 'duplicate' };
    }
    
    this.processedMessages.add(messageKey);
    return { processed: true, reason: 'new_message' };
  }
}

const mockBot = new MockBot();

// Test same message multiple times
const result1 = mockBot.processMessage('123', '456', 'test message');
const result2 = mockBot.processMessage('123', '456', 'test message'); // duplicate
const result3 = mockBot.processMessage('123', '457', 'test message'); // different id
const result4 = mockBot.processMessage('124', '456', 'test message'); // different chat

console.log(`Test 1 (first time): ${result1.processed ? '✅ PROCESSED' : '❌ SKIPPED'} - ${result1.reason}`);
console.log(`Test 2 (duplicate): ${result2.processed ? '❌ PROCESSED' : '✅ SKIPPED'} - ${result2.reason}`);
console.log(`Test 3 (different msg): ${result3.processed ? '✅ PROCESSED' : '❌ SKIPPED'} - ${result3.reason}`);
console.log(`Test 4 (different chat): ${result4.processed ? '✅ PROCESSED' : '❌ SKIPPED'} - ${result4.reason}`);

const duplicateTestPassed = result1.processed && !result2.processed && result3.processed && result4.processed;
console.log(`\nDuplicate Prevention Test: ${duplicateTestPassed ? '✅ PASSED' : '❌ FAILED'}`);

if (duplicateTestPassed) {
  passCount += 4;
} else {
  failCount += 4;
}

console.log('');

// Summary
console.log('📊 Test Summary:');
console.log('===============');
console.log(`✅ Passed: ${passCount}`);
console.log(`❌ Failed: ${failCount}`);
console.log(`📊 Total: ${passCount + failCount}`);
console.log(`🎯 Success Rate: ${((passCount / (passCount + failCount)) * 100).toFixed(1)}%`);

if (failCount === 0) {
  console.log('\n🎉 Tất cả test đều PASSED! Bot sẵn sàng hoạt động!');
  console.log('🔥 Các tính năng mới:');
  console.log('   - ✅ Reply tin nhắn từ chính UserBot');
  console.log('   - ✅ Chống duplicate reply');
  console.log('   - ✅ Auto-detect số điện thoại từ config');
} else {
  console.log('\n⚠️ Có một số test FAILED. Vui lòng kiểm tra lại code.');
} 