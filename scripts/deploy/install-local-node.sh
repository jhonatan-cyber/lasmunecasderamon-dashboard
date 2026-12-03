#!/usr/bin/env bash
set -euo pipefail

APP_ROOT=/var/www/lasmunecasderamon-dashboard
LOCAL_NODE_HOST="${1:?Usage: install-local-node.sh LOCAL_NODE_HOST LAN_CIDR}"
LAN_CIDR="${2:?Usage: install-local-node.sh LOCAL_NODE_HOST LAN_CIDR}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP_SERVICE=lasmunecasderamon-local.service
NGINX_AVAILABLE=/etc/nginx/sites-available/lasmunecasderamon-local
NGINX_ENABLED=/etc/nginx/sites-enabled/lasmunecasderamon-local
TLS_CERT=/etc/ssl/certs/lasmunecas-dashboard-lan.pem
TLS_KEY=/etc/ssl/private/lasmunecas-dashboard-lan.key
SYNC_CA=/etc/ssl/certs/lasmunecas-sync-ca.pem
SYNC_CLIENT_CERT=/etc/ssl/certs/lasmunecas-sync-client.pem
SYNC_CLIENT_KEY=/etc/ssl/private/lasmunecas-sync-client.key
SYNC_TRIGGER_ENV=/etc/lasmunecasderamon/sync-relay-trigger.env

