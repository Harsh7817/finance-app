const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { normalizeCsvStatement } = require('../../src/services/bankCsvNormalizer');

function runTests() {
  console.log('--- Running Bank CSV Normalizer Test Suite ---');
  let passCount = 0;

  // Test 1: PNB One Official Statement
  {
    const pnbPath = path.join(__dirname, '../../PNBONE_STMT_XX4841_03112026.cs.csv');
    const pnbBuffer = fs.readFileSync(pnbPath);
    const result = normalizeCsvStatement(pnbBuffer);

    assert(result.normalizedCount > 50, 'PNB count should be > 50');
    assert.strictEqual(result.detectedColumns.date, 'Txn Date');
    assert.strictEqual(result.detectedColumns.debit, 'Dr Amount');
    assert.strictEqual(result.detectedColumns.credit, 'Cr Amount');
    assert(result.rows[0].date instanceof Date, 'Date must be parsed');
    assert(result.rows[0].amount > 0, 'Amount must be > 0');
    assert(['DEBIT', 'CREDIT'].includes(result.rows[0].type), 'Type must be DEBIT or CREDIT');
    console.log('✓ Test 1 Passed: PNB ONE Official Statement parsed accurately (' + result.normalizedCount + ' rows)');
    passCount++;
  }

  // Test 2: Standard Sample Statement
  {
    const samplePath = path.join(__dirname, '../../sample_statement.csv');
    const sampleBuffer = fs.readFileSync(samplePath);
    const result = normalizeCsvStatement(sampleBuffer);

    assert.strictEqual(result.normalizedCount, 10, 'Sample statement should have 10 rows');
    assert.strictEqual(result.detectedColumns.date, 'Date');
    assert.strictEqual(result.detectedColumns.amount, 'Amount');
    assert.strictEqual(result.detectedColumns.type, 'Type');
    assert.strictEqual(result.rows[0].type, 'CREDIT');
    assert.strictEqual(result.rows[1].type, 'DEBIT');
    console.log('✓ Test 2 Passed: Standard statement with Type column parsed accurately');
    passCount++;
  }

  // Test 3: HDFC Bank
  {
    const csv = 'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n' +
                '01/10/26,UPI-SWIGGY-12345,REF001,01/10/26,450.00,,50000.00\n' +
                '02/10/26,SALARY OCT,REF002,02/10/26,,85000.00,135000.00';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 450);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 85000);
    console.log('✓ Test 3 Passed: HDFC Bank format parsed accurately');
    passCount++;
  }

  // Test 4: SBI Bank
  {
    const csv = 'Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance\n' +
                '05-Oct-2026,05-Oct-2026,TRANSFER TO 1234567,TRANSFER,1200.00,,24000.00\n' +
                '06-Oct-2026,06-Oct-2026,INTEREST CREDIT,INT,,350.00,24350.00';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 1200);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 350);
    console.log('✓ Test 4 Passed: State Bank of India (SBI) format parsed accurately');
    passCount++;
  }

  // Test 5: ICICI Bank
  {
    const csv = 'Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )\n' +
                '07/10/2026,07/10/2026,-,AMZN PAY INDIA,999.00,,12000.00\n' +
                '08/10/2026,08/10/2026,-,REFUND FROM FLIPKART,,499.00,12499.00';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 999);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 499);
    console.log('✓ Test 5 Passed: ICICI Bank format parsed accurately');
    passCount++;
  }

  // Test 6: Axis Bank
  {
    const csv = 'Tran Date,CHQNO,PARTICULARS,DR,CR,BAL\n' +
                '10-10-2026,-,ZOMATO ORDER,320.00,,15000.00\n' +
                '11-10-2026,-,CASH DEPOSIT,,5000.00,20000.00';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 320);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 5000);
    console.log('✓ Test 6 Passed: Axis Bank format parsed accurately');
    passCount++;
  }

  // Test 7: Kotak Mahindra Bank
  {
    const csv = 'Sl. No.,Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance\n' +
                '1,12/10/2026,STARBUCKS COFFEE,KTK991,650.00,DR,19350.00\n' +
                '2,13/10/2026,DIVIDEND RECEIVED,KTK992,120.00,CR,19470.00';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 650);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 120);
    console.log('✓ Test 7 Passed: Kotak Mahindra Bank format parsed accurately');
    passCount++;
  }

  // Test 8: US / International format (Chase / Wells Fargo)
  {
    const csv = 'Posting Date,Details,Type,Amount,Check or Slip #\n' +
                '10/14/2026,NETFLIX.COM,DEBIT,-15.99,\n' +
                '10/15/2026,DIRECT DEP PAYROLL,CREDIT,3500.00,';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 15.99);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 3500);
    console.log('✓ Test 8 Passed: US / Chase / Wells Fargo format parsed accurately');
    passCount++;
  }

  // Test 9: European Semicolon Delimited format with comma decimals
  {
    const csv = 'Booking Date;Partner Name;Particulars;Amount;Currency\n' +
                '2026-10-16;Uber BV;Trip to airport;-24,50;EUR\n' +
                '2026-10-17;Freelance Client;Invoice 402;1.500,00;EUR';
    const result = normalizeCsvStatement(csv);

    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 24.50);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 1500);
    console.log('✓ Test 9 Passed: European Semicolon/Comma format parsed accurately');
    passCount++;
  }

  // Test 10: YONO SBI with multi-line preamble, wrapped header cell, and multi-line Details
  {
    const yonoCsv =
      '"Mr. Prakhar Shrestha\nuser@example.com","State Bank of India\nANANDPURI",,,,\n' +
      'Date of Statement : 28-11-2026,Branch Code : 9002,,,,\n' +
      '"Clear Balance : 3,496.86CR",Branch Name : ANANDAPURI(PATNA),,,,\n' +
      'Account Open Date : 17/11/2022,Nominee Name : XXXXXXXXXXXX,,,,\n' +
      'Statement From : 01-10-2026 to 31-10-2026,,,,,\n' +
      'Date,Details,"Ref No/Cheque\nNo",Debit,Credit,Balance\n' +
      '01/10/2026,"WDL TFR UPI/DR/183334021571/Shiva Am/YESB/Q676134\n824/NO R 0097693162093",,40.00,,667.14\n' +
      '02/10/2026,"DEP TFR UPI/CR/627565005616/NIRUPAMA/SBIN/nirupam\nani/Octo 0097736162097",,,12000.00,12617.14\n';

    const result = normalizeCsvStatement(yonoCsv);
    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.detectedColumns.date, 'Date');
    assert.strictEqual(result.detectedColumns.description, 'Details');
    assert.strictEqual(result.detectedColumns.reference, 'Ref No/Cheque No');
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 40);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 12000);
    console.log('✓ Test 10 Passed: YONO SBI multi-line format parsed accurately');
    passCount++;
  }

  // Test 11: Multi-line wrapped headers + currency qualifiers like (Rs.) / (INR) across Indian banks
  {
    const wrappedBankCsv =
      '"Customer Details:\nTest User","Account: XXXX1234",,,\n' +
      '"Value\nDt","Narration /\nDescription","Chq/Ref\nNo.","Debit\n(Rs.)","Credit\n(Rs.)","Closing Bal\n(INR)"\n' +
      '14/12/2026,"UPI/DR/MERCHANT\nLINE 2",REF991,250.00,,5000.00\n' +
      '14/12/2026,"SALARY\nCREDIT",REF992,,45000.00,50000.00\n';

    const result = normalizeCsvStatement(wrappedBankCsv);
    assert.strictEqual(result.normalizedCount, 2);
    assert.strictEqual(result.detectedColumns.date, 'Value Dt');
    assert.strictEqual(result.detectedColumns.description, 'Narration / Description');
    assert.strictEqual(result.detectedColumns.debit, 'Debit (Rs.)');
    assert.strictEqual(result.detectedColumns.credit, 'Credit (Rs.)');
    assert.strictEqual(result.detectedColumns.balance, 'Closing Bal (INR)');
    assert.strictEqual(result.rows[0].type, 'DEBIT');
    assert.strictEqual(result.rows[0].amount, 250);
    assert.strictEqual(result.rows[1].type, 'CREDIT');
    assert.strictEqual(result.rows[1].amount, 45000);
    console.log('✓ Test 11 Passed: Wrapped headers & (Rs.)/(INR) currency tags parsed accurately');
    passCount++;
  }

  console.log(`\n🎉 ALL ${passCount} MULTI-BANK TEST CASES PASSED WITH 100% SUCCESS!`);
}

runTests();
