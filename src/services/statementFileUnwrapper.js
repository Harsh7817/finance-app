/**
 * Statement File Unwrapper & Decryption Service
 *
 * Handles plain CSVs as well as password-protected or archived bank statements:
 * - Plain CSV / text files -> passed directly through
 * - ZIP archives (including AES / ZipCrypto password-protected ZIPs containing CSV/Excel)
 * - Excel workbooks (.xlsx / .xls), including password-protected OLE2/OOXML encrypted files
 *
 * Throws structured errors with:
 * - err.code = 'PASSWORD_REQUIRED' (HTTP 422) when file is encrypted and no password was provided
 * - err.code = 'INVALID_PASSWORD' (HTTP 422) when provided password fails to decrypt the file
 */

const { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } = require('@zip.js/zip.js');
const officeCrypto = require('officecrypto-tool');
const XLSX = require('xlsx');

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
const ZIP_EMPTY_MAGIC = [0x50, 0x4b, 0x05, 0x06];
const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // Encrypted Office / XLS

function startsWithBytes(buffer, bytes) {
  if (!buffer || buffer.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buffer[i] !== bytes[i]) return false;
  }
  return true;
}

function createPasswordError(code, message) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = 422;
  return err;
}

function isWrongPasswordError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('password') ||
    msg.includes('decrypt') ||
    msg.includes('invalid key') ||
    msg.includes('bad password') ||
    msg.includes('wrong') ||
    msg.includes('corrupted') ||
    msg.includes('invalid signature') ||
    msg.includes('hmac')
  );
}

/**
 * Convert an unencrypted Excel (.xlsx / .xls) buffer into a CSV Buffer.
 */
function convertExcelBufferToCsv(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    const err = new Error('The Excel statement file contains no sheets.');
    err.statusCode = 400;
    throw err;
  }
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const csvString = XLSX.utils.sheet_to_csv(firstSheet, { blankrows: false });
  return Buffer.from(csvString, 'utf8');
}

/**
 * Extract and decrypt (if needed) a ZIP archive buffer containing a CSV/Excel statement.
 */
async function unwrapZipBuffer(buffer, password, originalFileName = '') {
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(buffer)));
  let entries;
  try {
    entries = await reader.getEntries();
  } catch (err) {
    await reader.close().catch(() => {});
    const parseErr = new Error(`Could not read ZIP archive: ${err.message}`);
    parseErr.statusCode = 400;
    throw parseErr;
  }

  try {
    if (!entries || entries.length === 0) {
      const err = new Error('The uploaded ZIP archive is empty.');
      err.statusCode = 400;
      throw err;
    }

    // Check if this PKZIP is actually an unencrypted .xlsx workbook
    const isXlsxPackage = entries.some(
      (e) => e.filename === '[Content_Types].xml' || e.filename.startsWith('xl/')
    );
    if (isXlsxPackage) {
      return convertExcelBufferToCsv(buffer);
    }

    // Pick the best statement file inside the ZIP (.csv > .tsv/.txt > .xlsx/.xls)
    const fileEntries = entries.filter((e) => !e.directory && !e.filename.startsWith('__MACOSX/'));
    const targetEntry =
      fileEntries.find((e) => e.filename.toLowerCase().endsWith('.csv')) ||
      fileEntries.find((e) => /\.(tsv|txt)$/i.test(e.filename)) ||
      fileEntries.find((e) => /\.(xlsx|xls)$/i.test(e.filename)) ||
      fileEntries[0];

    if (!targetEntry) {
      const err = new Error('No statement file found inside the uploaded ZIP archive.');
      err.statusCode = 400;
      throw err;
    }

    if (targetEntry.encrypted && (!password || !String(password).length)) {
      throw createPasswordError(
        'PASSWORD_REQUIRED',
        'This statement file is password-protected. Please enter the password to unlock it.'
      );
    }

    let extractedBytes;
    try {
      extractedBytes = await targetEntry.getData(
        new Uint8ArrayWriter(),
        targetEntry.encrypted ? { password: String(password) } : {}
      );
    } catch (decryptErr) {
      if (targetEntry.encrypted || isWrongPasswordError(decryptErr)) {
        throw createPasswordError(
          'INVALID_PASSWORD',
          'Incorrect password for this statement file. Please check and try again.'
        );
      }
      throw decryptErr;
    }

    const extractedBuffer = Buffer.from(extractedBytes);
    const innerName = targetEntry.filename.toLowerCase();

    // Handle nested Excel or nested ZIP if any
    if (innerName.endsWith('.xlsx') || innerName.endsWith('.xls')) {
      return await unwrapStatementBuffer(extractedBuffer, password, targetEntry.filename);
    }

    return extractedBuffer;
  } finally {
    await reader.close().catch(() => {});
  }
}

