const assert = require('assert');
const { ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } = require('@zip.js/zip.js');
const XLSX = require('xlsx');
const { unwrapStatementBuffer } = require('../../src/services/statementFileUnwrapper');
const { normalizeCsvStatement } = require('../../src/services/bankCsvNormalizer');

async function runTests() {
  console.log('--- Running Statement File Unwrapper Test Suite ---');
  let passed = 0;

  const sampleCsv = 'Date,Description,Amount,Type\n2026-11-01,Swiggy Food,350,DEBIT\n2026-11-02,Salary,50000,CREDIT\n';
  const sampleCsvBuffer = Buffer.from(sampleCsv, 'utf8');

  // Test 1: Plain CSV passes straight through without password
  {
    const res = await unwrapStatementBuffer(sampleCsvBuffer, null, 'statement.csv');
    assert.strictEqual(res.wasEncrypted, false);
    const norm = normalizeCsvStatement(res.csvBuffer);
    assert.strictEqual(norm.normalizedCount, 2);
    console.log('✓ Test 1 Passed: Plain CSV processed without password');
    passed++;
  }

  // Test 2: Unencrypted ZIP containing CSV passes straight through without password
  {
    const writer = new ZipWriter(new Uint8ArrayWriter());
    await writer.add('bank_stmt.csv', new Uint8ArrayReader(new Uint8Array(sampleCsvBuffer)));
    const zipBuffer = Buffer.from(await writer.close());

    const res = await unwrapStatementBuffer(zipBuffer, null, 'bank_stmt.zip');
    assert.strictEqual(res.wasEncrypted, false);
    const norm = normalizeCsvStatement(res.csvBuffer);
    assert.strictEqual(norm.normalizedCount, 2);
    console.log('✓ Test 2 Passed: Unencrypted ZIP processed without password');
    passed++;
  }

  // Test 3: Password-protected ZIP -> PASSWORD_REQUIRED, INVALID_PASSWORD, and success
  {
    const writer = new ZipWriter(new Uint8ArrayWriter(), { password: 'MyBankPassword@123' });
    await writer.add('protected_stmt.csv', new Uint8ArrayReader(new Uint8Array(sampleCsvBuffer)));
    const zipBuffer = Buffer.from(await writer.close());

    let missingErr = null;
    try {
      await unwrapStatementBuffer(zipBuffer, null, 'protected.zip');
    } catch (e) {
      missingErr = e;
    }
    assert(missingErr && missingErr.code === 'PASSWORD_REQUIRED' && missingErr.statusCode === 422);

    let wrongErr = null;
    try {
      await unwrapStatementBuffer(zipBuffer, 'wrong_pass', 'protected.zip');
    } catch (e) {
      wrongErr = e;
    }
    assert(wrongErr && wrongErr.code === 'INVALID_PASSWORD' && wrongErr.statusCode === 422);

    const okRes = await unwrapStatementBuffer(zipBuffer, 'MyBankPassword@123', 'protected.zip');
    assert.strictEqual(okRes.wasEncrypted, true);
    const norm = normalizeCsvStatement(okRes.csvBuffer);
    assert.strictEqual(norm.normalizedCount, 2);
    console.log('✓ Test 3 Passed: Password-protected ZIP (prompt, wrong password, unlock)');
    passed++;
  }

  // Test 4: Unencrypted XLSX converted to CSV and normalized
  {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Date', 'Description', 'Amount', 'Type'],
      ['2026-11-05', 'Amazon Shopping', 1299, 'DEBIT'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Statement');
    const xlsxBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const res = await unwrapStatementBuffer(xlsxBuffer, null, 'statement.xlsx');
    assert.strictEqual(res.wasEncrypted, false);
    const norm = normalizeCsvStatement(res.csvBuffer);
    assert.strictEqual(norm.normalizedCount, 1);
    assert.strictEqual(norm.rows[0].amount, 1299);
    console.log('✓ Test 4 Passed: Excel (.xlsx) statement converted & normalized');
    passed++;
  }

  // Test 5: HTML table exported as .xls (common in Indian netbanking portals)
  {
    const htmlXls = Buffer.from(
      '<html><body><table>' +
      '<tr><th>Txn Date</th><th>Particulars</th><th>Debit (INR)</th><th>Credit (INR)</th><th>Balance</th></tr>' +
      '<tr><td>14/12/2026</td><td>Swiggy Order</td><td>420.00</td><td></td><td>9580.00</td></tr>' +
      '</table></body></html>',
      'utf8'
    );
    const res = await unwrapStatementBuffer(htmlXls, null, 'bank_statement.xls');
    assert.strictEqual(res.wasEncrypted, false);
    const norm = normalizeCsvStatement(res.csvBuffer);
    assert.strictEqual(norm.normalizedCount, 1);
    assert.strictEqual(norm.rows[0].amount, 420);
    assert.strictEqual(norm.rows[0].type, 'DEBIT');
    console.log('✓ Test 5 Passed: HTML-table .xls export converted & normalized');
    passed++;
  }

  console.log(`\nALL ${passed} STATEMENT UNWRAPPER TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
