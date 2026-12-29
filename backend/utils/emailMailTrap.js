import "../config/env.js";
import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: process.env.MAILTRAP_HOST,
  port: parseInt(process.env.MAILTRAP_PORT),
  auth: {
    user: process.env.MAILTRAP_USERNAME,
    pass: process.env.MAILTRAP_PASSWORD,
  },
});

const sendEmail = async (to, subject, htmlContent) => {
  const mailOptions = {
    from: '"Trimly" <no-reply@trimly.com>',
    to: to,
    subject: subject,
    html: htmlContent,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log("📧 Email sent to Mailtrap Sandbox:", info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("❌ Email send error:", error);
    return { success: false, error: error.message };
  }
};

export const sendResetPasswordLink = async (email, token) => {
  // Opens the app (trimly://reset-password?token=...&email=...). Override with APP_RESET_URL if needed.
  const resetBase = process.env.APP_RESET_URL || "trimly://reset-password";
  const resetLink = `${resetBase}?token=${token}&email=${encodeURIComponent(email)}`;
  const expiryMinutes = Number(process.env.RESET_TOKEN_EXPIRY_MINUTES) || 15;

  const htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
            <h2 style="color: #1a56db; text-align: center;">Trimly</h2>
            <hr />
            <p>Hello,</p>
            <p>We received a request to reset your password.</p>
            <div style="text-align: center; margin: 30px 0;">
                <a href="${resetLink}" 
                   style="background-color: #1a56db; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-size: 16px;">
                    Reset Password
                </a>
            </div>
            <p style="font-size: 14px; color: #666;">
                Link not opening? In the app choose "I have a reset code" and enter this code:
            </p>
            <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center; margin: 16px 0;">
                ${token}
            </p>
            <p style="font-size: 14px; color: #666;">
                This link will expire in <strong>${expiryMinutes} minutes</strong>.
             </p>
            <p style="font-size: 14px; color: #666;">If you didn't request this, please ignore this email.</p>
            <hr />
            <p style="font-size: 12px; color: #999; text-align: center;">&copy; 2026 Trimly. All rights reserved.</p>
        </div>
    `;

  return sendEmail(email, "Trimly - Reset Password Request", htmlContent);
};


const trimlyMail = (body) => `
        <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
            <h2 style="color: #1a56db; text-align: center;">Trimly</h2>
            <hr />
            ${body}
            <hr />
            <p style="font-size: 12px; color: #999; text-align: center;">&copy; 2026 Trimly. All rights reserved.</p>
        </div>
    `;

export const sendEmailChangeCode = async (email, code, expiryMinutes) =>
  sendEmail(email, "Trimly - Verify your new email", trimlyMail(`
            <p>Enter this code in the app to use this address for your Trimly account:</p>
            <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center;">${code}</p>
            <p style="font-size: 14px; color: #666;">The code expires in <strong>${expiryMinutes} minutes</strong>. If you didn't request this, ignore this email.</p>`));

// Tells the account's (old) address that its email or phone was changed.
export const sendContactChangedNotice = async (email, what) =>
  sendEmail(email, `Trimly - Your ${what} was changed`, trimlyMail(`
            <p>The ${what} of your Trimly account was just changed.</p>
            <p>If this was not you, reset your password now and contact support.</p>`));

// P4-42: tells the owner that the review trend of a salon needs attention.
// No review text or customer names in the mail.
export const sendSentimentAlertEmail = async (email, salonName) => {
  const safeName = String(salonName || "your salon").replace(/[<>&"]/g, "");
  const htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
            <h2 style="color: #1a56db; text-align: center;">Trimly</h2>
            <hr />
            <p>Hello,</p>
            <p>The review trend of <strong>${safeName}</strong> needs attention.</p>
            <p>Open the Trimly app and check the latest reviews of your salon.</p>
            <hr />
            <p style="font-size: 12px; color: #999; text-align: center;">&copy; 2026 Trimly. All rights reserved.</p>
        </div>
    `;
  return sendEmail(email, "Trimly - Your salon's review trend needs attention", htmlContent);
};
