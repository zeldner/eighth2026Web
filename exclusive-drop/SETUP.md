# Exclusive Drop: Setup

Requirements: Node.js 20.19+ (or 22.12+) and either Docker Desktop or a MongoDB Atlas account.
Run all commands from the `exclusive-drop` folder.

## 1. Database

### Option A: local MongoDB with Docker

```
docker compose up -d --wait
```

Copy `server/.env.example` to `server/.env`. The default values already match this database.

### Option B: MongoDB Atlas

1. Create a free cluster at <https://www.mongodb.com/atlas>.
2. Under **Database Access**, create a user with a strong password.
3. Under **Network Access**, add your current IP address.
4. Click **Connect > Drivers** and copy the connection string.
5. In `server/.env`, set `MONGO_URI` to that string and add the database name before the `?`:
   `mongodb+srv://<username>:<password>@<cluster-host>/exclusive_drop?retryWrites=true&w=majority`

URL-encode any special characters in the password. Never commit real credentials to Git.

## 2. Install and seed

```
npm install --prefix server
npm install --prefix client
cd server
npm run seed
```

`npm run seed` **deletes all existing orders** and inserts 3 samples, leaving 2 of the 5 spots free.
Use `npm run seed -- 5` for the sold-out state. For Atlas, add `--force`: `npm run seed -- 3 --force`.

## 3. Run

Use two terminals:

```
cd server
npm run dev
```

```
cd client
npm run dev
```

The app opens at <http://localhost:3005>. The API runs at <http://127.0.0.1:5000>.

To use the Hono server instead, stop the Express server (both use port 5000), create
`serverNewHono/.env` in the same way, then run `npm install` and `npm run dev` in `serverNewHono`.

## Troubleshooting

| Message | Fix |
| --- | --- |
| `ECONNREFUSED 127.0.0.1:27017` | Start Docker Desktop, then run `docker compose up -d --wait` |
| `querySrv ENOTFOUND` | The Atlas hostname is wrong or the cluster no longer exists |
| `EADDRINUSE ... 5000` | Another server is already using port 5000; stop it first |

Stop the database with `docker compose down`. Adding `-v` also deletes its data.
