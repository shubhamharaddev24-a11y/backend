const nodemailer = require('nodemailer');

const escapeHtml = (val = '') =>
  String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createTransporter = () => {
  const port = parseInt(process.env.EMAIL_PORT, 10) || 587;
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
};

const sendEmail = async (options) => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn('Email skipped: EMAIL_USER or EMAIL_PASS is not configured.');
    return null;
  }

  try {
    const transporter = createTransporter();
    const mailOptions = {
      from: `"CREAGIG Studio" <${process.env.EMAIL_USER}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('Email sent successfully:', info.messageId);
    return info;
  } catch (error) {
    console.error('Email sending failed:', error.message || error);
    throw error;
  }
};

exports.sendLeadNotification = async (lead) => {
  const name = escapeHtml(lead?.name || 'Customer');
  const email = escapeHtml(lead?.email || 'Not provided');
  const phone = escapeHtml(lead?.phone || 'Not provided');
  const subject = escapeHtml(lead?.subject || 'Service Inquiry');
  const messageHtml = escapeHtml(lead?.message || '').replace(/\n/g, '<br>');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden;">
      <div style="background: #090A09; border-bottom: 3px solid #76B900; padding: 20px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">New Enquiry — CREAGIG</h1>
      </div>
      <div style="padding: 20px; background: #f9fafb; color: #111827;">
        <p style="margin: 0 0 12px;"><strong>Name:</strong> ${name}</p>
        <p style="margin: 0 0 12px;"><strong>Email:</strong> ${email}</p>
        <p style="margin: 0 0 12px;"><strong>Phone:</strong> ${phone}</p>
        <p style="margin: 0 0 12px;"><strong>Subject:</strong> ${subject}</p>
        <div style="margin: 14px 0;">
          <strong>Message:</strong>
          <div style="background: #ffffff; padding: 12px; border-left: 4px solid #76B900; margin-top: 6px;">
            ${messageHtml}
          </div>
        </div>
        <p style="margin: 14px 0 0; font-size: 12px; color: #6b7280;">
          Received: ${new Date(lead?.createdAt || Date.now()).toLocaleString('en-IN')}
        </p>
      </div>
      <div style="background: #090A09; color: #d1d5db; padding: 16px; text-align: center; font-size: 12px;">
        <p style="margin: 0; color: #ffffff; font-weight: bold;">CREAGIG</p>
        <p style="margin: 4px 0 0;">Create • Innovate • Connect | Saralgaon, Murbad | https://creagig.com</p>
      </div>
    </div>
  `;

  return await sendEmail({
    to: process.env.EMAIL_USER,
    subject: `New Enquiry: ${lead?.subject || 'CREAGIG'} from ${lead?.name || 'Visitor'}`,
    html,
    text: `New enquiry from ${lead?.name || 'Visitor'} (${lead?.phone || lead?.email || ''}): ${lead?.message || ''}`,
  });
};

exports.sendBookingConfirmation = async (booking) => {
  if (!booking?.customerEmail) return null;

  const serviceName = escapeHtml(booking.service?.name || booking.serviceTitle || 'Creative Service');
  const eventType = escapeHtml(booking.eventType || 'Custom Booking');
  const eventLocation = escapeHtml(booking.eventLocation || 'Maharashtra');
  const eventDuration = escapeHtml(booking.eventDuration || 'Standard');
  const customerName = escapeHtml(booking.customerName || 'Customer');
  const statusLabel = escapeHtml(booking.status || 'NEW');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden;">
      <div style="background: #090A09; border-bottom: 3px solid #76B900; padding: 20px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">Booking Confirmation — CREAGIG</h1>
      </div>
      <div style="padding: 20px; background: #f9fafb; color: #111827;">
        <p>Dear ${customerName},</p>
        <p>Thank you for booking with <strong>CREAGIG</strong>. We have received your request and our studio team is reviewing it:</p>
        <div style="background: #ffffff; padding: 15px; border-radius: 8px; border: 1px solid #e5e7eb; margin: 16px 0;">
          <p style="margin: 0 0 8px;"><strong>Service:</strong> ${serviceName}</p>
          <p style="margin: 0 0 8px;"><strong>Event / Order:</strong> ${eventType}</p>
          <p style="margin: 0 0 8px;"><strong>Date:</strong> ${booking.eventDate ? new Date(booking.eventDate).toLocaleDateString('en-IN') : 'To be confirmed'}</p>
          <p style="margin: 0 0 8px;"><strong>Location:</strong> ${eventLocation}</p>
          <p style="margin: 0 0 8px;"><strong>Duration:</strong> ${eventDuration}</p>
          <p style="margin: 0;"><strong>Estimated Total:</strong> ₹${booking.totalPrice?.toLocaleString('en-IN') || 'To be confirmed'}</p>
        </div>
        <p><strong>Status:</strong> <span style="color: #5E9400; font-weight: bold;">${statusLabel}</span></p>
        <p>Our team will review and reach out shortly. Track live updates anytime in your dashboard at https://creagig.com.</p>
      </div>
      <div style="background: #090A09; color: #d1d5db; padding: 16px; text-align: center; font-size: 12px;">
        <p style="margin: 0; color: #ffffff; font-weight: bold;">CREAGIG — Shubham Photos &amp; Vighnahartha Photo Studio</p>
        <p style="margin: 6px 0 0;">Phone / WhatsApp: +91 88303 31309 | https://creagig.com</p>
      </div>
    </div>
  `;

  return await sendEmail({
    to: booking.customerEmail,
    subject: 'Booking Confirmation — CREAGIG',
    html,
    text: `Thank you for booking with CREAGIG! Service: ${booking.service?.name || booking.serviceTitle || 'Creative Service'}. We will contact you shortly.`,
  });
};

exports.sendBookingStatusUpdate = async (booking) => {
  if (!booking?.customerEmail) return null;

  const serviceName = escapeHtml(booking.service?.name || booking.serviceTitle || 'Creative Service');
  const customerName = escapeHtml(booking.customerName || 'Customer');
  const statusLabel = escapeHtml((booking.status || 'UPDATED').toUpperCase());

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden;">
      <div style="background: #090A09; border-bottom: 3px solid #76B900; padding: 20px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">Booking Status Update</h1>
      </div>
      <div style="padding: 20px; background: #f9fafb; color: #111827;">
        <p>Dear ${customerName},</p>
        <p>Your booking on <strong>CREAGIG</strong> has been updated:</p>
        <div style="background: #ffffff; padding: 15px; border-radius: 8px; border: 1px solid #e5e7eb; margin: 16px 0;">
          <p style="margin: 0 0 8px;"><strong>Booking ID:</strong> ${escapeHtml(booking._id)}</p>
          <p style="margin: 0 0 8px;"><strong>Service:</strong> ${serviceName}</p>
          <p style="margin: 0 0 8px;"><strong>Event Date:</strong> ${booking.eventDate ? new Date(booking.eventDate).toLocaleDateString('en-IN') : 'TBD'}</p>
          <p style="margin: 0;"><strong>New Status:</strong> <span style="color: #5E9400; font-weight: bold;">${statusLabel}</span></p>
        </div>
        <p>Visit your client dashboard at https://creagig.com for full details or call +91 88303 31309.</p>
      </div>
      <div style="background: #090A09; color: #d1d5db; padding: 16px; text-align: center; font-size: 12px;">
        <p style="margin: 0; color: #ffffff; font-weight: bold;">CREAGIG</p>
        <p style="margin: 4px 0 0;">Create • Innovate • Connect | https://creagig.com</p>
      </div>
    </div>
  `;

  return await sendEmail({
    to: booking.customerEmail,
    subject: `CREAGIG Booking Update — ${statusLabel}`,
    html,
    text: `Your CREAGIG booking (${booking._id}) status has been updated to: ${statusLabel}`,
  });
};
