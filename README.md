# SchoolBus Connect

Live school bus tracking for schools. Administrators manage buses, drivers, students and routes. Drivers share their position from a phone. Parents follow the bus on a map and are notified when it approaches, when their child boards and when their child arrives.

| Part | Built with |
| --- | --- |
| Web app (`client/`) | React 19, TypeScript, Vite, Tailwind CSS, Leaflet maps |
| API (`server/`) | Node.js, Express 5, Socket.IO for real-time updates |
| Database | PostgreSQL with Prisma (used in place of the MongoDB named in the original brief) |
| Optional | Firebase Cloud Messaging (push), SMTP (email), OSRM (road-following routes) |

## Quick start

You need **Node.js 20.19 or later** (22 LTS recommended) and npm. Nothing else: development uses an embedded PostgreSQL server that `npm install` downloads.

```bash
npm install
npm run dev
```

Open **http://localhost:5173** and sign in with one of the [demo accounts](#demo-accounts).

`npm run dev` starts three processes:

| Process | Address | What it does |
| --- | --- | --- |
| `db` | `127.0.0.1:5433` | Embedded PostgreSQL 17. Data is kept in `~/.schoolbus-connect/pg-data`; the `schoolbus` database is created as UTF-8. |
| `api` | http://localhost:4000 | Applies database migrations, fills an empty database with demo data, and schedules the day's trips. |
| `web` | http://localhost:5173 | Vite dev server; forwards `/api` and `/socket.io` to the API. |

Development needs no configuration file. To change a setting, copy `server/.env.example` to `server/.env` and edit it.

## Demo accounts

| Role | Email | Password | Account |
| --- | --- | --- | --- |
| Administrator | `admin@schoolbus.com` | `Admin123!` | Amira Belhadj (the whole school) |
| Driver | `driver@schoolbus.com` | `Driver123!` | Karim Haddad, Bus 01 (214 TU 4521), Route A |
| Driver | `driver2@schoolbus.com` | `Driver123!` | Mohamed Trabelsi, Bus 02 (198 TU 7730), Route B |
| Driver | `driver3@schoolbus.com` | `Driver123!` | Sami Gharbi, Bus 03 (221 TU 1088), no route, off duty |
| Parent | `parent@schoolbus.com` | `Parent123!` | Sarra Ben Youssef: Yassine (Route A) and Lina (Route B) |
| Parent | `parent2@` to `parent9@schoolbus.com` | `Parent123!` | The other families on Routes A and B (`parent9` is Yassine and Lina's second parent) |

The demo data also includes 12 students, a fourth bus in maintenance and 40 past trips, so the charts and history pages have content. Today's trips are created automatically.

To be signed in as two roles at once, sign in **without** "Remember me on this device": each browser tab then keeps its own session. A private window also works.

## Walkthrough: the complete trip

Sign in as the administrator in one tab, the driver (`driver@schoolbus.com`) in a second and the parent (`parent@schoolbus.com`) in a third.

| # | Who | Where | What happens |
| --- | --- | --- | --- |
| 1 | Admin | Buses, Drivers, Parents, Students | **Add bus**, **Add driver**, **Add parent**, **Add student**. |
| 2 | Admin | Students | Pick each student's parents in the student form (or the children in a parent's form). |
| 3 | Admin | Routes → **New route** | Place the school, then either turn on **Flexible route** (stops come from the parents' pick-up points) or click the map to add stops, then **Optimise order** and **Auto-fill times**. Assign students to stops and choose the bus; the bus's driver drives the route. |
| 4 | Driver | My trip | Sees today's route, its stops and the students at each stop. |
| 5 | Driver | My trip | Taps **START TRIP**, chooses *Morning · to school* or *Afternoon · home*, and **Live GPS** (or **Demo**, see below). |
| 6 | Driver's phone | | Sends its position every few seconds. The screen stays on and nothing else needs to be tapped while driving. |
| 7 | Parent | Live tracking | Sees 🚌 moving along the route line, with 📍 the child's stop, 🏫 the school, the ETA, the distance and the time of the last update. |
| 8 | Parent | Notifications | *🚌 The bus will arrive at your child's stop in approximately 5 minutes.* |
| 9 | Driver | My trip | Taps **On board** next to the child at the stop (or **Absent**). |
| 10 | Parent | | *✅ Your child has safely boarded the school bus.* |
| 11 | Driver | My trip | At school, taps **Dropped off**, or **Drop off all at school**. |
| 12 | Parent | | *✅ Your child has been dropped off at the school.* |
| 13 | Admin | Live map, Trips | Follows every running trip. Each trip has a detail page with its GPS trace, a replay and the students' statuses. |

On a computer without GPS, use a **Demo** trip: the bus then moves along the route by itself.

## Demo trips and live GPS

- **Live GPS**: positions come only from the driver's phone (the browser's Geolocation API). Each position is checked before it is stored and broadcast. An old position is never re-sent as if it were current: if the phone stops reporting, the driver's GPS indicator turns red within 20 seconds, and parents see *No GPS update from the bus* after `GPS_STALE_AFTER_SEC` seconds.
- **Demo**: for demonstrations and training only. The server moves the bus along the route at 1× to 4× speed. Demo trips are always labelled: a DEMO badge on the driver's screen, a DEMO ribbon on the parent's map, DEMO badges on the admin pages, and `[DEMO]` at the start of every notification title.
- `DEMO_MODE` turns demo trips on. It is **on by default in development and off by default in production**. When it is off, the server refuses to start demo trips and the simulator never runs. Don't turn it on for a school that relies on the app.

