# Reservas · Bonito Michoacán

Reservation, waitlist and floor management system for **Bonito Michoacán Mexican Restaurant**,
3715 S Decatur Blvd, Las Vegas, NV 89103 · (702) 257-6810.

- `/` · guest booking (3 steps) with an optional SMS opt-in
- `/manage?token=…` · guest manages or cancels their reservation (link sent by SMS)
- `/hostessview` · hostess: walk-ins, phone reservations, waitlist, floor plan, blackout days
- `/managerview` · manager dashboard
- `/privacy.html`, `/terms.html`, `/sms-opt-in.html` · legal pages required for Twilio A2P 10DLC

Stack: React + Vite, Supabase (Postgres + Realtime), Netlify (hosting + Functions), Twilio (SMS).

## Setup for a new environment

### 1. Supabase
1. Create a new project for Bonito.
2. In **SQL Editor**, run all of `supabase/schema.sql` (tables, RLS, grants, Realtime).
3. Copy from **Project Settings → API**: Project URL, `anon` key and `service_role` key.

### 2. Twilio (Bonito's own account)
1. Create a **Messaging Service** and a phone number.
2. Register A2P 10DLC (Brand + Campaign). For the campaign use:
   - Privacy Policy: `https://<domain>/privacy.html`
   - Terms: `https://<domain>/terms.html`
   - Opt-in proof / Call to action: `https://<domain>/sms-opt-in.html`
   - Sample messages: copy them from `netlify/functions/send-sms.js`.
3. Copy the Account SID, Auth Token and Messaging Service SID.

### 3. Netlify
1. **Add new site → Import from Git** → `joner1166/reservas-bonito`.
   Build: `npm run build`, publish: `dist`. Both are already set in `netlify.toml`.
2. In **Site configuration → Environment variables**, add every variable in `.env.example`.
3. Set the custom domain. The SMS manage link uses Netlify's `URL` automatically,
   or `SITE_URL` if you set it.

### Local development
```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

## Restaurant settings (in code)
- Hours: `RESTAURANT_HOURS` in `src/App.jsx`, mirrored in `netlify/functions/availability.js`
  and `netlify/functions/edit-reservation.js`. Keep all three in sync.
- Capacity and limits: `MAX_RESERVATIONS_PER_HOUR`, `RESTAURANT_CAPACITY`, `MAX_CLIENT_GUESTS` in `src/App.jsx`.
- Tables and zones: `FLOOR_CONFIG` in `src/App.jsx`.
- Hostess and manager PINs: `HOSTESS_PASSWORD`, `MANAGER_PASSWORD` in `src/App.jsx`.

## Demo data
Fills the database with fictional guests for today + 6 days (reservations, waitlist,
seated, cancelled, occupied tables with servers). Demo phones use the fictional
+1 702-555 range, so they never text a real person.
```bash
node --env-file=.env.local scripts/demo-data.mjs seed    # refresh the demo (run on demo day)
node --env-file=.env.local scripts/demo-data.mjs clear   # remove all demo data before going live
```
