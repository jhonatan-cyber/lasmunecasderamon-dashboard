# Nodo local en la LAN

Esta guía prepara el dashboard web existente y PostgreSQL en un servidor Linux
dedicado de la red local. Los puestos siguen usando el navegador en una URL
HTTPS local; PostgreSQL y Next.js no se exponen directamente a la LAN.

Este despliegue cubre una caída de Internet mientras el servidor, la energía y
la LAN sigan funcionando. No cubre la pérdida del nodo local. El transporte de
eventos y la conciliación existen como infraestructura, pero las rutas de
negocio aún deben integrarlos antes de aceptar escrituras multi-nodo.

## Requisitos del host

- Linux Debian o Ubuntu con `systemd`, Nginx y UFW activo.
- PostgreSQL 18 instalado localmente, escuchando solo en `127.0.0.1` o en el
  socket local. No abras el puerto 5432 a los puestos.
- Node.js 24 instalado en `/usr/bin/node` o `/usr/local/bin/node`, `corepack`, y
  la versión de pnpm fijada en `package.json`.
- Cuenta de servicio `www-data`; el checkout/despliegue de la aplicación vive en
  `/var/www/lasmunecasderamon-dashboard/current` y su `.env` compartido en
  `/var/www/lasmunecasderamon-dashboard/.env`.
- Un nombre DNS local estable, por ejemplo `dashboard.lan`, con IP reservada
  para el servidor. Configura ese nombre en el DNS del router o en el DNS
  interno.
- Un certificado TLS emitido por la CA interna para `dashboard.lan` y
  `sync.dashboard.lan`. El certificado debe incluir ambos nombres en SAN; su
  cadena debe estar en `/etc/ssl/certs/lasmunecas-dashboard-lan.pem` y la clave
  privada en `/etc/ssl/private/lasmunecas-dashboard-lan.key`. Instala la CA raíz
  en los equipos Windows para que los navegadores confíen en HTTPS.
- Una CA para autenticación mutua entre nodos, instalada en
  `/etc/ssl/certs/lasmunecas-sync-ca.pem`. El certificado cliente de este nodo
  va en `/etc/ssl/certs/lasmunecas-sync-client.pem` y su clave privada en
  `/etc/ssl/private/lasmunecas-sync-client.key`; usa certificados diferentes en
  la VPS y en la LAN.
- Redis local si la configuración de producción del dashboard depende de Redis.

El proxy inverso es intencional: la guía de autoalojamiento incluida con Next.js
16 recomienda poner Nginx delante de `next start`. La aplicación solo escucha en
`127.0.0.1:3000`.

## Preparar la base local

Abre una ventana de mantenimiento para establecer el mismo baseline en ambos
nodos. Detén el servicio de la VPS antes del dump y mantenlo detenido hasta
terminar la restauración local y configurar los slots de las dos bases. Así se
evita que aparezcan IDs de negocio en la VPS después del snapshot, pero antes de
la reserva de secuencias:

```bash
sudo systemctl stop dashboard.service
sudo -u postgres sh -c 'umask 077; pg_dump --format=custom --no-owner --no-acl --file=/var/tmp/lasmunecasderamon-seed.dump lasmunecasderamon'
sudo chmod 600 /var/tmp/lasmunecasderamon-seed.dump
```

El archivo contiene datos operativos y debe tratarse como secreto. Transfiérelo
a la LAN usando un canal SSH protegido.

Instala PostgreSQL 18 y crea una base vacía, propiedad del mismo rol que usarás
en `DB_USER`:

```bash
sudo -u postgres createuser --pwprompt dashboard_app
sudo -u postgres createdb --owner=dashboard_app lasmunecasderamon
```

Si ya existe ese rol en el host, no lo vuelvas a crear. Sustituye
`dashboard_app` por el valor decidido para `DB_USER`. Configura la autenticación
local del rol para la aplicación antes de continuar. Restaura únicamente sobre
la base vacía; el script rechaza bases con relaciones y hace toda la
restauración en una transacción:

```bash
sudo install -o postgres -g postgres -m 600 \
  /ruta/recibida/lasmunecasderamon-seed.dump \
  /var/lib/postgresql/lasmunecasderamon-seed.dump
sudo -u postgres env PGHOST=/var/run/postgresql PGUSER=postgres \
  /usr/local/sbin/lasmunecasderamon-local-db-bootstrap \
  /var/lib/postgresql/lasmunecasderamon-seed.dump lasmunecasderamon dashboard_app
```

El rol de `DB_USER` debe poder crear los objetos incluidos en el dump. Si la
restauración falla por una extensión o permiso, corrige el rol o instala la
extensión requerida antes de reintentar sobre una base vacía. No uses `--clean`
ni restaures sobre una base con datos.

Antes de arrancar la app, configura el `.env` local con, como mínimo:

```dotenv
NODE_ENV=production
DB_HOST=127.0.0.1
DB_PORT=5432
DB_NAME=lasmunecasderamon
DB_USER=dashboard_app
DB_PASSWORD=<secreto-local>
NEXT_PUBLIC_BASE_URL=https://dashboard.lan
NEXT_PUBLIC_API_URL=https://dashboard.lan/api
JWT_SECRET=<secreto-aleatorio-de-al-menos-64-caracteres>
JWT_REFRESH_SECRET=<otro-secreto-aleatorio-de-al-menos-64-caracteres>
REDIS_URL=redis://127.0.0.1:6379
SYNC_NODE_ID=<uuid-unico-del-nodo-local>
SYNC_NODE_NAME=local
SYNC_NODE_SLOT=1
SYNC_PEER_NODE_ID=<uuid-del-nodo-vps>
SYNC_PEER_NODE_NAME=vps
SYNC_PEER_NODE_SLOT=0
SYNC_PEER_URL=https://sync.<dominio-vps>/api/sync/v1/events
SYNC_SHARED_SECRET=<64-caracteres-hex-compartidos-por-ambos-nodos>
SYNC_RELAY_TRIGGER_TOKEN=<64-caracteres-hex-unicos-de-este-nodo>
SYNC_MTLS_CA_FILE=/etc/ssl/certs/lasmunecas-sync-ca.pem
SYNC_MTLS_CERT_FILE=/etc/ssl/certs/lasmunecas-sync-client.pem
SYNC_MTLS_KEY_FILE=/etc/ssl/private/lasmunecas-sync-client.key
```

Usa el nombre DNS elegido en lugar de `dashboard.lan`; genera secretos locales y
no los guardes en el repositorio. La base copiada incluye usuarios, roles,
permisos y catálogos, pero las sesiones no se copian. `NEXT_PUBLIC_*` se
incorpora al bundle durante el build, por lo que configura esos valores antes de
compilar el nodo local. Genera UUID distintos para la VPS y la LAN, configura en
cada una el UUID de la otra como peer, usa el mismo `SYNC_SHARED_SECRET` en las
dos y certificados cliente propios, firmados por la CA que confía el peer. El
`SYNC_RELAY_TRIGGER_TOKEN` es local y no se comparte. Elige slots opuestos para
las secuencias: VPS `0`, LAN `1`.

En la VPS, con el servicio detenido y el `.env` configurado para
`SYNC_NODE_SLOT=0` y `SYNC_PEER_NODE_SLOT=1`, registra la asignación:

```bash
cd /var/www/lasmunecasderamon-dashboard/current
corepack pnpm sync:configure-ids
```

En la LAN, después de restaurar el seed, configura el `.env` con los slots
opuestos, instala dependencias, aplica migraciones y configura las secuencias
locales antes del build:

```bash
cd /var/www/lasmunecasderamon-dashboard/current
HUSKY=0 SKIP_SW_GENERATE=1 corepack pnpm install --frozen-lockfile
corepack pnpm db:migrate
corepack pnpm sync:configure-ids
corepack pnpm build
```

Cuando ambas bases registren sus slots, vuelve a iniciar `dashboard.service` en
la VPS. No configures las secuencias de la VPS antes del seed inicial: el nodo
local debe partir del mismo máximo existente. No vuelvas a restaurar el seed
después de asignar los slots. El instalador comprueba que las identidades y los
slots sean distintos, y el protocolo rechaza conexiones si
`sync_node_sequence_allocations` no registra la configuración de este nodo. Si
una migración futura añade secuencias públicas nuevas, vuelve a ejecutar
`sync:configure-ids` en ambas bases durante una ventana sin escrituras antes de
habilitar el flujo que genere esos IDs. `sync_node_sequence_state` registra cada
secuencia ya preparada y permite que una repetición configure solo las nuevas.

El snapshot inicial de PostgreSQL no incluye los archivos subidos en
`public/img/**`. Copia también el contenido actual de imágenes desde el
almacenamiento compartido de la VPS a la ubicación compartida del nodo local. La
sincronización continua y verificable de esos archivos pertenece a una etapa
posterior.

El relay local usa un archivo de entorno de systemd que debe contener el mismo
token `SYNC_RELAY_TRIGGER_TOKEN`:

```bash
sudo install -d -o root -g www-data -m 750 /etc/lasmunecasderamon
sudo install -o root -g www-data -m 640 \
  /ruta/segura/sync-relay-trigger.env \
  /etc/lasmunecasderamon/sync-relay-trigger.env
```

El archivo de origen debe contener solo una asignación sin comillas:
`SYNC_RELAY_TRIGGER_TOKEN=<mismo-token-hex-del-env>`.

