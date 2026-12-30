#!/usr/bin/env bash
# Deploy zewex-tools to the server. Usage: bash deploy/deploy.sh (Git Bash on Windows, or Terminal on Mac)
# Needs only ssh + tar locally: the code goes over ssh as a tar stream, rsync --delete runs on the server.
set -euo pipefail
HOST=root@45.67.130.161  # новый сервер с 16.12.2026 (старый 159.69.234.194)
KEY=~/.ssh/fastvps_ed25519
APP=/var/www/zewex_tools_usr/data/app
WEBROOT=/var/www/zewex_tools_usr/data/www/zewex.tools
STAGE=/root/zewex-deploy-src
LOCK=/var/lock/zewex-deploy.lock
SSH="ssh -i $KEY -o BatchMode=yes -o ServerAliveInterval=30"
EXCLUDES=(--exclude=node_modules --exclude=.next --exclude=.git --exclude=.env)
cd "$(dirname "$0")/.."
# CRLF from a Windows checkout breaks shell scripts and unit files on the server: stop before sending anything.
# (git, not grep: grep in Git Bash for Windows matches \r in every file)
CRLF=$(git ls-files -co --exclude-standard --eol | awk '$2 == "w/crlf" || $2 == "w/mixed" { print $NF }')
if [ -n "$CRLF" ]; then
  echo "Files with CRLF line endings (need LF, see .gitattributes):"; echo "$CRLF"; exit 1
