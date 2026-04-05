const nodemailer = require("nodemailer");

function assertSmtpConfigured() {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error("SMTP credentials are not configured.");
  }
}

function readBooleanEnv(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

function createTransporter() {
  assertSmtpConfigured();

  const smtpUser = String(process.env.SMTP_USER || "").trim();
  const smtpPass = String(process.env.SMTP_PASS || "").replace(/\s+/g, "");
  const smtpHost = String(process.env.SMTP_HOST || "").trim();
  const smtpPort = Number(process.env.SMTP_PORT || 0) || undefined;
  const configuredSecure = readBooleanEnv(process.env.SMTP_SECURE, smtpPort === 465);
  // Port 465 requires implicit TLS. If env is misconfigured, force secure mode.
  const smtpSecure = smtpPort === 465 ? true : configuredSecure;

  const transportOptions = smtpHost
    ? {
        host: smtpHost,
        port: smtpPort || (smtpSecure ? 465 : 587),
        secure: smtpSecure,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      }
    : {
        service: "gmail",
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      };

  return nodemailer.createTransport(transportOptions);
}

function getFromAddress() {
  const configuredFrom = String(process.env.SMTP_FROM || "").trim();
  if (configuredFrom) return configuredFrom;
  return `"TutorLink Nepal" <${process.env.SMTP_USER}>`;
}

function normalizeMailError(error) {
  const code = String(error?.code || "").toUpperCase();
  const responseCode = Number(error?.responseCode || 0);
  const rawMessage = String(error?.message || "Email delivery failed.");

  if (code === "EAUTH" || responseCode === 535) {
    return new Error("SMTP authentication failed. Use a valid SMTP app password and correct SMTP_USER.");
  }

  if (code === "ECONNECTION" || code === "ETIMEDOUT") {
    return new Error("SMTP server connection failed. Check SMTP host, port, firewall, and internet access.");
  }

  return new Error(rawMessage);
}

async function sendEmail(mailOptions) {
  const transporter = createTransporter();
  try {
    await transporter.verify();
    await transporter.sendMail({ from: getFromAddress(), ...mailOptions });
  } catch (error) {
    throw normalizeMailError(error);
  }
}

async function sendSignupOtpCode(toEmail, fullName, otpCode, expiresInMinutes) {
  await sendEmail({
    to: toEmail,
    subject: "Your TutorLink verification code",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #0369a1, #4338ca); padding: 30px 34px;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; letter-spacing: -0.4px;">TutorLink Nepal</h1>
        </div>
        <div style="padding: 30px 34px; background: #fff;">
          <h2 style="color: #0f172a; font-size: 18px; margin-top: 0;">Hi ${String(fullName || "there")},</h2>
          <p style="color: #334155; line-height: 1.6; margin-bottom: 14px;">
            Use the verification code below to finish creating your TutorLink account.
          </p>
          <div style="margin: 20px 0; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; text-align: center;">
            <p style="margin: 0 0 8px; color: #64748b; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Verification Code</p>
            <p style="margin: 0; color: #0f172a; font-size: 30px; font-weight: 800; letter-spacing: 8px;">${otpCode}</p>
          </div>
          <p style="color: #475569; line-height: 1.6; margin: 0;">This code expires in ${expiresInMinutes} minutes.</p>
          <p style="color: #475569; line-height: 1.6; margin: 8px 0 0;">If you did not request this, you can ignore this email.</p>
          <p style="color: #94a3b8; font-size: 13px; margin-top: 28px;">- The TutorLink Nepal Team</p>
        </div>
      </div>
    `,
  });
}

/**
 * Send a login notification email to the user.
 * @param {string} toEmail  - recipient email address
 * @param {string} fullName - user's display name
 */
async function sendLoginNotification(toEmail, fullName) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.warn("[mailer] SMTP_USER or SMTP_PASS not set — skipping login email.");
    return;
  }

  const now = new Date();
  const dateStr = now.toLocaleString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });

  await sendEmail({
    to: toEmail,
    subject: "New login to your TutorLink account",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #0ea5e9, #4f46e5); padding: 32px 36px;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; letter-spacing: -0.5px;">TutorLink Nepal</h1>
        </div>
        <div style="padding: 32px 36px; background: #fff;">
          <h2 style="color: #1e293b; font-size: 18px; margin-top: 0;">Hi ${fullName},</h2>
          <p style="color: #475569; line-height: 1.6;">
            We noticed a new sign-in to your TutorLink account.
          </p>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
            <p style="margin: 0; color: #64748b; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px;">Date &amp; Time</p>
            <p style="margin: 6px 0 0; color: #1e293b; font-size: 15px; font-weight: 600;">${dateStr}</p>
          </div>
          <p style="color: #475569; line-height: 1.6;">
            If this was you, no action is needed. If you didn't sign in, please change your password immediately.
          </p>
          <p style="color: #94a3b8; font-size: 13px; margin-top: 32px;">— The TutorLink Nepal Team</p>
        </div>
      </div>
    `,
  });
}

module.exports = {
  sendLoginNotification,
  sendSignupOtpCode,
};
