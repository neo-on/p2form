#!/bin/bash
# ============================================
# Sets up the P2 Form App on an Ubuntu/Debian droplet.
# Run as the user the app should run as:  bash deploy-vps.sh
#
# Safe to run again: it only adds what is missing, then restarts the app.
# After this first setup, updates come from GitHub (.github/workflows/deploy.yml).
# ============================================

set -euo pipefail
cd "$(dirname "$0")"
APP_DIR=$PWD

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  echo "Created .env. Fill it in (nano .env), then run this script again."
  exit 1
fi

echo "[1/6] Swap space"
# Without swap, npm ci on a small droplet can run out of memory and take the app down too.
ram_mb=$(awk '/^MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
free_mb=$(df --output=avail -m / | tail -n 1)
if [ -n "$(tail -n +2 /proc/swaps)" ] || [ -e /swapfile ]; then
  echo "Already set up"
elif [ "$ram_mb" -ge 2000 ] || [ "$free_mb" -lt 3000 ]; then
  echo "Skipped: ${ram_mb} MB RAM, ${free_mb} MB free disk"
else
  sudo fallocate -l 1G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile > /dev/null
  if sudo swapon /swapfile; then
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab > /dev/null
    # Swap is a safety net here, not something to use while RAM is free.
    echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-p2form-swap.conf
    sudo sysctl -q vm.swappiness=10
  else
    sudo rm /swapfile
    echo "Skipped: this server does not allow a swap file"
  fi
fi

echo "[2/6] Node.js"
if ! command -v node > /dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
  sudo apt-get clean
fi
echo "Node $(node -v)"
# An existing Node is not upgraded, because other apps on the server may use it.
need=$(sed -n 's/.*"node": *">=\([0-9.]*\)".*/\1/p' package.json)
if [ "$(printf '%s\n' "$need" "$(node -p process.versions.node)" | sort -V | head -n 1)" != "$need" ]; then
  echo "The app needs Node $need or newer. Upgrade it (see README.md), then run this script again."
  exit 1
fi

echo "[3/6] PM2"
command -v pm2 > /dev/null || sudo npm install -g pm2

echo "[4/6] Dependencies"
# The marker is shared with deploy.yml, which skips the installation in the same way.
lock=$(git rev-parse HEAD:package-lock.json)
if [ "$(cat node_modules/.lock-id 2> /dev/null || true)" = "$lock" ]; then
  echo "Unchanged"
else
  npm ci --omit=dev --no-audit --no-fund
  echo "$lock" > node_modules/.lock-id
fi

echo "[5/6] Log rotation"
mkdir -p logs
if [ -d /etc/logrotate.d ]; then
  sed "s#__APP_DIR__#$APP_DIR#; s#__USER__#$(id -un) $(id -gn)#" logrotate.conf |
    sudo tee /etc/logrotate.d/p2form > /dev/null
  echo "Installed /etc/logrotate.d/p2form"
else
  echo "Skipped: logrotate is not installed (sudo apt-get install logrotate)"
fi

echo "[6/6] Starting the app"
# Deleting first applies every setting; a reload would keep the old exec mode.
pm2 delete p2-form-app --silent || true
pm2 start ecosystem.config.js --env production
# Start PM2, and with it the app, when the server boots.
sudo env "PATH=$PATH" "$(command -v pm2)" startup systemd -u "$(id -un)" --hp "$HOME" > /dev/null
pm2 save

for _ in $(seq 20); do
  sleep 2
  if curl -fs -m 5 -o /dev/null http://127.0.0.1:3000/healthz; then
    echo
    echo "The app is running on 127.0.0.1:3000. Next steps, see README.md:"
    echo "  1. Nginx and HTTPS"
    echo "  2. Give NSWS this server's public IP for whitelisting: curl -4 ifconfig.me"
    echo "  3. npm run nsws:check"
    exit 0
  fi
done
echo "The app is not healthy (is MongoDB reachable?). See: pm2 logs p2-form-app --lines 50"
exit 1