En la VPS, configura `SYNC_NODE_ID`, `SYNC_PEER_NODE_ID` y el mismo
`SYNC_SHARED_SECRET` con valores recíprocos. Su Nginx debe exponer un nombre
`sync.<dominio-vps>` con TLS y certificado cliente obligatorio. La plantilla
`scripts/deploy/sync-peer.nginx.conf.template` instala ese host de réplica sin
publicar las rutas en el host del dashboard:

```bash
export SYNC_NODE_HOST=sync.<dominio-vps>
export SYNC_SERVER_CERT_FILE=/ruta/al/certificado-vps.pem
export SYNC_SERVER_KEY_FILE=/ruta/privada/clave-vps.key
export SYNC_CLIENT_CA_FILE=/etc/ssl/certs/lasmunecas-sync-ca.pem
sudo envsubst '${SYNC_NODE_HOST} ${SYNC_SERVER_CERT_FILE} ${SYNC_SERVER_KEY_FILE} ${SYNC_CLIENT_CA_FILE}' \
  < scripts/deploy/sync-peer.nginx.conf.template \
  | sudo tee /etc/nginx/sites-available/lasmunecasderamon-sync
sudo ln -sfn /etc/nginx/sites-available/lasmunecasderamon-sync /etc/nginx/sites-enabled/lasmunecasderamon-sync
sudo nginx -t
sudo systemctl reload nginx
```

La LAN inicia cada minuto una conexión saliente a la VPS para enviar su outbox,
consultar el outbox de la VPS y confirmar su recepción durable. La VPS no
necesita abrir una conexión entrante hacia el nodo privado de la LAN. Mantén
ambos relojes sincronizados: las firmas de solicitudes vencen después de cinco
minutos.

## Instalar servicio, proxy y firewall

Reserva la IP del servidor, confirma que UFW ya está activo y ejecuta el
instalador desde el checkout que contiene `scripts/deploy/`:

```bash
sudo bash scripts/deploy/install-local-node.sh dashboard.lan 192.168.1.0/24
```

Sustituye el nombre y el CIDR por los valores reales de la LAN. El instalador
comprueba Node.js 24, el build, las URLs, la identidad de los nodos, secretos,
certificado mutuo y base configurada; instala el servicio `systemd`, los vhosts
Nginx y los timers de backup/relay, y verifica `/api/health`, incluida la
conexión a PostgreSQL. Requiere que los certificados estén instalados en las
rutas indicadas y que el `.env` ya tenga la configuración del peer.

Si UFW está activo, el instalador agrega reglas idempotentes que permiten
HTTP/HTTPS solo desde el CIDR local, bloquean esos puertos para otras redes y
bloquean 3000 y 5432 directamente. No activa UFW por su cuenta: habilitar un
firewall sin revisar SSH u otras reglas puede dejar el host inaccesible. Este
perfil asume que el equipo está dedicado a este servicio. Si cambia el CIDR,
elimina primero las reglas con comentarios `dashboard-local-*` usando
`ufw status numbered` y `ufw delete`, luego vuelve a ejecutar el instalador.

Comprueba el estado después de instalar:

```bash
sudo systemctl status lasmunecasderamon-local.service
sudo systemctl status lasmunecasderamon-local-db-backup.timer
sudo systemctl status lasmunecasderamon-local-sync-relay.timer
curl --fail https://dashboard.lan/api/health
```

Desde cada puesto Windows abre `https://dashboard.lan`, después de instalar la
CA raíz en el almacén de certificados de confianza y confirmar la resolución
DNS. No uses la IP como URL de navegador porque el certificado se emite para el
nombre DNS.

## Respaldos y recuperación

`lasmunecasderamon-local-db-backup.timer` genera cada día un dump custom en
`/var/backups/lasmunecasderamon`, conserva 30 días y valida que el archivo se
pueda listar. Los respaldos locales no sobreviven a la pérdida del host: copia
los dumps a almacenamiento independiente y prueba periódicamente una
restauración en una base desechable.

Para recuperar un dump, crea una base nueva y vacía con su propietario, y
ejecuta el mismo comando `lasmunecasderamon-local-db-bootstrap` con el nombre de
base y el rol propietario. No restaures sobre la base productiva existente sin
un procedimiento de recuperación aprobado.

## Comportamiento sin Internet y límites

Los usuarios de la LAN acceden al servidor y PostgreSQL locales, aunque la WAN
esté desconectada. WhatsApp, correo, hardware remoto y cualquier integración que
dependa de un servicio externo no estarán disponibles durante el corte; esos
fallos no deben bloquear operaciones locales. La PWA solo complementa el acceso
al nodo y no sustituye al servidor ni a la base.

El transporte durable puede intercambiar y conservar eventos, pero las rutas de
negocio aún deben capturar y aplicar esos eventos por dominios. Hasta completar
esa cobertura, la resolución de conflictos y la migración de IDs numéricos, no
habilites escrituras multi-nodo de pedidos, servicios ni ventas basándote solo
en el bootstrap y el relay.