fi
# Two deploys at once break node_modules and .next (2026-10-22, 2026-10-24: a parallel npm ci under another build ended in a dead portal).
# So the whole server part (upload, rsync, install, build, restart) runs in ONE ssh session under one server-side lock,
# shared with /root/zewex-rebuild.sh: a second deploy waits for the first one, or gives up with exit 2 after 45 min
# (a deploy with a fresh database dump takes 20-25 min, and several chats deploy on the same day).
# The script goes as a bash -c argument because stdin carries the tar stream.
REMOTE_SCRIPT=$(cat <<REMOTE
set -euo pipefail
exec 9>$LOCK
if ! flock -n 9; then
  echo "[\$(date +%T)] Идёт другой деплой: жду окончания другого деплоя… (до 45 мин)"
  flock -w 2700 9 || { echo "Другой деплой не закончился за 45 мин, выхожу."; exit 2; }
  echo "[\$(date +%T)] Другой деплой закончился, продолжаю."
fi
# A deploy from an older deploy.sh (no lock) may still be running: wait for it too. bash -c lines are skipped: they hold this script's own text.
waited=0
while ps -eo args | grep -v -e '^bash -c' -e grep | grep -qE 'npm (ci|install)|next build|rsync -a --delete|zewex-backup-db'; do
  [ \$waited -eq 0 ] && echo "[\$(date +%T)] На сервере идёт установка/сборка без блокировки: жду окончания другого деплоя…"
  [ \$waited -ge 900 ] && { echo "Не закончилась за 15 мин, выхожу."; exit 2; }
  sleep 10; waited=\$((waited + 10))
done
rm -rf $STAGE && mkdir -p $STAGE
tar -xzf - -C $STAGE --no-same-owner
exec </dev/null
rsync -a --delete ${EXCLUDES[*]} $STAGE/ $APP/
rm -rf $STAGE
cd $APP
chown -R zewex_tools_usr:zewex_tools_usr .
# Backups: script + daily cron (03:30), and one dump right before any schema change.
install -m 755 deploy/backup-db.sh /usr/local/bin/zewex-backup-db
printf '30 3 * * * root /usr/local/bin/zewex-backup-db daily >> /var/log/zewex-backup.log 2>&1\n' > /etc/cron.d/zewex-tools-backup
chmod 644 /etc/cron.d/zewex-tools-backup
# Pins photo cache: capped at 5 GB, least recently read files go first (04:40).
install -m 755 deploy/prune-photo-cache.sh /usr/local/bin/zewex-prune-photo-cache
printf '0 3 * * * root /usr/local/bin/zewex-prune-photo-cache 5 >> /var/log/zewex-prune.log 2>&1\n' > /etc/cron.d/zewex-tools-prune
chmod 644 /etc/cron.d/zewex-tools-prune
# Рейтинг просмотров у конкурентов за прошлый месяц: 1-го числа в 05:15 (около получаса, страница «Просмотры» в Новостях).
install -m 755 deploy/news-views.sh /usr/local/bin/zewex-news-views
printf '15 5 1 * * root /usr/local/bin/zewex-news-views >> /var/log/zewex-news-views.log 2>&1\n' > /etc/cron.d/zewex-news-views
chmod 644 /etc/cron.d/zewex-news-views
/usr/local/bin/zewex-backup-db predeploy
# Reproducible install: npm ci when a lockfile is committed, otherwise npm install and bring the lockfile back.
if [ -f package-lock.json ]; then
  sudo -u zewex_tools_usr -H npm ci --no-audit --no-fund --silent
else
  sudo -u zewex_tools_usr -H npm install --no-audit --no-fund --silent
fi
# Schema sync WITHOUT --accept-data-loss: a change that would drop data fails the deploy instead of running.
# Хранилище файлов сервиса пинов (nginx отдаёт его как /files/)
install -d -o zewex_tools_usr -g zewex_tools_usr -m 755 /var/www/zewex_tools_usr/data/storage/pins/{runs,photos,examples,previews,fonts}
install -d -o zewex_tools_usr -g zewex_tools_usr -m 755 /var/www/zewex_tools_usr/data/storage /var/www/zewex_tools_usr/data/storage/articles /var/www/zewex_tools_usr/data/storage/blog /var/www/zewex_tools_usr/data/storage/info
chown zewex_tools_usr:zewex_tools_usr /var/www/zewex_tools_usr/data/storage
sudo -u zewex_tools_usr -H npx prisma db push --skip-generate
sudo -u zewex_tools_usr -H npx prisma generate >/dev/null
sudo -u zewex_tools_usr -H node prisma/seed.mjs
sudo -u zewex_tools_usr -H npx next build 2>&1 | tail -3
# Заливка в Pinterest: сборка ZIP агента (node.exe + dist + зависимости) в storage/uploader/agent — не роняет деплой при сбое
sudo -u zewex_tools_usr -H bash scripts/uploader/build-agent.sh 2>&1 | tail -2 || echo "agent build failed (portal deployed anyway)"
# standalone needs static + public next to it, and nginx serves static straight from the web root
rm -rf .next/standalone/.next/static .next/standalone/public
cp -r .next/static .next/standalone/.next/static
cp -r public .next/standalone/public
mkdir -p $WEBROOT/_next
rm -rf $WEBROOT/_next/static
cp -r .next/static $WEBROOT/_next/static
cp -r public/. $WEBROOT/
chown -R zewex_tools_usr:zewex_tools_usr $WEBROOT .next
install -m 644 deploy/zewex-tools.service /etc/systemd/system/zewex-tools.service
install -m 644 deploy/zewex-worker.service /etc/systemd/system/zewex-worker.service
install -m 644 deploy/zewex-worker-canvas.service /etc/systemd/system/zewex-worker-canvas.service
install -m 644 deploy/nginx.includes /etc/nginx/fastpanel2-sites/zewex_tools_usr/zewex.tools.includes
systemctl daemon-reload
systemctl enable --now zewex-tools >/dev/null
systemctl enable --now zewex-worker >/dev/null
systemctl enable --now zewex-worker-canvas >/dev/null
# воркер останавливается мягко (SIGTERM, до 90 с): дорабатывает текущие задачи или возвращает их в очередь
systemctl restart zewex-worker
systemctl restart zewex-worker-canvas
systemctl restart zewex-tools
nginx -t && systemctl reload nginx
sleep 2
systemctl is-active zewex-tools
systemctl is-active zewex-worker
curl -s -o /dev/null -w "local: %{http_code}\n" http://127.0.0.1:3100/login
curl -s -o /dev/null -w "http->https: %{http_code} %{redirect_url}\n" http://zewex.tools/login
REMOTE
)
COPYFILE_DISABLE=1 tar -czf - "${EXCLUDES[@]}" . | $SSH $HOST "bash -c $(printf %q "$REMOTE_SCRIPT")"
# Keep the server-generated lockfile in the repo so the next deploy uses npm ci.
if [ ! -f package-lock.json ]; then
  $SSH $HOST "cat $APP/package-lock.json" > package-lock.json && echo "package-lock.json fetched from server: commit it"
fi
echo "deployed"