## Notifications

These are sent automatically:

| When | Message |
| --- | --- |
| The driver starts the trip | 🚌 Your child's school bus has started its journey! |
| The bus is `GPS_APPROACH_MINUTES` (5) minutes from the child's stop, by the driver's live position and speed | 🚌 The bus will arrive at your child's stop in approximately 5 minutes. Please bring your child down to the pick-up point. |
| The bus reaches the stop | 📍 The school bus has arrived at your child's pickup location. |
| The driver marks the child on board | ✅ Your child has safely boarded the school bus. |
| The bus approaches the school (morning trips) | 🏫 Your child's bus is approaching the school. |
| The driver marks the child dropped off | ✅ Your child has been dropped off at the school. |
| The bus runs 5 minutes or more behind schedule (then again for each further 5 minutes) | ⚠️ Your child's school bus is delayed. New estimated arrival: 07:42. |
| An administrator changes the route | 🔔 The school bus route has been modified. |
| The trip ends | ✅ The school bus trip has been completed. |

Afternoon trips use the matching wording, such as *…your child's drop-off stop… Please be there to meet your child.* and *…dropped off at their stop.* Drivers can also send a delay notice with **Report a delay**, and administrators can send announcements, delays, route and schedule changes from **Send notifications**.

Parents only receive notifications about their own children, and a notification names a child by first name only. Notifications are delivered:

- **in the app**, in real time, with a notification centre and an unread badge (always on);
- **as push notifications** through Firebase Cloud Messaging, if it is configured (see below);
- **by email**, if SMTP is configured and the user turns on email notifications on their Profile page.

## Monthly bus subscriptions

Parents ask for the bus month by month, and the school decides who rides:

1. **Parent:** on **Bus subscription**, a parent asks for the current or the next month for each child. They give a phone number and the pick-up point: they tap the map or use the phone's current location, and can add a landmark for the driver and a message for the school. The pick-up point then stays the same from month to month. It can only change when the family moves: either with *We moved house* when asking for the bus, or with the **We moved house** link next to the child. A new point updates this month's and next month's subscriptions and the route, and the driver and the administrators are told. Points more than 60 km from the school are refused. They can cancel a request while it is waiting. Every administrator is notified.
2. **Administrator:** on **Subscriptions**, the administrator confirms or rejects each request for the selected month. The confirmation dialog shows the phone number and the pick-up point on a map, and suggests the route passing closest to it. On a flexible route the stop comes from the point. On a fixed route the administrator chooses the stop, and the closest one is suggested. A confirmed month can later be cancelled, for example if it isn't paid.
3. **Driver:** the parents are notified of the decision. On confirmation, the driver of that route's bus is notified (🧒 *Lina Ben Youssef rides your bus in December 2026 · stop: Stop 3 (Near Jara Market).*) and the child appears on **My students**, grouped by stop in route order, with the landmark and a button to call the parents. A cancellation removes the child and tells the driver.

