const nodemailer = require('nodemailer');

let cachedTransporter = null;
let cachedIsTestAccount = false;

/**
 * Create or return a cached Nodemailer transporter.
 * - Uses configured SMTP_* environment variables if provided.
 * - Automatically falls back to a Nodemailer Ethereal test account in development/test
 *   when SMTP_USER / SMTP_PASS are not configured.
 */
async function getTransporter() {
  if (cachedTransporter) {
    return { transporter: cachedTransporter, isTestAccount: cachedIsTestAccount };
  }

  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_SECURE,
    SMTP_SERVICE,
    SMTP_USER,
    SMTP_PASS,
  } = process.env;

  if (SMTP_USER && SMTP_PASS && (SMTP_HOST || SMTP_SERVICE)) {
    const transportConfig = SMTP_SERVICE
      ? {
          service: SMTP_SERVICE,
          auth: { user: SMTP_USER, pass: SMTP_PASS },
        }
      : {
          host: SMTP_HOST,
          port: Number(SMTP_PORT || 587),
          secure: SMTP_SECURE === 'true' || Number(SMTP_PORT) === 465,
          auth: { user: SMTP_USER, pass: SMTP_PASS },
        };

    cachedTransporter = nodemailer.createTransport(transportConfig);
    cachedIsTestAccount = false;
    return { transporter: cachedTransporter, isTestAccount: false };
  }

  // Fallback: Ethereal SMTP test account (real SMTP delivery to disposable inbox)
  const testAccount = await nodemailer.createTestAccount();
  cachedTransporter = nodemailer.createTransport({
    host: testAccount.smtp.host,
    port: testAccount.smtp.port,
    secure: testAccount.smtp.secure,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
  cachedIsTestAccount = true;
  console.log(`[EmailService] Using Ethereal test SMTP account (${testAccount.user})`);
  return { transporter: cachedTransporter, isTestAccount: true };
}

/**
 * Send a 6-digit password reset verification code via Nodemailer.
 *
 * @param {Object} params
 * @param {string} params.to - Recipient email address
 * @param {string} params.otp - 6-digit verification code
 * @param {number} [params.expiresMinutes=15] - Expiry window in minutes
 */
async function sendPasswordResetEmail({ to, otp, expiresMinutes = 15 }) {
  const { transporter, isTestAccount } = await getTransporter();
  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || '"Walley Finance" <no-reply@walley.app>';

  const subject = 'Walley - Your Password Reset Code';
  const text = [
    'Password Reset Request',
    '',
    `Your Walley verification code is: ${otp}`,
    '',
    `This code expires in ${expiresMinutes} minutes.`,
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 28px; background: #f8fafc; border-radius: 16px;">
      <div style="background: #ffffff; padding: 28px; border-radius: 14px; border: 1px solid #e2e8f0;">
        <h2 style="margin: 0 0 12px; color: #0f172a; font-size: 20px;">Reset your Walley password</h2>
        <p style="margin: 0 0 20px; color: #475569; font-size: 14px; line-height: 1.5;">
          Use the 6-digit verification code below to reset your account password. This code is valid for <strong>${expiresMinutes} minutes</strong>.
        </p>
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
          <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1d4ed8;">${otp}</span>
        </div>
        <p style="margin: 0; color: #64748b; font-size: 12px; line-height: 1.5;">
          If you didn't request this, you can safely ignore this email—your password will remain unchanged.
        </p>
      </div>
    </div>
  `;

  const info = await transporter.sendMail({
    from: fromAddress,
    to,
    subject,
    text,
    html,
  });

  const previewUrl = isTestAccount ? nodemailer.getTestMessageUrl(info) : null;
  if (previewUrl) {
    console.log(`[EmailService] Password reset email preview URL for ${to}: ${previewUrl}`);
  }

  return {
    messageId: info.messageId,
    previewUrl,
    isTestAccount,
  };
}

function resetTransporterCache() {
  cachedTransporter = null;
  cachedIsTestAccount = false;
}

module.exports = {
  sendPasswordResetEmail,
  getTransporter,
  resetTransporterCache,
};
