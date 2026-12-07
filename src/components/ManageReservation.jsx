import { useEffect, useState } from "react";

/**
 * ManageReservation — standalone, token-scoped page linked from the
 * confirmation SMS. Shows exactly one reservation (the one matching the
 * token in the URL) and offers two actions: Cancel, or Edit guests/time.
 * Talks only to the manage-reservation/cancel/edit-reservation Netlify
 * Functions — never touches Supabase directly, so it has no visibility
 * into anything beyond that single reservation.
 *
 * Route: /manage?token=...
 */

const MAX_EDIT_GUESTS = 35;
const RESTAURANT_PHONE_DISPLAY = "(702) 257-6810";
const RESTAURANT_PHONE_TEL = "7022576810";
const OVER_CAPACITY_MESSAGE =
  `For parties over 35 people please call us at ${RESTAURANT_PHONE_DISPLAY} and we will make sure to properly accommodate your request.`;
const SLOT_MINUTES = 15;

// Renders an error message as plain text, except when it's the over-capacity
// message, where the phone number becomes a tappable tel: link.
function renderErrorMessage(msg) {
  if (!msg || !msg.includes(RESTAURANT_PHONE_DISPLAY)) return msg;
  const idx = msg.indexOf(RESTAURANT_PHONE_DISPLAY);
  const before = msg.slice(0, idx);
  const after = msg.slice(idx + RESTAURANT_PHONE_DISPLAY.length);
  return (
    <>
      {before}
      <a href={`tel:${RESTAURANT_PHONE_TEL}`} style={{ color: "inherit", textDecoration: "underline", fontWeight: 600 }}>
        {RESTAURANT_PHONE_DISPLAY}
      </a>
      {after}
    </>
  );
}

function pad2(n) {
  return String(n).padStart(2, "0");
}
function minutesFromHHMM(hhmm) {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}
function hhmmFromMinutes(mins) {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  return `${pad2(h)}:${pad2(m)}`;
}
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function formatDateLabel(dateISO) {
  const [y, m, d] = String(dateISO).split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(dt);
}
function formatTimeLabel(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  const dt = new Date(2000, 0, 1, h, m, 0);
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(dt);
}

// Builds the real list of pickable time slots for a date, using the
// availability the Netlify Function returned (operating hours + any
// blackout windows) — never shows a past slot, a walk-in-only/closed
// slot, or an hour outside service. The function is still the real
// authority on submit; this is just for the dropdown.
function computeAvailableSlots(dateISO, availability) {
  if (!availability || !availability.open || !availability.close) return [];
  const open = minutesFromHHMM(availability.open);
  const close = minutesFromHHMM(availability.close);
  const blocks = availability.blocks || [];
  const isBlocked = (mins) =>
    blocks.some((b) => mins >= minutesFromHHMM(b.start_time) && mins < minutesFromHHMM(b.end_time));
  let earliest = open;
  if (dateISO === todayISO()) {
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    earliest = Math.max(open, Math.ceil(nowMins / SLOT_MINUTES) * SLOT_MINUTES);
  }
  const slots = [];
  for (let mins = earliest; mins <= close; mins += SLOT_MINUTES) {
    if (!isBlocked(mins)) slots.push(hhmmFromMinutes(mins));
  }
  return slots;
}

const STATUS_MESSAGES = {
  cancelled: "This reservation has already been cancelled.",
  seated: "This reservation has already been seated — we hope you enjoyed your visit!",
  no_show: "This reservation is no longer active.",
  waitlist: "This reservation is no longer active.",
};

