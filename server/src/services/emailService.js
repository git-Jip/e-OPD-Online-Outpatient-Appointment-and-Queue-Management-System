import nodemailer from "nodemailer";
import { env, mailEnv } from "../config/env.js";

let transporter;

function getTransporter() {
  if (!mailEnv.isConfigured) {
    return null;
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }

  return transporter;
}

export function getPasswordResetUrl(resetToken) {
  return `${env.CLIENT_URL.replace(/\/$/, "")}/reset-password?token=${resetToken}`;
}

export async function sendPasswordResetEmail({ email, resetUrl }) {
  const mailer = getTransporter();

  if (!mailer) {
    return false;
  }

  await mailer.sendMail({
    from: env.SMTP_FROM,
    to: email,
    subject: "Reset your e-OPD password",
    text: [
      "We received a request to reset your e-OPD password.",
      "",
      "Open this secure link to create a new password:",
      resetUrl,
      "",
      "This link expires in 15 minutes. If you did not request this, you can ignore this email.",
    ].join("\n"),
    html: `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a">
        <h2>Reset your e-OPD password</h2>
        <p>We received a request to reset your e-OPD password.</p>
        <p>
          <a href="${resetUrl}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:700">
            Create a new password
          </a>
        </p>
        <p>This link expires in 15 minutes. If you did not request this, you can ignore this email.</p>
      </div>
    `,
  });

  return true;
}
