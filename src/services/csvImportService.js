const crypto = require('crypto');
const prisma = require('../config/prisma');
const { normalizeMerchantName } = require('./transactionService');
const { predictCategory, recordCategorizationLog } = require('./categorizationService');
const { extractMerchantInfo } = require('./merchantExtractor');
const { normalizeCsvStatement } = require('./bankCsvNormalizer');
const { unwrapStatementBuffer } = require('./statementFileUnwrapper');

/**
 * Common column name mappings from bank statement CSV formats
 */
const DATE_COLUMNS = ['date', 'txn date', 'transaction date', 'posting date', 'value date', 'txndate', 'valuedate'];
const DESC_COLUMNS = ['description', 'narration', 'particulars', 'remarks', 'transaction details', 'details', 'memo'];
const DEBIT_COLUMNS = ['debit', 'withdrawal', 'dr', 'dr amount', 'dr.', 'debit amount', 'withdrawal amount (inr)', 'withdrawal amt'];
const CREDIT_COLUMNS = ['credit', 'deposit', 'cr', 'cr amount', 'cr.', 'credit amount', 'deposit amount (inr)', 'deposit amt'];
const AMOUNT_COLUMNS = ['amount', 'txn amount', 'transaction amount'];
const TYPE_COLUMNS = ['type', 'transaction type', 'cr/dr', 'd/c'];
const REF_COLUMNS = ['txn no.', 'txn no', 'ref no', 'reference', 'reference no', 'chq/ref no', 'cheque no', 'utr', 'transaction id'];

/**
 * Match a header name against candidate column names
 */
const findMatchingField = (headers, candidateList) => {
  const normalized = headers.map((h) => h.toLowerCase().trim());
  for (const candidate of candidateList) {
    const idx = normalized.indexOf(candidate);
    if (idx !== -1) return headers[idx];
  }
  return null;
};

/**
 * Parse date strings in common formats (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, MM/DD/YYYY)
 */
const parseStatementDate = (dateStr) => {
  if (!dateStr) return null;
  const cleanStr = String(dateStr).trim();

  // Check ISO format YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(cleanStr)) {
    const d = new Date(cleanStr);
    return isNaN(d.getTime()) ? null : d;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = cleanStr.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    const d = new Date(Date.UTC(year, month, day));
    return isNaN(d.getTime()) ? null : d;
  }

  // Fallback native parse
  const d = new Date(cleanStr);
  return isNaN(d.getTime()) ? null : d;
};

/**
 * Clean numeric amounts (removes commas, currency signs, etc.)
 */
const cleanAmount = (amtStr) => {
  if (amtStr === undefined || amtStr === null) return 0;
  const clean = String(amtStr).replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(clean);
  return isNaN(parsed) ? 0 : Math.abs(parsed);
};

/**
 * Parse CSV buffer into structured rows.
 * Automatically skips preamble metadata lines (common in Indian bank statements like PNB, SBI, HDFC)
 * to locate the actual transaction table header.
 */
const parseCsvBuffer = (buffer) => {
  return new Promise((resolve, reject) => {
    // 1. Detect and strip preamble lines if table header starts further down
    const text = buffer.toString('utf8');
    const lines = text.split(/\r?\n/);
    const headerCandidates = [
      'date', 'txn date', 'amount', 'dr amount', 'cr amount', 'debit', 'credit',
      'description', 'narration', 'particulars', 'balance', 'txn no'
    ];

    let tableStartIndex = 0;
    for (let i = 0; i < Math.min(lines.length, 60); i++) {
      const lower = lines[i].toLowerCase();
      const matched = headerCandidates.filter((c) => lower.includes(c));
      if (matched.length >= 2) {
        tableStartIndex = i;
        break;
      }
    }

    const cleanedBuffer = tableStartIndex > 0
      ? Buffer.from(lines.slice(tableStartIndex).join('\n'))
      : buffer;

    const results = [];
    const stream = Readable.from(cleanedBuffer);

    stream
      .pipe(
        csvParser({
          mapHeaders: ({ header }) => header ? header.trim() : header,
          skipEmptyLines: true,
        })
      )
      .on('data', (data) => results.push(data))
      .on('end', () => resolve(results))
      .on('error', (err) => reject(err));
  });
};

/**
 * Process a CSV Bank Statement file
 * 
 * @param {string} userId
 * @param {string} sourceId - The DataSource UUID
 * @param {Buffer} fileBuffer
 * @param {string} originalFileName
 */
