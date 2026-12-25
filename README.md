# P2 Form — NSWS Sugar Mill Portal

A web application for sugar mills to file the monthly P2 return with the National Single Window System (NSWS) through its `saveP2Data` API.

Express, EJS and MongoDB Atlas. In production it runs behind nginx on a small DigitalOcean droplet, managed by PM2.

## Run it locally

Needs Node 20.19 or newer (22 recommended) and a MongoDB database.

```bash
npm install
cp .env.example .env     # then fill it in, see "Environment variables"
npm start                # http://localhost:3000
npm test                 # uses its own temporary MongoDB
```

There are no built-in accounts. Register on `/register`, then approve the account: set `isApproved` to `true` on its document in the `users` collection in MongoDB Atlas. Every new account needs this step.

## Environment variables

| Variable | Description |
|----------|-------------|
| `MONGODB_URI` | MongoDB Atlas connection string |
| `SESSION_SECRET` | Long random string that signs the session cookies |
| `PORT` | Server port, default 3000. nginx and the deployment expect 3000 |
| `HOST` | Address to listen on, default all. `ecosystem.config.js` sets `127.0.0.1`, see "Nginx and HTTPS" |
| `NSWS_API_URL` | NSWS `saveP2Data` endpoint |
| `NSWS_ACCESS_ID`, `NSWS_ACCESS_SECRET`, `NSWS_API_KEY` | NSWS credentials. **Put the values in double quotes:** an unquoted `#` starts a comment and cuts the value off |
| `NSWS_PAYLOAD_SHAPE` | Empty: the format of the NSWS sample request, where each entry of `fieldResponses` is wrapped in its own array. `flat`: the previous format without the wrapping |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | Email for password resets |

Restart the app after changing `.env`: `pm2 restart p2-form-app`

## Check the NSWS connection

```bash
npm run nsws:check
```

Reports whether the NSWS settings are complete and whether NSWS answers this server. It does not file anything. Run it after changing the settings and before the first real filing.

NSWS only accepts requests from whitelisted servers. Send the NSWS team the server's public IP (`curl -4 ifconfig.me`), your domain, and the SWS ID, project number, and plant name and code as registered.

## Set up a droplet

On Ubuntu or Debian, as root:

```bash
git clone <your-repo> /root/p2form && cd /root/p2form
bash deploy-vps.sh       # creates .env and stops
nano .env                # fill it in
bash deploy-vps.sh       # installs and starts everything
```

The script adds a 1 GB swap file on servers with less than 2 GB RAM, installs Node 22 and PM2 if they are missing, sets up log rotation and starts the app. It is safe to run again.

### Nginx and HTTPS

Under PM2 the app only listens on `127.0.0.1:3000`, so nginx is the only way in and `http://SERVER_IP:3000` does not work. HTTPS is required: the login cookie is only sent over it.

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx
sudo cp nginx.conf /etc/nginx/sites-available/p2form
sudo sed -i 's/yourdomain.com/YOUR.DOMAIN/' /etc/nginx/sites-available/p2form
sudo ln -sf /etc/nginx/sites-available/p2form /etc/nginx/sites-enabled/p2form
sudo nginx -t && sudo certbot --nginx -d YOUR.DOMAIN
```

Use the same commands to apply a changed `nginx.conf`, after saving a copy of the installed file. Certbot then offers to reinstall the existing certificate. Deployments do not touch the nginx configuration.

### Automatic deployment

Every push to `main` runs the tests and then deploys that commit (`.github/workflows/deploy.yml`). Changes to Markdown files and to PDF or HTML files in the root directory do not trigger it. Repository secrets:

| Secret | Value |
|--------|-------|
| `SERVER_IP` | IP address of the droplet |
| `SERVER_USER` | SSH user, default `root` |
| `SERVER_SSH_KEY` or `SERVER_PASSWORD` | SSH login |
| `APP_DIR` | Directory of the app, default `/root/p2form` |

- The server needs the Node version from `engines` in `package.json`. With an older one the workflow run stops before changing anything; see "Droplet maintenance" for the upgrade.
- Dependencies are only installed when `package-lock.json` changed, and beside the running version. If that fails, the site is not touched.
- If the new version does not become healthy (`/healthz`), the previous one is restored and the workflow run fails.
- To go back to an older version, re-run its workflow run in the Actions tab (GitHub allows this for 30 days).
- The app is unavailable for a few seconds while it restarts, and for up to 40 seconds when somebody is just sending a return, because that request is allowed to finish.
- Invoices, tests and workflows are not checked out on the server.

## Droplet maintenance

```bash
pm2 status                                      # is it running?
pm2 logs p2-form-app --lines 50                 # recent logs, older ones are in logs/
curl -s http://127.0.0.1:3000/healthz           # {"status":"ok","db":true}
df -h / && free -m                              # disk and memory
```

Freeing disk space. The last two commands affect the whole server, not only this app:

```bash
npm cache clean --force
sudo apt-get clean
sudo journalctl --vacuum-size=100M
```

Upgrading Node to 22 (support for Node 20 ended in April 2026). This restarts every app that PM2 runs:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
pm2 update
```

Run a single instance in fork mode, as `ecosystem.config.js` does. The protection against filing a return twice only works within one process.

## Run with Docker

```bash
cp .env.example .env && nano .env
docker compose up -d --build
docker compose exec p2-form-app node utils/nswsCheck.js
```

The container listens on `127.0.0.1:3000` only, so it needs nginx in front of it as described above.
