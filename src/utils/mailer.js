const nodemailer = require("nodemailer");

/**
 * Mailer Utility
 * Configuration for Mailtrap or Gmail SMTP
 */
const hasEmailCredentials = Boolean(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS);
const emailPort = Number(process.env.EMAIL_PORT || 2525);
const transporter = hasEmailCredentials
  ? nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: emailPort,
      secure: emailPort === 465,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    })
  : null;

/**
 * Send an email
 * @param {string} to - Recipient email
 * @param {string} subject - Email subject
 * @param {string} text - Plain text body
 * @param {string} html - HTML body (optional)
 */
const sendEmail = async (to, subject, text, html) => {
  if (!transporter) {
    console.warn("[MAILER] Email delivery is disabled; configure EMAIL_HOST, EMAIL_USER, and EMAIL_PASS to enable it.");
    return null;
  }

  try {
    const info = await transporter.sendMail({
      from: '"Conference System" <noreply@cms.com>',
      to,
      subject,
      text,
      html
    });
    return info;
  } catch (error) {
    console.error("Error sending email:", error);
    // Don't throw error to avoid breaking the core workflow if email fails
    return null;
  }
};

module.exports = { sendEmail };
