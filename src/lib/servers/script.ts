/**
 * Скрипты, которые портал кладёт на сервер хостинга.
 * `STAT_SCRIPT` — замеры (только чтение): диск, память, нагрузка, сайты WordPress и их размер.
 * Ключу портала в `authorized_keys` разрешена единственная команда — этот скрипт; режим («fast» или «full»)
 * приходит в SSH_ORIGINAL_COMMAND и сравнивается со строкой, ничего из него не исполняется.
 */
export const KEY_COMMENT = "zewex-tools-monitor";
export const STAT_PATH = "/usr/local/bin/zewex-stat";

export const STAT_SCRIPT = `#!/bin/bash
# Zewex Tools: read-only server stats (disk, memory, load, WordPress sites). Installed by zewex.tools, section "Servers".
export LC_ALL=C
mode="\${SSH_ORIGINAL_COMMAND:-fast}"
read -r total free <<< "$(df -B1 --output=size,avail / | tail -1)"
echo "disk $total $free"
echo "mem $(awk '/MemTotal/{print $2}' /proc/meminfo)"
echo "cores $(nproc)"
echo "load $(cut -d' ' -f1 /proc/loadavg)"
if [ "$mode" = "full" ]; then
  find /var/www /home -maxdepth 6 -name wp-config.php -not -path '*/wp-content/*' 2>/dev/null | while read -r f; do
    d=$(dirname "$f")
    kb=$(nice -n 19 ionice -c3 du -sk "$d" 2>/dev/null | cut -f1)
    new=$(find "$d/wp-content/uploads" -type f -mtime -3 -printf '%s\\n' 2>/dev/null | awk '{s+=$1} END{printf "%d", s/1024}')
    echo "site $(basename "$d") \${kb:-0} \${new:-0}"
  done
fi
echo "end"
`;

/** Скрипт установки: кладёт скрипт замеров и добавляет ключ портала с единственной разрешённой командой. Запускается от root. */
export function installScript(publicKey: string): string {
  const pub = publicKey.trim().split(/\s+/).slice(0, 2).join(" ");
  if (!/^ssh-ed25519 [A-Za-z0-9+/=]+$/.test(pub)) throw new Error("Ключ портала повреждён");
  return `#!/bin/bash
set -e
[ "$(id -u)" = "0" ] || { echo "Запустите от root"; exit 1; }
cat > ${STAT_PATH} <<'ZXSTATEOF'
${STAT_SCRIPT}ZXSTATEOF
chmod 755 ${STAT_PATH}
mkdir -p /root/.ssh && chmod 700 /root/.ssh
touch /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys
# Только дописываем строку: файл с чужими ключами не переписывается (на полном диске перезапись могла бы его обнулить).
grep -qF '${pub}' /root/.ssh/authorized_keys || echo 'command="${STAT_PATH}",restrict ${pub} ${KEY_COMMENT}' >> /root/.ssh/authorized_keys
grep -qF '${pub}' /root/.ssh/authorized_keys || { echo "Не удалось записать ключ (нет места на диске?)"; exit 1; }
echo "ZEWEX-INSTALL-OK"
`;
}