[[ "$EUID" == 0 ]] || { echo 'Run this installer as root.' >&2; exit 1; }
[[ "$LOCAL_NODE_HOST" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || { echo 'Invalid local hostname.' >&2; exit 1; }
[[ -d "$APP_ROOT/current" && -f "$APP_ROOT/current/.next/BUILD_ID" ]] || { echo 'Build the application at current before installing the service.' >&2; exit 1; }
[[ -r "$APP_ROOT/.env" && -e "$APP_ROOT/current/.env" ]] || { echo 'The shared .env file is missing.' >&2; exit 1; }
grep -Fxq 'DB_HOST=127.0.0.1' "$APP_ROOT/.env" || { echo 'Set DB_HOST=127.0.0.1 in the local .env file.' >&2; exit 1; }
grep -Fxq 'DB_NAME=lasmunecasderamon' "$APP_ROOT/.env" || { echo 'Set DB_NAME=lasmunecasderamon in the local .env file.' >&2; exit 1; }
grep -Fxq "NEXT_PUBLIC_BASE_URL=https://$LOCAL_NODE_HOST" "$APP_ROOT/.env" || { echo 'Set NEXT_PUBLIC_BASE_URL to the local HTTPS URL before building.' >&2; exit 1; }
grep -Fxq "NEXT_PUBLIC_API_URL=https://$LOCAL_NODE_HOST/api" "$APP_ROOT/.env" || { echo 'Set NEXT_PUBLIC_API_URL to the local HTTPS API URL before building.' >&2; exit 1; }

for executable in node systemctl nginx envsubst ufw curl openssl install pg_dump pg_restore psql grep sed seq mktemp chown chmod id; do
  command -v "$executable" >/dev/null || { echo "Missing required command: $executable" >&2; exit 1; }
done
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$NODE_MAJOR" == 24 ]] || { echo 'The local node requires Node.js 24.' >&2; exit 1; }
id www-data >/dev/null 2>&1 || { echo 'The www-data service account is required.' >&2; exit 1; }
[[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]] || { echo 'Expected the Debian/Ubuntu Nginx sites directories.' >&2; exit 1; }
[[ -r "$TLS_CERT" && -r "$TLS_KEY" ]] || { echo 'Install the LAN TLS certificate and private key first.' >&2; exit 1; }
openssl x509 -in "$TLS_CERT" -noout -checkhost "$LOCAL_NODE_HOST" >/dev/null || { echo 'The LAN TLS certificate does not match the requested hostname.' >&2; exit 1; }
openssl x509 -in "$TLS_CERT" -noout -checkhost "sync.$LOCAL_NODE_HOST" >/dev/null || { echo 'The LAN TLS certificate must also cover the sync hostname.' >&2; exit 1; }
openssl pkey -in "$TLS_KEY" -noout >/dev/null || { echo 'The LAN TLS private key is invalid.' >&2; exit 1; }
[[ -r "$SYNC_CA" && -r "$SYNC_CLIENT_CERT" && -r "$SYNC_CLIENT_KEY" ]] || { echo 'Install the sync client CA and node certificate first.' >&2; exit 1; }
[[ -r "$SYNC_TRIGGER_ENV" ]] || { echo 'Create the sync relay trigger environment file first.' >&2; exit 1; }
openssl verify -purpose sslclient -CAfile "$SYNC_CA" "$SYNC_CLIENT_CERT" >/dev/null || { echo 'The sync client certificate is not trusted by the configured CA.' >&2; exit 1; }
openssl pkey -in "$SYNC_CLIENT_KEY" -noout >/dev/null || { echo 'The sync client private key is invalid.' >&2; exit 1; }
grep -Fqx 'SYNC_MTLS_CERT_FILE=/etc/ssl/certs/lasmunecas-sync-client.pem' "$APP_ROOT/.env" || { echo 'Set SYNC_MTLS_CERT_FILE to the installed node certificate.' >&2; exit 1; }
grep -Fqx 'SYNC_MTLS_KEY_FILE=/etc/ssl/private/lasmunecas-sync-client.key' "$APP_ROOT/.env" || { echo 'Set SYNC_MTLS_KEY_FILE to the installed node private key.' >&2; exit 1; }
grep -Fqx 'SYNC_MTLS_CA_FILE=/etc/ssl/certs/lasmunecas-sync-ca.pem' "$APP_ROOT/.env" || { echo 'Set SYNC_MTLS_CA_FILE to the installed sync CA.' >&2; exit 1; }
SYNC_NODE_ID="$(sed -n 's/^SYNC_NODE_ID=//p' "$APP_ROOT/.env")"
SYNC_PEER_NODE_ID="$(sed -n 's/^SYNC_PEER_NODE_ID=//p' "$APP_ROOT/.env")"
SYNC_NODE_SLOT="$(sed -n 's/^SYNC_NODE_SLOT=//p' "$APP_ROOT/.env")"
SYNC_PEER_NODE_SLOT="$(sed -n 's/^SYNC_PEER_NODE_SLOT=//p' "$APP_ROOT/.env")"
SYNC_SHARED_SECRET="$(sed -n 's/^SYNC_SHARED_SECRET=//p' "$APP_ROOT/.env")"
SYNC_RELAY_TRIGGER_TOKEN="$(sed -n 's/^SYNC_RELAY_TRIGGER_TOKEN=//p' "$APP_ROOT/.env")"
SYNC_PEER_URL="$(sed -n 's/^SYNC_PEER_URL=//p' "$APP_ROOT/.env")"
UUID_PATTERN='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
[[ "$SYNC_NODE_ID" =~ $UUID_PATTERN && "$SYNC_PEER_NODE_ID" =~ $UUID_PATTERN && "$SYNC_NODE_ID" != "$SYNC_PEER_NODE_ID" ]] || { echo 'Configure distinct UUID values for SYNC_NODE_ID and SYNC_PEER_NODE_ID.' >&2; exit 1; }
[[ ("$SYNC_NODE_SLOT" == 0 || "$SYNC_NODE_SLOT" == 1) && ("$SYNC_PEER_NODE_SLOT" == 0 || "$SYNC_PEER_NODE_SLOT" == 1) && "$SYNC_NODE_SLOT" != "$SYNC_PEER_NODE_SLOT" ]] || { echo 'Configure opposite SYNC_NODE_SLOT values on the peer nodes.' >&2; exit 1; }
[[ "$SYNC_SHARED_SECRET" =~ ^[[:xdigit:]]{64,}$ ]] || { echo 'SYNC_SHARED_SECRET must be at least 64 hexadecimal characters.' >&2; exit 1; }
[[ "$SYNC_RELAY_TRIGGER_TOKEN" =~ ^[[:xdigit:]]{64,}$ ]] || { echo 'SYNC_RELAY_TRIGGER_TOKEN must be at least 64 hexadecimal characters.' >&2; exit 1; }
[[ "$SYNC_PEER_URL" =~ ^https://sync\.[A-Za-z0-9.-]+/api/sync/v1/events$ ]] || { echo 'SYNC_PEER_URL must be the HTTPS sync endpoint of the peer.' >&2; exit 1; }
grep -Fqx "SYNC_RELAY_TRIGGER_TOKEN=$SYNC_RELAY_TRIGGER_TOKEN" "$SYNC_TRIGGER_ENV" || { echo 'The relay trigger token must match the value in the local .env file.' >&2; exit 1; }

if ! LC_ALL=C ufw status | grep -Fq 'Status: active'; then
  echo 'UFW must already be active. Enable it from a local console after preserving required administration access.' >&2
  exit 1
fi

add_firewall_rule() {
  local marker="$1"
  shift
  if ! LC_ALL=C ufw status | grep -Fq "$marker"; then
    ufw insert "$@"
  fi
}

add_firewall_rule dashboard-local-http-lan 1 allow from "$LAN_CIDR" to any port 80 proto tcp comment dashboard-local-http-lan
add_firewall_rule dashboard-local-http-other 2 deny 80/tcp comment dashboard-local-http-other
add_firewall_rule dashboard-local-https-lan 1 allow from "$LAN_CIDR" to any port 443 proto tcp comment dashboard-local-https-lan
add_firewall_rule dashboard-local-https-other 2 deny 443/tcp comment dashboard-local-https-other
add_firewall_rule dashboard-local-next 1 deny 3000/tcp comment dashboard-local-next
add_firewall_rule dashboard-local-postgres 1 deny 5432/tcp comment dashboard-local-postgres

install -m 644 "$SCRIPT_DIR/local-node.service" "/etc/systemd/system/$APP_SERVICE"
install -m 644 "$SCRIPT_DIR/local-node-db-backup.service" /etc/systemd/system/lasmunecasderamon-local-db-backup.service
install -m 644 "$SCRIPT_DIR/local-node-db-backup.timer" /etc/systemd/system/lasmunecasderamon-local-db-backup.timer
install -m 644 "$SCRIPT_DIR/local-node-sync-relay.service" /etc/systemd/system/lasmunecasderamon-local-sync-relay.service
install -m 644 "$SCRIPT_DIR/local-node-sync-relay.timer" /etc/systemd/system/lasmunecasderamon-local-sync-relay.timer
install -o root -g postgres -m 750 "$SCRIPT_DIR/backup-local-db.sh" /usr/local/sbin/lasmunecasderamon-local-db-backup
install -o root -g postgres -m 750 "$SCRIPT_DIR/bootstrap-local-db.sh" /usr/local/sbin/lasmunecasderamon-local-db-bootstrap
install -d -o postgres -g postgres -m 700 /var/backups/lasmunecasderamon
chown root:www-data "$APP_ROOT/.env"
chmod 640 "$APP_ROOT/.env"
chown root:www-data "$SYNC_CLIENT_KEY"
chmod 640 "$SYNC_CLIENT_KEY"
chown root:www-data "$SYNC_TRIGGER_ENV"
chmod 640 "$SYNC_TRIGGER_ENV"

GENERATED_NGINX="$(mktemp)"
trap 'rm -f -- "$GENERATED_NGINX"' EXIT
LOCAL_NODE_HOST="$LOCAL_NODE_HOST" envsubst '${LOCAL_NODE_HOST}' < "$SCRIPT_DIR/local-node.nginx.conf.template" > "$GENERATED_NGINX"
install -m 644 "$GENERATED_NGINX" "$NGINX_AVAILABLE"
ln -sfn "$NGINX_AVAILABLE" "$NGINX_ENABLED"

systemctl daemon-reload
nginx -t
systemctl enable --now nginx
systemctl enable --now lasmunecasderamon-local-db-backup.timer
systemctl enable --now "$APP_SERVICE"
systemctl enable --now lasmunecasderamon-local-sync-relay.timer
systemctl reload nginx

READY=0
for attempt in $(seq 1 30); do
  if curl --fail --silent --max-time 3 http://127.0.0.1:3000/api/health | node -e '
    let body = "";
    process.stdin.on("data", chunk => body += chunk);
    process.stdin.on("end", () => {
      try {
        const report = JSON.parse(body).data;
        process.exit(report?.status === "healthy" && report?.database?.status === "healthy" ? 0 : 1);
      } catch {
        process.exit(1);
      }
    });'; then
    READY=1
    break
  fi
  sleep 2
done

if [[ "$READY" != 1 ]]; then
  systemctl status --no-pager "$APP_SERVICE" >&2 || true
  echo 'Local dashboard did not pass the database health check.' >&2
  exit 1
fi

echo "Local dashboard ready at https://$LOCAL_NODE_HOST"