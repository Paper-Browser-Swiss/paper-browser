#!/usr/bin/env bash
# Install reviewed source files from a root-owned, private staging directory.
set -euo pipefail
test "$(id -u)" = 0
test -s /etc/credstore.encrypted/paper-runtime-key
getent passwd paper-sign >/dev/null || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin --user-group paper-sign
install -d -m 755 /opt/paper-sign/{src,ops/runtime}
install -m 644 ops/runtime/{signer.cjs,policy.cjs,pin.json} /opt/paper-sign/ops/runtime/
install -m 644 src/{release-files.cjs,update-public.pem} /opt/paper-sign/src/
systemctl stop paper-sign.service 2>/dev/null || test ! -e /etc/systemd/system/paper-sign.service
install -m 644 ops/runtime/paper-sign.{socket,service} /etc/systemd/system/
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/paper-sign.{socket,service}
systemctl enable paper-sign.socket paper-sign.service
systemctl restart paper-sign.socket
systemctl start paper-sign.service
test -S /run/paper-sign/sign.sock
config=/etc/httpd/conf.d/paper-website.conf
if ! grep -Fq '/_paper/runtime-sign' "$config"; then
  grep -q '^    ProxyPass / unix:/run/paper-website/' "$config"
  backup=$(mktemp /root/paper-site.XXXXXXXX)
  cp -p "$config" "$backup"
  sed -i '\|^    ProxyPass / unix:/run/paper-website/|i\    ProxyPass /_paper/runtime-sign unix:/run/paper-sign/sign.sock\|http://localhost/_paper/runtime-sign retry=0 connectiontimeout=3 timeout=60' "$config"
  if ! httpd -t || ! systemctl reload httpd; then
    cp -p "$backup" "$config"
    exit 1
  fi
fi
systemctl is-active paper-sign
