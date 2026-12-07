// Demo data for Bonito Michoacán.
//
//   node --env-file=.env.local scripts/demo-data.mjs seed    # clear old demo rows, then create fresh ones (today + 6 days)
//   node --env-file=.env.local scripts/demo-data.mjs clear   # remove all demo rows
//
// Demo rows are identified by phone numbers +1702555xxxx (fictional 555 range)
// so they never reach a real person and can be removed safely.
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const DEMO_PHONE_PREFIX = "+1702555";
const DAYS = 7;
const TZ = "America/Los_Angeles";
const DEMO_SERVERS = ["ANA 🌺", "LUIS 🌵", "SOFIA 🦋"];

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

function laDateISO(offsetDays) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

let phoneSeq = 1000;
const phone = () => `${DEMO_PHONE_PREFIX}${String(phoneSeq++).padStart(4, "0")}`;

const RESERVATIONS = [
  { firstName: "MARIA", lastName: "GONZALEZ", guests: 4, timeHHMM: "08:30", source: "online", celebration: "None", dietary: "None", notes: "Brunch familiar, ¡queremos probar el menudo!" },
  { firstName: "JAMES", lastName: "CARTER", guests: 2, timeHHMM: "12:30", source: "online", celebration: "Anniversary", dietary: "None", notes: "Quiet table if possible" },
  { firstName: "LUPITA", lastName: "RAMIREZ", guests: 8, timeHHMM: "13:00", source: "phone", celebration: "Birthday", dietary: "None", notes: "Traen pastel, cumpleaños de la abuela" },
  { firstName: "DAVID", lastName: "NGUYEN", guests: 3, timeHHMM: "17:30", source: "online", celebration: "None", dietary: "Gluten Free", notes: null },
  { firstName: "SOFIA", lastName: "HERNANDEZ", guests: 6, timeHHMM: "18:00", source: "online", celebration: "Graduation", dietary: "None", notes: "Graduación UNLV 🎓" },
  { firstName: "EMILY", lastName: "JOHNSON", guests: 2, timeHHMM: "18:30", source: "online", celebration: "None", dietary: "Vegetarian", notes: null },
  { firstName: "ROBERTO", lastName: "MENDOZA", guests: 10, timeHHMM: "19:00", source: "phone", celebration: "Other", dietary: "None", notes: "Cena de empresa, una sola cuenta" },
  { firstName: "ASHLEY", lastName: "BROWN", guests: 4, timeHHMM: "19:30", source: "online", celebration: "Birthday", dietary: "Shellfish Allergy", notes: "Allergic to shrimp" },
  { firstName: "CARLOS", lastName: "VEGA", guests: 5, timeHHMM: "20:00", source: "online", celebration: "None", dietary: "None", notes: "Silla para bebé, por favor" },
];

const SEATED = [
  { firstName: "JORGE", lastName: "CASTILLO", guests: 4, timeHHMM: "17:00", source: "online", minutesAgo: 70 },
  { firstName: "KAREN", lastName: "MILLER", guests: 2, timeHHMM: "17:15", source: "walkin", minutesAgo: 55 },
  { firstName: "ALEJANDRO", lastName: "RIOS", guests: 6, timeHHMM: "17:30", source: "phone", minutesAgo: 40, celebration: "Birthday" },
  { firstName: "MICHAEL", lastName: "DAVIS", guests: 3, timeHHMM: "17:45", source: "walkin", minutesAgo: 20 },
];

const WAITLIST = [
  { firstName: "ANDREA", lastName: "TORRES", guests: 2, minutesAgo: 18, estimated_wait: 15 },
  { firstName: "KEVIN", lastName: "WILSON", guests: 5, minutesAgo: 9, estimated_wait: 25 },
  { firstName: "PATRICIA", lastName: "LOPEZ", guests: 3, minutesAgo: 3, estimated_wait: 20 },
];

const CANCELLED = [
  { firstName: "BRIAN", lastName: "SMITH", guests: 2, timeHHMM: "19:00", source: "online", cancelled_by: "client" },
  { firstName: "VERONICA", lastName: "SALAZAR", guests: 4, timeHHMM: "20:30", source: "phone", cancelled_by: "hostess" },
];

