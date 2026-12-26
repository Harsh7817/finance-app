const assert = require('assert');
const bcrypt = require('bcryptjs');
require('dotenv').config();
const prisma = require('../../src/config/prisma');
const { sendPasswordResetEmail } = require('../../src/services/emailService');

const BASE_URL = 'http://localhost:3000/api/v1/auth';

async function postJson(path, body) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, json };
}

async function runTests() {
  console.log('--- Running Nodemailer & Forgot Password E2E Test Suite ---');
  const testEmail = `reset_test_${Date.now()}@walley.app`;
  const oldPass = 'OldPass@2026!';
  const newPass = 'NewPass@2026!';
  let createdUserId = null;

  try {
    // 1. Direct Nodemailer SMTP delivery test (Ethereal or configured SMTP)
    const emailRes = await sendPasswordResetEmail({
      to: testEmail,
      otp: '123456',
      expiresMinutes: 15,
    });
    assert(emailRes.messageId, 'Nodemailer must return a messageId');
    console.log('✓ Test 1 Passed: Nodemailer SMTP send succeeded (messageId:', emailRes.messageId + ')');
    if (emailRes.previewUrl) {
      console.log('  Ethereal Preview URL:', emailRes.previewUrl);
    }

    // 2. Register temporary test user via HTTP
    const reg = await postJson('/register', { email: testEmail, password: oldPass });
    assert.strictEqual(reg.status, 201, `Expected 201 on register, got ${reg.status}`);
    createdUserId = reg.json.data.id;
    console.log('✓ Test 2 Passed: Temporary test user registered');

    // 3. Call POST /forgot-password via HTTP
    const forgot = await postJson('/forgot-password', { email: testEmail });
    assert.strictEqual(forgot.status, 200, `Expected 200 on forgot-password, got ${forgot.status}`);
    assert.strictEqual(forgot.json.data.sent, true);
    const tokenRow = await prisma.passwordResetToken.findFirst({
      where: { userId: createdUserId, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    assert(tokenRow, 'PasswordResetToken must be stored in PostgreSQL');
    console.log('✓ Test 3 Passed: POST /forgot-password sent email and stored hashed OTP');

    // 4. Wrong OTP should fail with 400 and increment attempts
    const badReset = await postJson('/reset-password', {
      email: testEmail,
      otp: '000000',
      newPassword: newPass,
    });
    assert.strictEqual(badReset.status, 400);
    const updatedTokenRow = await prisma.passwordResetToken.findUnique({ where: { id: tokenRow.id } });
    assert.strictEqual(updatedTokenRow.attempts, 1, 'Attempts counter should increment on wrong OTP');
    console.log('✓ Test 4 Passed: Wrong OTP rejected with 400 and attempts incremented');

    // 5. Known OTP reset should succeed with 200
    const knownOtp = '654321';
    await prisma.passwordResetToken.update({
      where: { id: tokenRow.id },
      data: { otpHash: await bcrypt.hash(knownOtp, 10) },
    });
    const goodReset = await postJson('/reset-password', {
      email: testEmail,
      otp: knownOtp,
      newPassword: newPass,
    });
    assert.strictEqual(goodReset.status, 200, `Expected 200 on reset-password, got ${goodReset.status}`);
    assert.strictEqual(goodReset.json.data.reset, true);
    console.log('✓ Test 5 Passed: POST /reset-password updated password and consumed OTP');

    // 6. Old password must fail login; new password must succeed
    const oldLogin = await postJson('/login', { email: testEmail, password: oldPass });
    assert.strictEqual(oldLogin.status, 401, 'Old password must be rejected');

    const newLogin = await postJson('/login', { email: testEmail, password: newPass });
    assert.strictEqual(newLogin.status, 200, 'New password must succeed');
    assert(newLogin.json.data.token, 'JWT token must be returned on login');
    console.log('✓ Test 6 Passed: Old password rejected (401) and new password logged in (200)');

    console.log('\nALL 6 FORGOT PASSWORD & NODEMAILER TESTS PASSED!');
  } finally {
    if (createdUserId) {
      await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