const processCsvImport = async (userId, sourceId, fileBuffer, originalFileName, password = null) => {
  // 1. Verify DataSource and get associated FinancialAccount
  const dataSource = await prisma.dataSource.findFirst({
    where: { id: sourceId, userId, isActive: true },
    include: { account: true },
  });

  if (!dataSource) {
    const error = new Error('Data source not found or inactive');
    error.statusCode = 404;
    throw error;
  }

  if (!dataSource.account) {
    const error = new Error('No financial account linked to this data source');
    error.statusCode = 400;
    throw error;
  }

  const accountId = dataSource.accountId;

  // 2. Unwrap / decrypt if password-protected (ZIP / Excel) or pass plain CSV through
  // Must run BEFORE fileHash deduplication so password-protected files always require the password.
  const { csvBuffer } = await unwrapStatementBuffer(fileBuffer, password, originalFileName);

  // 3. Compute file SHA-256 hash to detect re-upload to the SAME account/source
  const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  const existingFileBatch = await prisma.importBatch.findFirst({
    where: {
      userId,
      sourceId,
      fileHash,
      status: 'COMPLETED',
      parsedRecords: { gt: 0 },
    },
  });

  if (existingFileBatch) {
    return {
      batchId: existingFileBatch.id,
      status: 'COMPLETED',
      totalRecords: existingFileBatch.totalRecords,
      parsedRecords: existingFileBatch.parsedRecords,
      duplicateRecords: existingFileBatch.duplicateRecords,
      failedRecords: existingFileBatch.failedRecords,
      account: {
        id: dataSource.account.id,
        name: dataSource.account.accountName,
      },
      message: 'This statement file was already processed for this account. Existing records retained.',
      errorSummary: [],
    };
  }

  // 4. Normalize CSV statement using universal multi-bank normalizer
  let normalizedResult;
  try {
    normalizedResult = normalizeCsvStatement(csvBuffer);
  } catch (err) {
    const error = new Error(`CSV Parsing failed: ${err.message}`);
    error.statusCode = 400;
    throw error;
  }

  const { rows: normalizedRows, totalDetectedRows, detectedColumns } = normalizedResult;

  if (normalizedRows.length === 0) {
    const error = new Error('No valid transactions could be found in the uploaded statement.');
    error.statusCode = 400;
    throw error;
  }

  // 4. Default Categories Cache
  const [expenseCat, incomeCat] = await Promise.all([
    prisma.category.findFirst({ where: { name: 'Miscellaneous Expense', userId: null } }),
    prisma.category.findFirst({ where: { name: 'Miscellaneous Income', userId: null } }),
  ]);

  // 5. Create Import Batch in PENDING state
  const batch = await prisma.importBatch.create({
    data: {
      userId,
      sourceId,
      batchReference: originalFileName,
      fileHash,
      status: 'PROCESSING',
      totalRecords: totalDetectedRows || normalizedRows.length,
    },
  });

  let parsedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;
  const errors = [...(normalizedResult.errors || [])];
  const createdTransactions = [];
  let totalNetBalanceDelta = 0;

  // 6. Process each normalized transaction row
  for (let idx = 0; idx < normalizedRows.length; idx++) {
    const norm = normalizedRows[idx];
    const rowNum = norm.rowNumber || idx + 2;

    try {
      const parsedDate = norm.date;
      const rawDesc = norm.description;
      const type = norm.type;
      const amount = norm.amount;
      const extRef = norm.reference;

      if (!amount || amount <= 0) {
        continue;
      }

      const cleanMerchant = normalizeMerchantName(rawDesc);

      // Extract merchant/counterparty info using smart extractor
      const extractedInfo = extractMerchantInfo(rawDesc);

      // Compute content hash & reference hash for duplicate detection
      const rawContentStr = JSON.stringify(norm.rawRow || norm);
      const contentHash = crypto.createHash('sha256').update(rawContentStr).digest('hex');

      const dateOnlyStr = parsedDate.toISOString().split('T')[0];
      const refHash = crypto
        .createHash('sha256')
        .update(`${accountId}|${amount.toFixed(2)}|${type}|${dateOnlyStr}|${cleanMerchant.toLowerCase()}`)
        .digest('hex');

      // Check for duplicate message or transaction
      // 1. Check if externalMessageId already exists under this source
      // 2. Check if transaction with same referenceHash exists in this account
      let existingRaw = null;
      if (extRef) {
        existingRaw = await prisma.rawMessage.findFirst({
          where: { sourceId, externalMessageId: extRef },
        });
      }

      const duplicateTxn = await prisma.transaction.findFirst({
        where: {
          accountId,
          deletedAt: null,
          OR: [
            { referenceHash: refHash },
            ...(extRef ? [{ externalReference: extRef }] : []),
          ],
        },
      });

      if (existingRaw || duplicateTxn) {
        duplicateCount++;
        const safeExternalId = existingRaw ? `${extRef}_dup_${batch.id.substring(0, 8)}` : extRef;
        await prisma.rawMessage.create({
          data: {
            batchId: batch.id,
            sourceId,
            userId,
            externalMessageId: safeExternalId,
            contentHash,
            sanitizedPreview: String(rawDesc).substring(0, 500),
            processingStatus: 'POTENTIAL_DUPLICATE',
            duplicateOfId: existingRaw ? existingRaw.id : null,
            rejectionReason: `Duplicate of ${duplicateTxn ? `transaction ${duplicateTxn.id}` : `message ${existingRaw.id}`}`,
          },
        });
        continue;
      }

      // Preserve raw message record
      const rawMsg = await prisma.rawMessage.create({
        data: {
          batchId: batch.id,
          sourceId,
          userId,
          externalMessageId: extRef,
          contentHash,
          sanitizedPreview: String(rawDesc).substring(0, 500),
          processingStatus: 'PARSED',
        },
      });

      // Intelligently predict category based on rule engine and past corrections
      const catPrediction = await predictCategory(userId, rawDesc, type, extractedInfo);
      const categoryId = catPrediction.categoryId;

      // Create valid transaction
      const txn = await prisma.transaction.create({
        data: {
          userId,
          accountId,
          batchId: batch.id,
          rawMessageId: rawMsg.id,
          categoryId,
          amount,
          currency: dataSource.account.currency || 'INR',
          type,
          status: 'POSTED',
          duplicateStatus: 'NOT_DUPLICATE',
          merchantName: String(rawDesc).substring(0, 150),
          cleanMerchantName: cleanMerchant.substring(0, 150),
          extractedMerchantName: extractedInfo.extractedName.substring(0, 150),
          counterpartyIdentifier: extractedInfo.counterpartyIdentifier,
          description: String(rawDesc),
          transactionAt: parsedDate,
          postingDate: parsedDate,
          referenceHash: refHash,
          externalReference: extRef,
          isUserVerified: catPrediction.categorizationSource === 'USER_MAPPING' || catPrediction.categorizationSource === 'GLOBAL_MERCHANT',
          categorizationSource: catPrediction.categorizationSource,
          categorizationStatus: catPrediction.categorizationStatus,
          confidenceScore: catPrediction.confidenceScore,
          categorizedAt: new Date(),
        },
      });

      // Record Categorization Log
      await recordCategorizationLog({
        transactionId: txn.id,
        categoryId,
        method: catPrediction.method,
        confidenceScore: catPrediction.confidenceScore,
      });

      createdTransactions.push(txn);
      parsedCount++;
      totalNetBalanceDelta += type === 'CREDIT' ? amount : -amount;
    } catch (rowError) {
      failedCount++;
      errors.push({ row: rowNum, error: rowError.message });
    }
  }

  // 8. Update Account Balance
  if (totalNetBalanceDelta !== 0) {
    await prisma.financialAccount.update({
      where: { id: accountId },
      data: {
        cachedBalance: {
          increment: totalNetBalanceDelta,
        },
        lastReconciledAt: new Date(),
      },
    });
  }

  // 9. Update Batch Status
  const finalStatus =
    failedCount === 0 && duplicateCount === 0
      ? 'COMPLETED'
      : parsedCount > 0
      ? 'PARTIALLY_FAILED'
      : 'FAILED';

  const updatedBatch = await prisma.importBatch.update({
    where: { id: batch.id },
    data: {
      status: finalStatus,
      parsedRecords: parsedCount,
      duplicateRecords: duplicateCount,
      failedRecords: failedCount,
      errorSummary: errors,
      completedAt: new Date(),
    },
  });

  // Evaluate budget & savings goal alerts after new transactions are imported
  if (parsedCount > 0) {
    try {
      const { checkBudgetAlerts } = require('./budgetService');
      const goalService = require('./goalService');
      if (typeof checkBudgetAlerts === 'function') {
        checkBudgetAlerts(userId).catch((err) =>
          console.error('[BudgetAlerts] CSV import background alert evaluation failed:', err)
        );
      }
      const evalGoals = goalService.evaluateGoalMonitoringAlerts || goalService.listUserGoals;
      if (typeof evalGoals === 'function') {
        evalGoals(userId).catch((err) =>
          console.error('[GoalAlerts] CSV import background alert evaluation failed:', err)
        );
      }
    } catch (alertErr) {
      console.error('[Alerts] CSV import background alert setup failed:', alertErr);
    }
  }

  return {
    batchId: updatedBatch.id,
    status: updatedBatch.status,
    totalRecords: totalDetectedRows || normalizedRows.length,
    parsedRecords: parsedCount,
    duplicateRecords: duplicateCount,
    failedRecords: failedCount,
    account: {
      id: dataSource.account.id,
      name: dataSource.account.accountName,
    },
    detectedColumns,
    errorSummary: errors,
  };
};

/**
 * Get user's import batches history
 */
const getImportBatches = async (userId) => {
  return await prisma.importBatch.findMany({
    where: { userId },
    include: {
      source: {
        select: {
          id: true,
          providerName: true,
          sourceType: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
};

module.exports = {
  processCsvImport,
  getImportBatches,
};