/**
 * Unwrap / decrypt a statement buffer into a plain CSV Buffer.
 *
 * @param {Buffer} fileBuffer
 * @param {string|null} password
 * @param {string} originalFileName
 * @returns {Promise<{ csvBuffer: Buffer, wasEncrypted: boolean }>}
 */
async function unwrapStatementBuffer(fileBuffer, password = null, originalFileName = 'statement.csv') {
  if (!fileBuffer || fileBuffer.length === 0) {
    const err = new Error('The uploaded statement file is empty.');
    err.statusCode = 400;
    throw err;
  }

  const lowerName = String(originalFileName || '').toLowerCase();

  // 1. OLE2 / CFB container (password-protected .xlsx / .xls or legacy .xls)
  if (startsWithBytes(fileBuffer, OLE2_MAGIC)) {
    const encrypted = officeCrypto.isEncrypted(fileBuffer);
    if (encrypted) {
      if (!password || !String(password).length) {
        throw createPasswordError(
          'PASSWORD_REQUIRED',
          'This statement file is password-protected. Please enter the password to unlock it.'
        );
      }

      let decryptedBuffer;
      try {
        decryptedBuffer = await officeCrypto.decrypt(fileBuffer, { password: String(password) });
      } catch (decryptErr) {
        throw createPasswordError(
          'INVALID_PASSWORD',
          'Incorrect password for this statement file. Please check and try again.'
        );
      }

      return {
        csvBuffer: convertExcelBufferToCsv(decryptedBuffer),
        wasEncrypted: true,
      };
    }

    // Unencrypted legacy .xls
    return {
      csvBuffer: convertExcelBufferToCsv(fileBuffer),
      wasEncrypted: false,
    };
  }

  // 2. ZIP or .xlsx container (PK\x03\x04)
  if (startsWithBytes(fileBuffer, ZIP_MAGIC) || startsWithBytes(fileBuffer, ZIP_EMPTY_MAGIC) || lowerName.endsWith('.zip')) {
    const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(fileBuffer)));
    let hasEncryptedEntry = false;
    try {
      const entries = await reader.getEntries();
      hasEncryptedEntry = entries.some((e) => !e.directory && e.encrypted);
    } catch {
      // Handled in unwrapZipBuffer
    } finally {
      await reader.close().catch(() => {});
    }

    const csvBuffer = await unwrapZipBuffer(fileBuffer, password, originalFileName);
    return {
      csvBuffer,
      wasEncrypted: hasEncryptedEntry,
    };
  }

  // 3. Unencrypted .xlsx/.xls or HTML-table exported as .xls/.csv
  const headText = fileBuffer.slice(0, 512).toString('utf8').trim().toLowerCase();
  const isHtmlTable = headText.startsWith('<!doctype html') || headText.startsWith('<html') || headText.startsWith('<table');
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || isHtmlTable) {
    return {
      csvBuffer: convertExcelBufferToCsv(fileBuffer),
      wasEncrypted: false,
    };
  }

  // 4. Plain CSV / text file (not password protected) -> pass straight through
  return {
    csvBuffer: fileBuffer,
    wasEncrypted: false,
  };
}

module.exports = {
  unwrapStatementBuffer,
};
