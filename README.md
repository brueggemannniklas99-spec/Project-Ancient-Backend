# Chapter3Launcher Backend

A small account API for Chapter3Launcher using Node.js, Express and PostgreSQL.

## API routes

- `GET /` — service information
- `GET /health` — checks database connectivity
- `POST /api/auth/register` — create an account
- `POST /api/auth/login` — log in
- `GET /api/auth/me` — get the current account (requires `Authorization: Bearer <accessToken>`)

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
6. Run `npm start`.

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

## Notes

- Passwords are hashed with bcrypt; plaintext passwords are never stored.
- This API creates Chapter3Launcher accounts only. It does not provide Fortnite/Epic authentication or guarantee compatibility with any particular game build.
- This is a starter account service. Before opening public registration widely, add email verification, account recovery, monitoring, and an admin process.