**Only subscribed children ride.** A trip includes only the route's children with a confirmed subscription for the trip's month: the driver's list, the pick-up and drop-off checklist, and the trip notifications cover only them. A child who is assigned to a route but not confirmed for the month isn't on the trip, and their parents don't get its notifications. At the start of each month, confirm the requests before the first trip. The approach notification (*🚌 The bus will arrive at your child's stop in approximately 5 minutes.*) still warns parents to get their child ready. Decisions are recorded in the audit log.

## Daily rides

There is one **morning trip** (to school) and one **afternoon trip** (home) a day. Once a trip has been driven, it can't be started again that day.

**Reminder and "not riding today".** About `RIDE_REMINDER_MINUTES` (60) before the bus is due, the parents of every child riding get a reminder. In the morning it uses the child's stop time; in the afternoon, the departure from school. Reminders go out only on school days (`SCHOOL_DAYS`, Monday to Saturday by default), and only once per child and trip:

> ⏰ The bus picks up Omar around 07:01 (in about 60 min). If Omar is not going to school today, tap "Not riding today" in the app so the driver doesn't stop for them.

**Running late.** On the morning trip, until their child is picked up, a parent can tell the driver the child is about 2, 5 or 10 minutes late (once a morning). The driver is notified (⏱️ *Omar Mansour is about 5 minutes late at Stop 1 (Next to the bakery). Please wait for them.*), and the note appears next to the child in the driver's list.

On the **Today** card of their home screen, a parent can mark a child **Not riding today** for the morning or the afternoon trip, and undo it until the trip starts. The driver is notified (🚫 *Youssef Saidi (Stop 1 · Near the mosque) is not taking the morning trip today: no need to stop for them.*), the child is shown crossed out on the driver's list, and is marked absent when the trip starts. Their parents then get no notifications for that trip. If the trip has already started, a child still waiting is marked absent at once.

