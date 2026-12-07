const { createClient } = require("@supabase/supabase-js");

const MAX_EDIT_GUESTS = 35;
const OVER_CAPACITY_MESSAGE =
  "For parties over 35 people please call us at (702) 257-6810 and we will make sure to properly accommodate your request.";
const SLOT_MINUTES = 15;
const LAST_RESERVATION_BUFFER = 0;

// Mirrors RESTAURANT_HOURS in src/App.jsx (0=Sun ... 6=Sat). Netlify Functions
// here are standalone CommonJS files with no shared import from src/, so this
// is intentionally duplicated rather than imported.
const RESTAURANT_HOURS = {
  0: { open: "07:00", close: "22:00" },
  1: { open: "07:00", close: "22:00" },
  2: { open: "07:00", close: "22:00" },
  3: { open: "07:00", close: "22:00" },
  4: { open: "07:00", close: "22:00" },
  5: { open: "07:00", close: "23:00" },
  6: { open: "07:00", close: "23:00" },
};

function minutesFromHHMM(hhmm) {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function getDayHours(dateISO) {
  const [y, m, d] = String(dateISO).split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return RESTAURANT_HOURS[dow] || null;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}
// Netlify Functions run in UTC, which is several hours ahead of Las Vegas —
// using new Date() directly would roll "today" over to tomorrow every
// evening (Vegas time) and wrongly reject valid same-day edits as "in the
// past." Compute "today" in the restaurant's own timezone instead.
function todayISO() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = {};
  parts.forEach((p) => { map[p.type] = p.value; });
  return `${map.year}-${map.month}-${map.day}`;
}

function isTimeWithinHours(dateISO, timeHHMM) {
  const hours = getDayHours(dateISO);
  if (!hours) return false;
  const requested = minutesFromHHMM(timeHHMM);
  const open = minutesFromHHMM(hours.open);
  const lastSlot = minutesFromHHMM(hours.close) - LAST_RESERVATION_BUFFER;
  return requested >= open && requested <= lastSlot && requested % SLOT_MINUTES === 0;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method Not Allowed" }) };
  }

  let payload = {};
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON" }) };
  }

  const { token, guests, dateISO, timeHHMM, notes } = payload;
  if (!token) return { statusCode: 400, body: JSON.stringify({ error: "Missing token" }) };

  const guestsNum = Number(guests);
  if (!Number.isInteger(guestsNum) || guestsNum < 1) {
    return { statusCode: 400, body: JSON.stringify({ error: "Please enter a valid number of guests." }) };
  }
  if (guestsNum > MAX_EDIT_GUESTS) {
    return { statusCode: 400, body: JSON.stringify({ error: OVER_CAPACITY_MESSAGE }) };
  }
  if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return { statusCode: 400, body: JSON.stringify({ error: "Please choose a valid date." }) };
  }
  if (dateISO < todayISO()) {
    return { statusCode: 400, body: JSON.stringify({ error: "Please choose a date that isn't in the past." }) };
  }
  if (!timeHHMM || !/^\d{2}:\d{2}$/.test(timeHHMM)) {
    return { statusCode: 400, body: JSON.stringify({ error: "Please choose a valid time." }) };
  }
  const notesTrimmed = typeof notes === "string" ? notes.trim().slice(0, 500) : "";

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: "Server misconfigured" }) };
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  try {
    const { data: reservation, error: fetchError } = await supabase
      .from("reservations")
      .select("status")
      .eq("cancel_token", token)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!reservation) {
      return { statusCode: 404, body: JSON.stringify({ error: "Reservation not found." }) };
    }
    if (reservation.status !== "reserved") {
      return { statusCode: 409, body: JSON.stringify({ error: "This reservation can no longer be edited." }) };
    }

    if (!isTimeWithinHours(dateISO, timeHHMM)) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "That time is outside our operating hours. Please choose another time or call us." }),
      };
    }

    const { data: blackoutRows, error: blackoutError } = await supabase
      .from("blackout_dates")
      .select("start_time,end_time")
      .eq("date_iso", dateISO);

    if (blackoutError) throw blackoutError;

    const requestedMins = minutesFromHHMM(timeHHMM);
    const isBlocked = (blackoutRows || []).some((b) => {
      if (!b.start_time) return true; // full-day blackout (closed or walk-in only)
      const start = minutesFromHHMM(b.start_time);
      const end = minutesFromHHMM(b.end_time);
      return requestedMins >= start && requestedMins < end;
    });

    if (isBlocked) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "That time is not available. Please choose another time or call us." }),
      };
    }

    const { data, error } = await supabase
      .from("reservations")
      .update({ guests: guestsNum, dateISO, timeHHMM, notes: notesTrimmed || null })
      .eq("cancel_token", token)
      .eq("status", "reserved")
      .select("firstName,dateISO,timeHHMM,guests,notes")
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return { statusCode: 409, body: JSON.stringify({ error: "This reservation can no longer be edited." }) };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    };
  } catch (err) {
    console.error("edit-reservation error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: "Something went wrong." }) };
  }
};
