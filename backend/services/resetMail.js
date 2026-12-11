import nodemailer from 'nodemailer';

const deliveryTimeout = 8000;

export function createResetMailer(user, pass, createTransport = nodemailer.createTransport) {
  const transport = createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true, pool: false,
    auth: { user, pass },
    tls: { rejectUnauthorized: true },
    logger: false, debug: false, transactionLog: false,
    connectionTimeout: 4000, greetingTimeout: 3000, socketTimeout: 5000,
  });

  return async function send(recipient, resetUrl) {
    const safeUrl = resetUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const intro = 'A password reset was requested for your CampusFix account.';
    const expiry = 'The link expires in 15 minutes and can be used once.';
    const ignore = 'If you did not request this reset, ignore this email.';
    let outcome;
    try {
      // Nodemailer aborts only this send and closes its non-pooled SMTP connection.
      const result = await transport.sendMail({
        signal: AbortSignal.timeout(deliveryTimeout),
        from: { name: 'CampusFix Support', address: user },
        to: recipient,
        subject: 'Reset your CampusFix password',
        text: [intro, resetUrl, expiry, ignore, 'CampusFix Support'].join('\n\n'),
        html: `<main style="font-family:system-ui;color:#0f172a"><h1>Reset your CampusFix password</h1><p>${intro}</p><p><a href="${safeUrl}">Reset password</a></p><p>${expiry}</p><p>${ignore}</p><p>CampusFix Support</p></main>`,
      });
      outcome = result.accepted.length ? 'sent' : 'rejected';
    } catch (error) {
      const rejected = ['EAUTH', 'EENVELOPE', 'EDNS', 'ETLS'].includes(error.code) ||
        (error.responseCode >= 400 && error.responseCode < 600);
      outcome = rejected ? 'rejected' : 'ambiguous';
    }
    if (outcome !== 'sent') console.warn('Password reset email delivery:', outcome);
    return outcome;
  };
}