**Fastest circuit.** Maps show the stops as numbered pins in the order the bus serves them, without drawing a line between them. A trip only serves the stops where a child is riding. On a flexible route the order is the shortest one from where the bus starts in the morning (the driver's position), or from the school in the afternoon. Before starting, the driver's map shows today's circuit from where the phone is. On a fixed route, the administrator's order is kept, without empty stops. The administrator sees each running trip's circuit and the bus moving on **Live map**. A parent sees the bus moving on their home screen.

**Waking the app on Vercel.** Nothing runs on Vercel between requests, so a GitHub Actions workflow (`.github/workflows/tick.yml`) calls `GET /api/cron/tick` every 5 minutes. The tick sends reminders, creates the day's trips, updates flexible routes and checks for offline buses. To turn it on:

1. Set a long random `CRON_SECRET` in the Vercel project settings and redeploy.
2. Add the same value as a repository secret named `CRON_SECRET` (GitHub → Settings → Secrets and variables → Actions).

GitHub may start scheduled runs a few minutes late, so a reminder is still sent if it is up to 5 minutes before the bus is due. GitHub also pauses scheduled workflows after 60 days without commits; re-enable it from the Actions tab. On a single server, all of this runs inside the process and no tick is needed.

## Flexible routes

Routes have no depot. A morning trip starts where the bus is: when the driver presses **Start trip**, the phone's position becomes the start of the route. If the phone has no fix yet, the first GPS position of the trip is used. The *First pick-up* time is when the bus is due at the first stop, and afternoon trips start at the school.

A route is either **fixed**, with stops the administrator draws in the route editor, or **flexible**, turned on with the *Flexible route* switch in the route editor (the default for new routes). The stops of a flexible route are the pick-up points of the children confirmed for the current month:

- Points less than 120 m apart share one stop. The stops are ordered for the shortest drive from the stop furthest from the school to the school, using the same optimisation as *Optimise order*.
- Pick-up and drop-off times are estimated from the morning and afternoon departures (25 km/h on streets about 1.3 times the straight distance, 45 s per stop). The school arrival time follows from them.
- The route is rebuilt when a child is confirmed or cancelled for the current month, before each trip starts, and every new day, which also covers the start of a month. It is never changed while one of its trips is in progress. With `OSRM_URL` set, the line follows the roads.
- Stops are named *Stop 1*, *Stop 2*… with the parent's landmark as their address. On a flexible route a parent sees only their own child's stop and the school, not the other stops or the route line, because those are other families' homes. The driver and administrators see the whole route.

Requests for next month are confirmed ahead of time, but the route changes only when that month starts. Until then, those children are listed on the driver's **My students** page under *Stop planned at the start of the month*.

## Configuration

Settings are environment variables, read from `server/.env`. `server/.env.example` lists all of them with comments.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` turns on the production safeguards. |
| `PORT` | `4000` | Port of the API, and of the web app in production. |
| `DATABASE_URL` | embedded dev database | PostgreSQL connection string. |
| `JWT_SECRET` | dev-only value | Signs sign-in tokens. Required in production, at least 32 characters. |
| `CLIENT_URL` | `http://localhost:5173` | Public address of the web app (comma-separated if several). Allowed by CORS and used in password-reset links. |
| `SCHOOL_NAME` | Horizon International School | Shown in the app and in emails. |
| `SCHOOL_TIMEZONE` | `Africa/Tunis` | Time zone for schedules, ETAs and the school day. |
| `DEMO_MODE` | `true` in dev, `false` in production | Allows demo trips. |
| `SEED_ON_EMPTY` | `true` in dev, `false` in production | Fills an empty database with demo data at startup. |
| `RUN_MIGRATIONS` | `true` | Applies pending database migrations at startup. |
| `GPS_STALE_AFTER_SEC` | `45` | Seconds without a position before the bus is shown as offline. |
| `GPS_MAX_SPEED_KMH` | `150` | Positions implying a faster jump are rejected. |
| `GPS_APPROACH_MINUTES` | `5` | When the "bus is approaching" notification is sent. |
| `MAP_TILE_URL`, `MAP_TILE_ATTRIBUTION` | OpenStreetMap | Map tile server; see [Map tiles](#map-tiles). |
| `OSRM_URL` | empty | Optional routing server; see [Road-following routes](#road-following-routes-osrm). |
| `SMTP_*` | empty | Optional email delivery. |
| `FIREBASE_*` | empty | Optional push notifications. |
| `FORCE_HTTPS` | `false` | Redirects plain HTTP to HTTPS when running behind a TLS proxy. |

## Optional services

### Push notifications (Firebase Cloud Messaging)

1. Create a Firebase project and add a **Web app** to it.
2. Set `FIREBASE_SERVICE_ACCOUNT` to a service-account key: the path to the JSON file, or the JSON itself (*Project settings → Service accounts → Generate new private key*). Keep the file out of version control; `.gitignore` already excludes `firebase-service-account*.json`.
3. Set `FIREBASE_WEB_CONFIG` to the web app's configuration object, as JSON (*Project settings → General → Your apps*).
4. Set `FIREBASE_VAPID_KEY` to the Web Push certificate's public key (*Project settings → Cloud Messaging → Web configuration*).
5. Restart the server. Each user then taps **Enable push** on their Profile page, on each device.

Push notifications need HTTPS. On iPhone and iPad (iOS 16.4 or later), they only work once the user has added the app to the Home Screen (*Share → Add to Home Screen*) and opened it from there.

### Email (SMTP)

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM`. Password-reset emails go to anyone who asks for one; notification emails only to users who turn them on in their Profile.

Without SMTP, password-reset links can't be emailed. In development the link is printed in the API console. In production, configure SMTP, or have an administrator set a new password from the user's account form.

### Road-following routes (OSRM)

Without a routing server, route lines are drawn as straight segments between stops. Set `OSRM_URL` to an [OSRM](https://project-osrm.org/) server and route lines follow the roads, which also makes distances and ETAs more accurate. The server receives the stop coordinates, which are close to children's homes, so use one you run yourself, not a public instance.

### Map tiles

By default the map uses the OpenStreetMap Foundation's public tile server. That is fine for development and evaluation, but its [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) doesn't allow heavy use. For a school rollout, set `MAP_TILE_URL` to a tile provider you have an agreement with (or your own tiles), and `MAP_TILE_ATTRIBUTION` to the credit it requires:

```dotenv
MAP_TILE_URL=https://tiles.example.com/{z}/{x}/{y}.png?key=YOUR_KEY
MAP_TILE_ATTRIBUTION=&copy; OpenStreetMap contributors &copy; Example Maps
```

The server adds the tile host to its Content Security Policy automatically. Restart it after a change.

## Using your own PostgreSQL

Any recent PostgreSQL works (the app is tested with version 17).

1. Create an empty database with UTF-8 encoding.
2. Set `DATABASE_URL` in `server/.env`.
3. Run `npm run dev:app`, which starts the API and the web app without the embedded database.

With Docker, `docker compose up -d` starts PostgreSQL 17 on `localhost:5432` (user, password and database: `schoolbus`). Then use:

```dotenv
DATABASE_URL=postgresql://schoolbus:schoolbus@localhost:5432/schoolbus?schema=public
```

`docker-compose.yml` runs the database only, for development. No container image is provided for the app.

## Deploying to production

**1. Database.** Create an empty PostgreSQL database, on a managed service or your own server, with automatic backups. It holds the trip history and the audit log.

**2. Settings.** In `server/.env` or your hosting platform's settings:

```dotenv
NODE_ENV=production
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/schoolbus?schema=public
JWT_SECRET=paste-the-output-of-openssl-rand-hex-48
CLIENT_URL=https://bus.your-school.tn
SCHOOL_NAME=Your School
SCHOOL_TIMEZONE=Africa/Tunis
FORCE_HTTPS=true
```

Also set `MAP_TILE_URL` (see [Map tiles](#map-tiles)), SMTP and, if you want push notifications, the Firebase settings. `DEMO_MODE` and `SEED_ON_EMPTY` are off by default in production: leave them off. The server refuses to start without a `JWT_SECRET` of at least 32 characters.

**3. Build and start.**

```bash
npm ci
npm run build
npm start
```

`npm start` serves the API, the real-time channel and the built web app on `PORT`. Pending migrations are applied at startup; to run them yourself instead, set `RUN_MIGRATIONS=false` and run `npm run migrate -w server`. Keep the process running with systemd, PM2 or your platform's process manager.

**4. First administrator.**

```bash
npm run create-admin -- --email it@your-school.tn --name "Full Name"
```

It asks for a password (at least 8 characters, including a letter and a number). For scripted setups, pass the password in the `ADMIN_PASSWORD` environment variable instead. Running the command again with the same email resets that administrator's password and signs them out everywhere. All other accounts are created in the app.

**5. HTTPS reverse proxy.** Browsers only allow GPS, push notifications and keeping the screen on for HTTPS sites, so put the app behind a reverse proxy that handles TLS and forwards WebSocket upgrades. The app trusts exactly one proxy in front of it (for client addresses and HTTPS detection), so don't expose `PORT` to the internet directly.

With [Caddy](https://caddyserver.com/), which obtains certificates automatically:

```caddy
bus.your-school.tn {
	reverse_proxy 127.0.0.1:4000
}
```

With nginx:

```nginx
# In the http block
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl;
    server_name bus.your-school.tn;
    # ssl_certificate and ssl_certificate_key ...

    client_max_body_size 3m;  # profile and student photos

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
```

**6. Health check.** `GET /api/health` returns `200` with `{"status":"ok","db":"connected"}`, or `503` when the database can't be reached.

**7. One instance.** Live trip state, the real-time channel and the background jobs (daily trip scheduling, offline detection) run inside the server process. Run a single instance and give it more resources if needed, rather than running several copies.

## Deploying on Vercel with Neon

The repository also runs on [Vercel](https://vercel.com/) with a [Neon](https://neon.com/) PostgreSQL database, with no server of your own. The web app is served as static files. The API and the real-time channel run in one Vercel Function, `api/server.mjs`, which uses [Vercel's WebSocket support](https://vercel.com/docs/functions/websockets).

**1. Project.** Import the GitHub repository in Vercel. `vercel.json` sets the build. Leave the framework preset on "Other" and don't set `NODE_ENV`: the build needs the development dependencies. The Node version (22) comes from `engines` in `package.json`. Fluid compute must be on, which is the default for new projects, because WebSockets require it.

**2. Database.** Add Neon from the Vercel Marketplace (Storage → Neon) and connect it to the project. It sets `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct). Each deployment's build applies pending migrations over the direct connection.

**3. Settings** (Settings → Environment Variables, for Production and Preview):

| Variable | Value |
|---|---|
| `JWT_SECRET` | output of `openssl rand -hex 48`, marked Sensitive |
| `CLIENT_URL` | the site address, e.g. `https://bus.your-school.tn` |
| `SCHOOL_NAME`, `SCHOOL_TIMEZONE` | your school |
| `DEMO_MODE`, `SEED_ON_EMPTY` | `false` |
| `RUN_MIGRATIONS` | `false` (the build already applied them) |

SMTP and Firebase settings are the same as for any other deployment. Redeploy after changing a variable.

**4. First administrator.** From the repository folder on your computer, pull the production settings into a file. Git ignores `*.env` files:

```bash
vercel env pull neon.env --environment=production
```

Delete every line except `DATABASE_URL=` and `DATABASE_URL_UNPOOLED=`. The other values, such as `VERCEL`, switch on production checks this command doesn't need. Then point the command at the file with an absolute path:

```bash
DOTENV_CONFIG_PATH="$PWD/neon.env" npm run create-admin -- --email it@your-school.tn --name "Full Name"
```

In PowerShell, set it first with `$env:DOTENV_CONFIG_PATH="$PWD\neon.env"`. Delete `neon.env` when you're done.

**Differences from a single server:**

- **Several instances.** Vercel may run several copies of the function. They share real-time events through PostgreSQL (the Socket.IO PostgreSQL adapter, over the direct connection). Live trip state is read from the database, and the daily trip schedule is created under a database lock.
- **WebSocket only.** Without sticky sessions, the real-time channel can't fall back to HTTP long-polling. Networks that block WebSockets can't receive live updates.
- **Reconnects.** A connection closes when the function reaches its maximum duration (300 seconds on the Hobby plan). Clients reconnect on their own and reload the current position.
- **Background checks.** The GPS-offline check runs inside function instances that are alive. A driver sharing GPS keeps an instance alive, so it runs during trips. Daily trips are also created when a driver opens the app.
- **Rate limits** are counted per instance, so they are looser than on a single server.
- **Map tiles.** `vercel.json` sets the security headers for the whole site. If you change `MAP_TILE_URL`, add the tile server to `img-src` in its Content-Security-Policy.

## Security and child safety

- Passwords are hashed with bcrypt. Sign-in tokens (JWT) last 12 hours, or 30 days with "Remember me", and stop working when the password changes or the user signs out of all devices.
- Every API route checks the user's role. Parents only see their own children and the bus serving them; drivers only their own bus, route and trips; administrators manage everything. The real-time channel applies the same rules to each bus's live feed. Without signing in, no bus location or student information can be reached.
- Positions are accepted only from the trip's own driver, only while the trip is running. Each one is checked: valid coordinates, accuracy better than 500 m, no impossible jumps. Tracking stops when the trip ends.
- Rate limits protect sign-in, password reset and GPS uploads. Responses carry security headers, including a strict Content Security Policy, and HSTS in production.
- Password-reset links expire after 30 minutes, work once, and are stored hashed.
- The audit log (*Admin → Audit log*) records sign-ins and failed attempts, password changes, changes to accounts, students, buses and routes, trips, and notifications sent.
- Outside services are contacted only as configured: the browser loads map tiles from the tile server. Firebase, SMTP and OSRM are used only when their settings are filled in.

## Known limitations

- **GPS comes from a web page, not a native app.** Phones pause a web page's location updates when the screen turns off or another app comes to the front. While a trip runs, the driver screen keeps the display on and warns the driver if location is blocked or unavailable. Mount the phone and leave the app open. Parents see the bus as offline after `GPS_STALE_AFTER_SEC` seconds without a position. Tracking that continues in the background would need a native app, which isn't included.
- **iPhone push notifications** need iOS 16.4 or later and the app added to the Home Screen.
- **ETAs** are based on the route and the bus's recent speed, not on live traffic.
- **One server instance** (see [Deploying](#deploying-to-production)).
- **Docker** is provided for the development database only.

## Scripts

Run these from the project root.

| Command | What it does |
| --- | --- |
| `npm run dev` | Embedded database, API and web app, reloading on changes |
| `npm run dev:app` | API and web app, for use with your own PostgreSQL |
| `npm run build` | Type-checks the web app and builds it into `client/dist` |
| `npm start` | Production server (API and built web app) |
| `npm run seed` | Resets the database to the demo data (refused when `NODE_ENV=production`) |
| `npm run create-admin -- --email … --name "…"` | Creates an administrator, or resets an administrator's password |
| `npm run typecheck` | Type-checks the web app |
| `npm run migrate -w server` | Applies database migrations |
| `npm run migrate:dev -w server` | Creates a migration after a change to `server/prisma/schema.prisma` |
| `npm run studio -w server` | Opens Prisma Studio to browse the database |

## Project structure

```text
client/                     React web app
  public/                   icons, web app manifest, push service worker
  src/
    pages/                  admin/, driver/, parent/, auth/, shared/
    components/             ui/, map/, charts/, layout/, trip/, admin/, common/
    contexts/               auth, configuration, real-time socket, notifications, theme
    hooks/                  driver GPS, live bus tracking, screen wake lock
    lib/                    API client, types, child status logic, helpers
server/                     Node.js API
  prisma/                   schema.prisma and migrations
  scripts/                  dev-db.js (embedded PostgreSQL), create-admin.js
  src/
    routes/                 REST endpoints, one file per area
    services/               GPS pipeline, trips, notifications, scheduler, demo simulator, audit log
    socket/                 real-time channel and its access rules
    seed/                   demo data
    config/                 settings and database connection
docker-compose.yml          optional PostgreSQL for development
```

## Troubleshooting

- **The embedded database doesn't start ("port 5433 in use").** Another PostgreSQL is probably using the port. Set `EMBEDDED_PG_PORT=5434` in `server/.env` and change the port in `DATABASE_URL` to match, or use your own database with `npm run dev:app`.
- **Resetting the demo data.** Stop the app, run `npm run seed`, and start it again.
- **Live GPS doesn't work when testing on a phone.** Browsers only share location with HTTPS sites (and `localhost`), so a phone opening `http://192.168.x.x:5173` gets no position. Use a Demo trip, or reach the dev server through an HTTPS tunnel.
- **The map stays grey.** The browser can't reach the tile server, often because of a network filter. Check `MAP_TILE_URL`, and restart the server after changing it.
- **"Too many attempts" when signing in.** The sign-in limit was reached (10 attempts per 15 minutes in production). Wait a few minutes and try again.
