# Chapter3Launcher Backend

A small account API for Chapter3Launcher using Node.js, Express and PostgreSQL.

## API routes

- `GET /` — service information
- `GET /health` — checks database connectivity
- `POST /api/auth/register` — create an account
- `POST /api/auth/login` — log in
- `GET /api/auth/me` — get the current account (requires `Authorization: Bearer <accessToken>`)
- `GET /api/stats`, `GET /api/matches/pending` — the launcher's Stats page (requires Bearer token)
- `GET /api/shop` — returns `{vbucks, refreshesAt, items}` for the signed-in account (Bearer token)
- `POST /api/shop/purchase` `{itemId}` — buys an item for the signed-in account (Bearer token)
- Admin only (the signed-in account's own `isAdmin` flag is checked server-side on every call):
  - `GET /api/admin/players?q=search`
  - `PATCH /api/admin/players/:id` `{vbucks,wins,kills,matches,kd,level}`
  - `POST /api/admin/players/:id/ban` / `/unban` / `/promote` / `/demote`
  - `DELETE /api/admin/players/:id`
- `POST /api/admin/bootstrap` `{key,email}` — no session needed, just the `ADMIN_SETUP_KEY`
  from your server's environment
- Cosmetics (admin only):
  - `GET    /api/admin/cosmetics`
  - `POST   /api/admin/cosmetics` `{name,type,rarity,section,price,imageUrl,inShop}`
  - `PATCH  /api/admin/cosmetics/:id` (any of the same fields)
  - `DELETE /api/admin/cosmetics/:id`
  - `POST   /api/admin/shop/refresh-timer` `{hours}` — sets when the launcher's shop
    countdown says it refreshes next (display only; it doesn't change which
    items are shown - toggle `inShop` on each item for that)

### Register request

```json
{
  "username": "ExampleUser",
  "email": "user@example.com",
  "password": "use-a-long-unique-password"
}
```

### Login request

```json
{
  "email": "user@example.com",
  "password": "use-the-account-password"
}
```

Successful registration and login return an eight-hour access token. The launcher should store it using Windows-protected storage and send it as a Bearer token. A logout in this first version means deleting the locally stored token.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Create a `.env` file based on `.env.example`.
4. Set `DATABASE_URL` to your PostgreSQL connection string.
5. Set `JWT_SECRET` to a random secret of at least 32 characters.
6. Optionally set `ADMIN_SETUP_KEY` (see "Admin role" below).
7. Run `npm start`. On startup it adds the admin/ban/stats columns to
   `launcher_users` automatically if they're not already there - safe to
   run against an existing database.

## Deploy on Render

1. Push this repository to GitHub.
2. In Render, create a PostgreSQL database.
3. Create a **Web Service** and connect this GitHub repository.
4. Set **Runtime** to Node.
5. Set **Build Command** to `npm install`.
6. Set **Start Command** to `npm start`.
7. Add environment variables:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = the PostgreSQL **Internal Database URL** from your Render database
   - `JWT_SECRET` = a long random value (at least 32 characters)
8. Deploy. Test `/health` on your service URL.

Keep `.env` out of GitHub. Never put database credentials or `JWT_SECRET` in the WPF launcher. If you are under 18, ask a parent or trusted adult to help with account billing and public deployment settings.

## Changing the backend's port (local PC only)

On Render, leave `PORT` alone - the platform assigns it and your public URL
doesn't change regardless. This is for running the backend on your own PC.

1. Start the server with `Start-Backend.bat` instead of `npm start` - it
   restarts the server automatically whenever it exits, which is what makes
   a saved port change actually take effect.
2. In the launcher's Admin > Server tab, enter a new port and click Save.
3. Click **Restart server now** (or just close/reopen the batch window).
   A Node process can't rebind its own listening port while running, so the
   new port only applies after this restart.

Admin-only endpoints: `GET /api/admin/server-settings`,
`PATCH /api/admin/server-settings` `{port}`, `POST /api/admin/server/restart`.

## Cosmetics

Your own items only. Add them from the launcher's Admin > Cosmetics tab (or
the endpoints above directly): a name, a type (Outfit/Pickaxe/Glider/...),
a rarity, a section, a price, and optionally an image URL you host yourself.
Nothing here stores, serves, or references any other game's copyrighted
character models, textures, or names - nothing to add here without your own
art or text.

Only items with `inShop: true` show up in the launcher's Item Shop for
players; the rest sit in your library unlisted until you flip that on.
Buying an item is an atomic database transaction - a player can't end up
owning something twice or going negative on V-Bucks even if they double-
click Buy or two requests land at the same instant.

## Admin role

The **first account ever registered** on a fresh database is made admin
automatically - so register your own account before telling anyone else the
server is up. You can also set an `ADMIN_USERNAME` environment variable to a
specific username; whoever has that username is always made (or kept) admin,
whether their account already existed or they're about to register. An admin account can list players, edit their V-Bucks/stats,
ban or unban, promote or demote other admins, and delete accounts, all
through the endpoints above - there is no way for an admin to log in as or
act as a different account; it's a flag this server checks on every request,
not shared credentials.

If the auto-admin account is ever deleted or demoted by mistake, promote a
different account using the setup key from your environment:
```
curl -X POST https://your-service-url/api/admin/bootstrap \
  -H "Content-Type: application/json" \
  -d "{\"key\":\"YOUR_ADMIN_SETUP_KEY\",\"email\":\"the@account.com\"}"
```

## Notes

- Passwords are hashed with bcrypt; plaintext passwords are never stored.
- This API creates Chapter3Launcher accounts only. It does not provide Fortnite/Epic authentication or guarantee compatibility with any particular game build.
- This is a starter account service. Before opening public registration widely, add email verification, account recovery, monitoring, and an admin process.
