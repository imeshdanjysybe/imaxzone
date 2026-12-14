const { Resend } = require("resend");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();
const resend = new Resend(process.env.RESEND_API_KEY);

let FROM = process.env.EMAIL_FROM || "IMAXZONE <noreply@imaxzone.my.id>";
let ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@imaxzone.com";
let FRONTEND_URL = process.env.FRONTEND_URL || "https://imaxzone.my.id";

async function logEmail(toEmail, subject, template, status, error) {
  try {
    await prisma.emailLog.create({
      data: { toEmail, subject, template, status, error: error || null }
    });
  } catch (e) { console.error("Email log failed:", e.message); }
}

async function sendEmail(to, subject, html, templateName) {
  let tpl = templateName || "custom";
  try {
    const result = await resend.emails.send({ from: FROM, to: [to], subject, html });
    await logEmail(to, subject, tpl, "sent", null);
    return { success: true, id: result.id };
  } catch (err) {
    console.error("Resend send failed:", err.message);
    await logEmail(to, subject, tpl, "failed", err.message);
    return { success: false, error: err.message };
  }
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, function(c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function baseTemplate(title, bodyHtml) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;background:#f4f6fb;margin:0;padding:0}.wrap{max-width:560px;margin:0 auto;padding:32px 16px}.card{background:#fff;border-radius:16px;padding:32px;box-shadow:0 4px 20px rgba(0,0,0,.06)}.brand{font-size:1.4rem;font-weight:900;color:#2563FF;letter-spacing:.06em;margin-bottom:6px}.brand span{color:#00D9FF}h1{color:#0B1228;font-size:1.5rem;margin:18px 0 12px}p{color:#3b4560;line-height:1.7;margin:10px 0}.btn{display:inline-block;background:linear-gradient(100deg,#2563FF,#6D28D9);color:#fff !important;padding:13px 22px;border-radius:10px;text-decoration:none;font-weight:700;margin:18px 0}.box{background:#f4f6fb;border-radius:10px;padding:16px;margin:16px 0}.footer{text-align:center;color:#8792ab;font-size:.78rem;margin-top:22px}</style></head><body><div class="wrap"><div class="card"><div class="brand">IMAX<span>ZONE</span></div><h1>' + escapeHtml(title) + '</h1>' + bodyHtml + '</div><div class="footer">© ' + new Date().getFullYear() + ' IMAXZONE. All rights reserved.</div></div></body></html>';
}

async function sendOTPEmail(email, code, purpose, name) {
  let purposeText = purpose === "login" ? "complete your sign in" : "verify your account";
  const html = baseTemplate("Your Verification Code",
    '<p>Hi ' + escapeHtml(name || "there") + ',</p>' +
    '<p>Use this code to ' + purposeText + '. It expires in 10 minutes.</p>' +
    '<div style="text-align:center;margin:25px 0;"><div style="font-size:36px;font-weight:900;letter-spacing:8px;color:#2563FF;padding:20px;background:#f4f6fb;border-radius:12px;display:inline-block;">' + code + '</div></div>' +
    '<p>If you did not request this, ignore this email.</p>'
  );
  return sendEmail(email, "IMAXZONE Code: " + code, html, "otp_" + purpose);
}

async function sendOrderConfirmation(order, user) {
  const html = baseTemplate("Order received", '<p>Hi ' + escapeHtml(user.name || "there") + ',</p><p>We received your VPS order <strong>#' + escapeHtml(order.orderNumber) + '</strong>.</p><p>Our team will review your order shortly.</p>');
  return sendEmail(user.email, "Order received #" + order.orderNumber, html, "order_confirmation");
}

async function sendPaymentLink(order, user, link) {
  const html = baseTemplate("Payment link ready", '<p>Hi ' + escapeHtml(user.name || "there") + ',</p><p>Your order <strong>#' + escapeHtml(order.orderNumber) + '</strong> is approved. Please pay here:</p><p><a class="btn" href="' + link + '">Pay Now</a></p>');
  return sendEmail(user.email, "Pay for order #" + order.orderNumber, html, "payment_link");
}

async function sendPaymentReceived(order, user) {
  const html = baseTemplate("Payment received", '<p>Hi ' + escapeHtml(user.name || "there") + ',</p><p>We received your payment for order <strong>#' + escapeHtml(order.orderNumber) + '</strong>. Your VPS is being provisioned.</p>');
  return sendEmail(user.email, "Payment received #" + order.orderNumber, html, "payment_received");
}

async function sendAdminNewOrder(order, user) {
  const html = baseTemplate("New order received", '<p><strong>#' + escapeHtml(order.orderNumber) + '</strong> from ' + escapeHtml(user.email) + '.</p><p>Amount: $' + order.priceUsd + '</p>');
  return sendEmail(ADMIN_EMAIL, "New order #" + order.orderNumber, html, "admin_new_order");
}

async function sendPasswordReset(user, resetUrl) {
  const html = baseTemplate("Reset Password", '<p><a class="btn" href="' + resetUrl + '">Reset password</a></p>');
  return sendEmail(user.email, "Reset your IMAXZONE password", html, "password_reset");
}

async function sendVpsDetails(order, user) {
  const html = baseTemplate("Your VPS is Ready!", '<p>Hi ' + escapeHtml(user.name || "there") + ',</p><p>Server IP: ' + escapeHtml(order.serverIp || "N/A") + '</p><p>Username: ' + escapeHtml(order.serverUser || "root") + '</p><p>Password: ' + escapeHtml(order.serverPass || "N/A") + '</p>');
  return sendEmail(user.email, "VPS Setup Details - #" + order.orderNumber, html, "vps_details");
}

async function sendContactMessage(name, email, message) {
  const html = baseTemplate("New Contact Message", '<p><strong>Name:</strong> ' + escapeHtml(name) + '</p><p><strong>Email:</strong> ' + escapeHtml(email) + '</p><p><strong>Message:</strong> ' + escapeHtml(message) + '</p>');
  return sendEmail(ADMIN_EMAIL, "Contact Form: " + name, html, "contact_form");
}


async function sendWelcomeEmail(user) {
  let displayName = user.name;
  if (!displayName) displayName = "there";

  const html = baseTemplate(
    "Welcome to IMAXZONE!",
    "<p>Hi " + escapeHtml(displayName) + ",</p>" +
    "<p>Your IMAXZONE account has been successfully created. Welcome aboard!</p>" +
    "<div class='box'>" +
    "<p style='margin:4px 0;'><strong>Email:</strong> " + escapeHtml(user.email) + "</p>" +
    "<p style='margin:4px 0;'><strong>Status:</strong> Free Member</p>" +
    "<p style='margin:4px 0;'><strong>Account ID:</strong> #" + user.id + "</p>" +
    "</div>" +
    "<p>You can now:</p>" +
    "<ul style='color:#3b4560;line-height:1.9;'>" +
    "<li>Place VPS orders from your dashboard</li>" +
    "<li>Manage your support tickets</li>" +
    "<li>Upgrade to Premium or VIP membership</li>" +
    "</ul>" +
    "<p><a class='btn' href='" + FRONTEND_URL + "/#dashboard'>Go to your dashboard</a></p>" +
    "<p>If you have any questions, reach out to our team on Telegram: <a href='https://t.me/imaxxzz'>@imaxxzz</a></p>" +
    "<p>— IMAXZONE Team</p>"
  );
  return sendEmail(user.email, "Welcome to IMAXZONE", html, "welcome");
}

module.exports = {
  sendOrderConfirmation,
  sendPaymentLink,
  sendPaymentReceived,
  sendAdminNewOrder,
  sendPasswordReset,
  sendVpsDetails,
  sendContactMessage,
  sendOTPEmail,
  sendWelcomeEmail
};