// Occupied tables shown on the floor plan, with assigned servers.
const OCCUPIED_TABLES = [
  ["ROOM1-1", [DEMO_SERVERS[0]]], ["ROOM1-2", [DEMO_SERVERS[0]]], ["ROOM1-5", [DEMO_SERVERS[1]]],
  ["ROOM1-8", [DEMO_SERVERS[1]]], ["ROOM1-14", [DEMO_SERVERS[2]]], ["ROOM2-21", [DEMO_SERVERS[2]]],
  ["ROOM2-31", [DEMO_SERVERS[0], DEMO_SERVERS[1]]], ["BAR-B3", [DEMO_SERVERS[2]]], ["BAR-B5", [DEMO_SERVERS[2]]],
];

async function clear() {
  const { error, count } = await db.from("reservations").delete({ count: "exact" }).like("phone", `${DEMO_PHONE_PREFIX}%`);
  if (error) throw error;
  const ev = await db.from("table_events").delete({ count: "exact" }).in("server_name", DEMO_SERVERS);
  if (ev.error) throw ev.error;
  const ts = await db.from("table_status").update({ status: "av", server_names: [] }).neq("id", "");
  if (ts.error) throw ts.error;
  console.log(`cleared: ${count ?? 0} demo reservations, ${ev.count ?? 0} table events, tables reset to available`);
}

async function seed() {
  await clear();
  const rows = [];
  const events = [];
  const now = Date.now();
  for (let day = 0; day < DAYS; day++) {
    const dateISO = laDateISO(day);
    const base = { dateISO, email: null, sms_opt_in: false };
    for (const r of RESERVATIONS) {
      rows.push({ ...base, ...r, phone: phone(), status: "reserved", cancel_token: randomUUID(),
        email: r.source === "online" ? `${r.firstName.toLowerCase()}@example.com` : null, sms_opt_in: r.source === "online" });
    }
    for (const s of SEATED) {
      rows.push({ ...base, celebration: "None", dietary: "None", notes: null, ...s, minutesAgo: undefined,
        phone: phone(), status: "seated", seated_at: new Date(now - s.minutesAgo * 60000).toISOString() });
    }
    for (const w of WAITLIST) {
      const t = new Date(now - w.minutesAgo * 60000);
      rows.push({ ...base, celebration: "None", dietary: "None", notes: null, firstName: w.firstName, lastName: w.lastName,
        guests: w.guests, estimated_wait: w.estimated_wait, phone: phone(), status: "waitlist", source: "walkin",
        cancel_token: randomUUID(), timeHHMM: new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(t),
        checked_in_at: t.toISOString() });
    }
    for (const c of CANCELLED) {
      rows.push({ ...base, celebration: "None", dietary: "None", notes: null, ...c, phone: phone(), status: "cancelled", cancel_token: randomUUID() });
    }
    for (const [tableId, servers] of OCCUPIED_TABLES) {
      for (const s of servers) events.push({ table_id: tableId, server_name: s, date_iso: dateISO });
    }
  }
  for (const r of rows) delete r.minutesAgo;

  const ins = await db.from("reservations").insert(rows);
  if (ins.error) throw ins.error;
  const ev = await db.from("table_events").insert(events);
  if (ev.error) throw ev.error;
  const ts = await db.from("table_status").upsert(OCCUPIED_TABLES.map(([id, servers]) => ({ id, status: "occ", server_names: servers })));
  if (ts.error) throw ts.error;
  console.log(`seeded ${rows.length} demo reservations across ${DAYS} days (${laDateISO(0)} → ${laDateISO(DAYS - 1)}), ${events.length} table events, ${OCCUPIED_TABLES.length} occupied tables`);
}

const cmd = process.argv[2];
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (run with --env-file=.env.local)");
  process.exit(1);
}
if (cmd === "seed") await seed();
else if (cmd === "clear") await clear();
else { console.error("usage: demo-data.mjs seed|clear"); process.exit(1); }