export default function ManageReservation() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get("token"));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reservation, setReservation] = useState(null);
  const [mode, setMode] = useState("summary"); // 'summary' | 'edit'
  const [actionResult, setActionResult] = useState(null); // null | 'cancelled' | 'updated'
  const [editGuests, setEditGuests] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [availability, setAvailability] = useState(null);

  useEffect(() => {
    if (!token) {
      setLoadError("This link is missing information and can't be used. Please use the link from your text message, or call us.");
      setLoading(false);
      return;
    }
    fetch(`/.netlify/functions/manage-reservation?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "This reservation could not be found.");
        setReservation(body);
        setEditGuests(String(body.guests ?? ""));
        setEditDate(body.dateISO || "");
        setEditTime(body.timeHHMM || "");
        setEditNotes(body.notes || "");
      })
      .catch((err) => setLoadError(err.message || "Something went wrong."))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    if (mode !== "edit" || !editDate) return;
    setAvailability(null);
    fetch(`/.netlify/functions/availability?date=${encodeURIComponent(editDate)}`)
      .then((res) => res.json())
      .then((data) => setAvailability(data))
      .catch(() => setAvailability({ open: null, close: null, fullDayBlocked: false, blocks: [] }));
  }, [mode, editDate]);

  useEffect(() => {
    if (mode !== "edit" || !availability) return;
    const slots = computeAvailableSlots(editDate, availability);
    if (slots.length > 0 && !slots.includes(editTime)) {
      setEditTime(slots[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availability, editDate]);

  const handleCancel = async () => {
    if (!window.confirm("Are you sure you want to cancel this reservation?")) return;
    setSaving(true);
    setEditError("");
    try {
      const res = await fetch("/.netlify/functions/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong.");
      setActionResult("cancelled");
    } catch (err) {
      setEditError(err.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async () => {
    setEditError("");
    const guestsNum = parseInt(editGuests, 10);
    if (!Number.isInteger(guestsNum) || guestsNum < 1) {
      setEditError("Please enter a valid number of guests.");
      return;
    }
    if (guestsNum > MAX_EDIT_GUESTS) {
      setEditError(OVER_CAPACITY_MESSAGE);
      return;
    }
    if (availability?.fullDayBlocked || !editTime) {
      setEditError("Please choose an available date and time, or call us.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/.netlify/functions/edit-reservation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, guests: guestsNum, dateISO: editDate, timeHHMM: editTime, notes: editNotes }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong.");
      setReservation((prev) => ({ ...prev, guests: body.guests, dateISO: body.dateISO, timeHHMM: body.timeHHMM, notes: body.notes }));
      setActionResult("updated");
      setMode("summary");
    } catch (err) {
      setEditError(err.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="sr-page">
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,600;1,500&family=Jost:wght@300;400;500;600&display=swap');`}</style>
        <div className="sr-client-col">
          <img src="/logo.png" alt="Bonito Michoacán" className="sr-logo" />
          <div className="sr-client-divider" />
          <main className="sr-card">
            <section className="sr-form" style={{ textAlign: "center", color: "oklch(70% 0.02 90)", fontFamily: "'Jost',sans-serif" }}>
              Loading your reservation...
            </section>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="sr-page">
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,600;1,500&family=Jost:wght@300;400;500;600&display=swap');`}</style>
      <div className="sr-client-col">
        <img src="/logo.png" alt="Bonito Michoacán" className="sr-logo" />
        <div className="sr-client-divider" />
        <main className="sr-card">
          <section className="sr-form">
            {loadError ? (
              <div style={{ textAlign: "center" }}>
                <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: "1.6rem", color: "oklch(97% 0.01 90)", marginBottom: 14 }}>
                  We couldn't find that reservation
                </div>
                <div style={{ color: "oklch(70% 0.02 90)", fontFamily: "'Jost',sans-serif", marginBottom: 24 }}>{loadError}</div>
                <a href="/" className="sr-btn sr-btnPrimary" style={{ display: "inline-block", textDecoration: "none" }}>
                  Make a Reservation
                </a>
              </div>
            ) : actionResult === "cancelled" ? (
              <div style={{ textAlign: "center" }}>
                <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: "1.8rem", color: "oklch(97% 0.01 90)", marginBottom: 14 }}>
                  Reservation Cancelled
                </div>
                <div style={{ color: "oklch(70% 0.02 90)", fontFamily: "'Jost',sans-serif", marginBottom: 24 }}>
                  Your reservation has been successfully cancelled. We hope to see you another time!
                </div>
                <a href="/" className="sr-btn sr-btnPrimary" style={{ display: "inline-block", textDecoration: "none" }}>
                  Make a New Reservation
                </a>
              </div>
            ) : reservation.status !== "reserved" ? (
              <div style={{ textAlign: "center" }}>
                <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: "1.6rem", color: "oklch(97% 0.01 90)", marginBottom: 14 }}>
                  Reservation Not Active
                </div>
                <div style={{ color: "oklch(70% 0.02 90)", fontFamily: "'Jost',sans-serif", marginBottom: 24 }}>
                  {STATUS_MESSAGES[reservation.status] || "This reservation is no longer active."}
                </div>
                <a href="/" className="sr-btn sr-btnPrimary" style={{ display: "inline-block", textDecoration: "none" }}>
                  Make a Reservation
                </a>
              </div>
            ) : mode === "summary" ? (
              <div>
                <div style={{ textAlign: "center", marginBottom: 28 }}>
                  <div style={{ fontSize: 12, letterSpacing: 5, color: "oklch(78% 0.13 190)", textTransform: "uppercase", marginBottom: 14, fontFamily: "'Jost',sans-serif" }}>
                    Manage Reservation
                  </div>
                  <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: "1.8rem", color: "oklch(97% 0.01 90)" }}>
                    {reservation.firstName} {reservation.lastName}
                  </div>
                </div>
                <div className="sr-summary" style={{ marginBottom: 28 }}>
                  <div className="sr-summaryTitle">
                    {formatDateLabel(reservation.dateISO)} · {formatTimeLabel(reservation.timeHHMM)} · {reservation.guests} guests
                  </div>
                  {reservation.notes && (
                    <div style={{ marginTop: 10, fontSize: "0.85rem", color: "oklch(70% 0.02 90)", fontFamily: "'Jost',sans-serif" }}>
                      Special requests: {reservation.notes}
                    </div>
                  )}
                </div>
                {actionResult === "updated" && (
                  <div style={{ textAlign: "center", color: "oklch(65% 0.15 145)", fontFamily: "'Jost',sans-serif", marginBottom: 20 }}>
                    Your reservation has been updated.
                  </div>
                )}
                {editError && (
                  <div style={{ margin: "0 0 20px", padding: "12px 16px", background: "oklch(30% 0.06 190 / 0.3)", border: "1px solid oklch(65% 0.12 190 / 0.4)", borderRadius: 12, color: "oklch(82% 0.1 190)", fontSize: "0.88rem", textAlign: "center", fontWeight: 500 }}>
                    {renderErrorMessage(editError)}
                  </div>
                )}
                <div style={{ display: "flex", gap: 12 }}>
                  <button
                    type="button"
                    className="sr-btn"
                    onClick={() => { setEditError(""); setMode("edit"); }}
                    disabled={saving}
                  >
                    Edit Reservation
                  </button>
                  <button
                    type="button"
                    className="sr-btn"
                    style={{ color: "oklch(70% 0.14 28)", borderColor: "oklch(60% 0.14 28 / 0.5)" }}
                    onClick={handleCancel}
                    disabled={saving}
                  >
                    {saving ? "Cancelling..." : "Cancel Reservation"}
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div style={{ textAlign: "center", marginBottom: 24 }}>
                  <div style={{ fontSize: 12, letterSpacing: 5, color: "oklch(78% 0.13 190)", textTransform: "uppercase", marginBottom: 14, fontFamily: "'Jost',sans-serif" }}>
                    Edit Reservation
                  </div>
                </div>
                {editError && (
                  <div style={{ margin: "0 0 20px", padding: "12px 16px", background: "oklch(30% 0.06 190 / 0.3)", border: "1px solid oklch(65% 0.12 190 / 0.4)", borderRadius: 12, color: "oklch(82% 0.1 190)", fontSize: "0.88rem", textAlign: "center", fontWeight: 500 }}>
                    {renderErrorMessage(editError)}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 20, marginBottom: 24 }}>
                  <div className="sr-field">
                    <label className="sr-fieldLabel">Guests</label>
                    <input
                      className="sr-input"
                      type="number"
                      min="1"
                      value={editGuests}
                      onChange={(e) => setEditGuests(e.target.value)}
                    />
                  </div>
                  <div className="sr-field">
                    <label className="sr-fieldLabel">Date</label>
                    <input
                      className="sr-input"
                      type="date"
                      value={editDate}
                      min={todayISO()}
                      onChange={(e) => setEditDate(e.target.value)}
                    />
                  </div>
                  {!availability ? (
                    <div style={{ color: "oklch(70% 0.02 90)", fontFamily: "'Jost',sans-serif", fontSize: "0.9rem" }}>
                      Checking availability...
                    </div>
                  ) : availability.fullDayBlocked ? (
                    <div style={{ padding: "12px 15px", background: "oklch(30% 0.06 190 / 0.3)", border: "1px solid oklch(65% 0.12 190 / 0.4)", borderRadius: 8, color: "oklch(82% 0.1 190)", fontSize: "0.85rem", lineHeight: 1.6 }}>
                      {availability.fullDayType === "walkin_only"
                        ? "We're only accepting walk-ins on this date — please call us to adjust your reservation."
                        : "We're closed on this date. Please choose another date or call us."}
                    </div>
                  ) : (
                    <div className="sr-field">
                      <label className="sr-fieldLabel">Time</label>
                      <select className="sr-input" value={editTime} onChange={(e) => setEditTime(e.target.value)}>
                        {computeAvailableSlots(editDate, availability).map((slot) => (
                          <option key={slot} value={slot}>{formatTimeLabel(slot)}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="sr-field">
                    <label className="sr-fieldLabel">Special Requests / Notes</label>
                    <textarea
                      className="sr-textarea"
                      placeholder="Let us know about any special accommodations you need"
                      value={editNotes}
                      maxLength={500}
                      onChange={(e) => setEditNotes(e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12 }}>
                  <button type="button" className="sr-btn" onClick={() => { setEditError(""); setMode("summary"); }} disabled={saving}>
                    Back
                  </button>
                  <button
                    type="button"
                    className="sr-btn sr-btnPrimary"
                    onClick={handleEditSubmit}
                    disabled={saving || !availability || availability.fullDayBlocked}
                  >
                    {saving ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </main>
        <div style={{ marginTop: 28, fontSize: 12, letterSpacing: "0.5px", color: "oklch(45% 0.015 90)", textAlign: "center" }}>
          © 2026 Software developed by joner1166 all rights reserved
        </div>
      </div>
    </div>
  );
}
