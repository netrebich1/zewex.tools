#!/bin/bash
# Окружение для вырезки фона (scripts/cutout/cutout.py): Python-пакеты и модели в папке ВНЕ приложения,
# чтобы деплой их не стирал. Запускать на сервере от root один раз: bash scripts/cutout/install.sh
# Системные пакеты не трогает (venv без pip + get-pip.py). Занимает ~1,1 ГБ.
set -euo pipefail
DIR=/var/www/zewex_tools_usr/data/cutout
U=zewex_tools_usr
mkdir -p "$DIR/models"
chown -R $U: "$DIR"
cd "$DIR"
if [ ! -x env/bin/python ]; then
  sudo -u $U python3 -m venv --without-pip env
  sudo -u $U curl -fsSL https://bootstrap.pypa.io/get-pip.py -o get-pip.py
  sudo -u $U env/bin/python get-pip.py -q
  rm -f get-pip.py
fi
sudo -u $U env/bin/pip install -q "rembg==2.0.91" "onnxruntime==1.32.0" scipy
# Модели качаются при первом вызове; делаем его здесь, чтобы первый пин не ждал.
sudo -u $U env U2NET_HOME="$DIR/models" env/bin/python -c "
from rembg import new_session
for m in ('isnet-general-use', 'birefnet-general-lite'):
    new_session(m); print('model ok', m)
"
du -sh "$DIR"
