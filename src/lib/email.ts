import nodemailer from "nodemailer";

export interface EmailSendResult {
  deliveredVia: "smtp" | "local_preview";
  previewUrl?: string;
}

function cleanEnv(val: string | undefined): string {
  if (!val) return "";
  const trimmed = val.replace(/[\uFEFF\u200B\r\n]/g, "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isPlaceholderValue(val: string): boolean {
  return !val || /^(PASTE_|YOUR_|____|replace-with)/i.test(val);
}

export function isSmtpConfigured(): boolean {
  const host = cleanEnv(process.env.SMTP_HOST);
  const user = cleanEnv(process.env.SMTP_USER);
  const pass = cleanEnv(process.env.SMTP_PASS);
  return (
    !isPlaceholderValue(host) &&
    !isPlaceholderValue(user) &&
    !isPlaceholderValue(pass)
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildEmailVerificationEmail(
  verifyUrl: string,
  fullName?: string,
): {
  subject: string;
  text: string;
  html: string;
} {
  const safeHref = verifyUrl.replace(/"/g, "&quot;");
  const safeName = fullName ? escapeHtml(fullName.trim()) : "";
  const greetingText = fullName?.trim() ? `Hello ${fullName.trim()},` : "Hello,";
  const greetingHtml = safeName ? `Hello ${safeName},` : "Hello,";
  const subject = "Verify Your TASKER Email Address";

  const text = [
    greetingText,
    "",
    "Welcome to TASKER! Please verify your email address to activate your account.",
    "",
    "Click or open the verification link below:",
    verifyUrl,
    "",
    "This verification link expires in 24 hours and can only be used once.",
    "",
    "If you did not create a TASKER account, you can safely ignore this email.",
    "",
    "Regards,",
    "TASKER Team",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Verify Your TASKER Email Address</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6fb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 16px 28px;border-bottom:1px solid #f1f5f9;">
              <span style="display:inline-block;font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#3559b8;">TASKER</span>
              <span style="display:block;margin-top:2px;font-size:12px;color:#64748b;">Plan with purpose. Stay in sync. Make every day count.</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:15px;line-height:1.6;color:#1f2937;">
              <p style="margin:0 0 16px 0;">${greetingHtml}</p>
              <p style="margin:0 0 16px 0;">Welcome to <strong>TASKER</strong>! Please confirm your email address to activate your account and start planning your days.</p>
              <p style="margin:0 0 24px 0;">Click the button below to verify your email address:</p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" style="border-radius:12px;background-color:#3559b8;">
                    <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">Verify My Email</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px 0;font-size:14px;color:#374151;"><strong>This verification link expires in 24 hours and can only be used once.</strong></p>
              <p style="margin:0 0 20px 0;font-size:14px;color:#4b5563;">If you did not create a TASKER account, you can safely ignore this email.</p>
              <p style="margin:0;font-size:14px;color:#1f2937;">Regards,<br /><strong>TASKER Team</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#f8fafc;border-top:1px solid #f1f5f9;font-size:12px;color:#64748b;word-break:break-all;">
              If the button does not work, copy and paste this verification link into your browser:<br />
              <a href="${safeHref}" style="color:#3559b8;text-decoration:underline;">${safeHref}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export function buildPasswordResetEmail(resetUrl: string): {
  subject: string;
  text: string;
  html: string;
} {
  const safeHref = resetUrl.replace(/"/g, "&quot;");
  const subject = "Reset Your TASKER Password";
  const text = [
    "Hello,",
    "",
    "We received a request to reset your TASKER account password.",
    "",
    "Open the link below to create a new password:",
    resetUrl,
    "",
    "This link expires in 30 minutes and can only be used once.",
    "",
    "If you did not request this reset, you can safely ignore this email.",
    "",
    "Regards,",
    "TASKER Team",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reset Your TASKER Password</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6fb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 16px 28px;border-bottom:1px solid #f1f5f9;">
              <span style="display:inline-block;font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#3559b8;">TASKER</span>
              <span style="display:block;margin-top:2px;font-size:12px;color:#64748b;">Plan with purpose. Stay in sync. Make every day count.</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:15px;line-height:1.6;color:#1f2937;">
              <p style="margin:0 0 16px 0;">Hello,</p>
              <p style="margin:0 0 16px 0;">We received a request to reset your TASKER account password.</p>
              <p style="margin:0 0 24px 0;">Click the button below to create a new password.</p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" style="border-radius:12px;background-color:#3559b8;">
                    <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">RESET PASSWORD</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px 0;font-size:14px;color:#374151;"><strong>This link expires in 30 minutes and can only be used once.</strong></p>
              <p style="margin:0 0 20px 0;font-size:14px;color:#4b5563;">If you did not request this reset, you can safely ignore this email.</p>
              <p style="margin:0;font-size:14px;color:#1f2937;">Regards,<br /><strong>TASKER Team</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#f8fafc;border-top:1px solid #f1f5f9;font-size:12px;color:#64748b;word-break:break-all;">
              If the button does not work, copy and paste this link into your browser:<br />
              <a href="${safeHref}" style="color:#3559b8;text-decoration:underline;">${safeHref}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  actionUrl: string;
  requireSmtp?: boolean;
}): Promise<EmailSendResult> {
  const host = cleanEnv(process.env.SMTP_HOST);
  const port = Number(cleanEnv(process.env.SMTP_PORT) || 587);
  const user = cleanEnv(process.env.SMTP_USER);
  const rawPass = cleanEnv(process.env.SMTP_PASS);
  const pass =
    host.toLowerCase() === "smtp.gmail.com"
      ? rawPass.replace(/\s+/g, "")
      : rawPass;
  const rawFrom = cleanEnv(process.env.SMTP_FROM);
  const from =
    !rawFrom || rawFrom.includes("no-reply@tasker.app")
      ? user
        ? `"TASKER" <${user}>`
        : '"TASKER" <no-reply@tasker.app>'
      : rawFrom;

  if (
    isPlaceholderValue(host) ||
    isPlaceholderValue(user) ||
    isPlaceholderValue(pass)
  ) {
    const appUrl = cleanEnv(process.env.NEXT_PUBLIC_APP_URL);
    const isLocalUrl =
      appUrl.includes("localhost") || appUrl.includes("127.0.0.1");
    const isHostedProduction =
      process.env.VERCEL === "1" ||
      process.env.VERCEL_ENV === "production" ||
      (process.env.NODE_ENV === "production" && !isLocalUrl && !process.env.VITEST);

    if (params.requireSmtp || isHostedProduction) {
      throw new Error("SMTP email delivery is not configured.");
    }
    console.info(
      `[TASKER Email Outbox - SMTP not configured] To: ${params.to} | Subject: ${params.subject} | Link: ${params.actionUrl}`,
    );
    return {
      deliveredVia: "local_preview",
      previewUrl: params.actionUrl,
    };
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: {
      user,
      pass,
    },
  });

  await transporter.sendMail({
    from,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });

  return { deliveredVia: "smtp" };
}
