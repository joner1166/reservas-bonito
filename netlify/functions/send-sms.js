const twilio = require("twilio");

const BRAND = "Bonito Michoacan";

// Netlify sets URL to the site's primary URL (custom domain once connected).
// SITE_URL can override it explicitly if needed.
function siteUrl() {
  return (process.env.SITE_URL || process.env.URL || "").replace(/\/+$/, "");
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  let payload = {};
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Invalid JSON" };
  }

  const { type = "confirm", phone, firstName, dateLabel, timeLabel, guests, cancel_token } = payload;

  if (!phone) return { statusCode: 400, body: "Phone required" };

  const name = (firstName || "").trim() || "there";

  const base = siteUrl();
  const manageLink = cancel_token && base
    ? `${base}/manage?token=${encodeURIComponent(cancel_token)}`
    : null;

  const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

  let messageBody = "";

  switch (type) {
    case "waitlist":
      messageBody =
        `${BRAND}\n\n` +
        `Hola ${name}! You're on our waitlist.\n\n` +
        `Party of ${guests ?? ""}.\n\n` +
        `We'll text you as soon as your table is ready. Gracias for your patience!\n\n` +
        `Msg & data rates may apply. Reply STOP to opt-out, HELP for help.`;
      break;

    case "table_ready":
      messageBody =
        `${BRAND}\n\n` +
        `Your table is ready, ${name}!\n\n` +
        `Please check in with the hostess within 10 minutes to hold your table.\n\n` +
        `Buen provecho! Reply STOP to opt-out.`;
      break;

    case "confirm":
    default:
      messageBody =
        `${BRAND}\n\n` +
        `Reservation Confirmed!\n\n` +
        `Hola ${name}, we can't wait to host you.\n\n` +
        `Date: ${dateLabel || ""}\n` +
        `Time: ${timeLabel || ""}\n` +
        `Guests: ${guests ?? ""}\n\n` +
        (manageLink ? `Need to make changes? Manage or cancel your reservation: ${manageLink}\n\n` : "") +
        `Reply STOP to opt-out, HELP for help.`;
      break;
  }

  try {
    await client.messages.create({
      body: messageBody,
      messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID,
      to: phone,
    });
    return { statusCode: 200, body: JSON.stringify({ success: true }) };
  } catch (error) {
    console.error("Twilio Error:", error);
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }
};
