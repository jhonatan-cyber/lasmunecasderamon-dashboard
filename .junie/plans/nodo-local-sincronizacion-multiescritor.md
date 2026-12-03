---
sessionId: session-261128-110845-18tt
---

# Requirements

### Objetivo

Mantener el dashboard operativo ante una caída de Internet: los puestos de
Windows acceden por navegador a un nodo en la LAN, mientras la VPS y el nodo
local pueden aceptar operaciones. Al reconectar, los cambios se intercambian sin
perder solicitudes y los conflictos se muestran para revisión.

### Alcance y criterios de aceptación

- Usar la aplicación web existente en un servidor local; no reescribirla como
  app nativa de Windows ni depender de `localStorage` como base de datos de
  negocio.
- Mantener la disponibilidad para usuarios conectados a la LAN y al servidor
  local durante una caída de Internet. Este alcance no cubre cortes de energía,
  caída del servidor local ni pérdida de LAN.
- Incluir progresivamente las funciones internas del dashboard, comenzando por
  pedidos, servicios y ventas. Autenticación y datos maestros necesarios para
  operar deben estar disponibles localmente.
- Cada nodo conserva sus operaciones confirmadas. La entrega puede reintentarse;
  las repetidas se aplican idempotentemente. Si dos operaciones incompatibles
  afectan el mismo recurso, ambas quedan registradas y el caso requiere
  conciliación humana; nunca se descarta una silenciosamente.
- El sistema identifica las integraciones externas —por ejemplo, WhatsApp y
  hardware remoto— como degradadas mientras no haya Internet, sin bloquear los
  flujos locales.

### Fuera de alcance explícito

- Continuidad ante falla del host, energía o red local; eso requiere redundancia
  local adicional.
- Fusión automática de hechos financieros en conflicto y disponibilidad sin
  conexión de servicios externos.

# Technical Design

### Implementación actual relevante

- `lib/database/db.ts` crea un `Pool` PostgreSQL cuyo destino depende de
  `DB_HOST`; `withTransaction` es la primitiva disponible para mantener
  escrituras atómicas.
- `app/api/orders/route.ts`, `app/api/services/route.ts` y
  `app/api/sales/route.ts` usan rutas del dashboard y operaciones idempotentes.
  `lib/api/idempotency.ts` y `migrations/040_sync_operations.sql`
  guardan/reproducen solicitudes; ese ledger no es una cola de réplica entre
  bases.
- `workflows/registrar-venta.ts` coordina venta, operación, inventario, caja,
  personal y clientes; replicar solo una tabla de venta no preservaría los
  efectos del flujo.
- `modules/operacion/index.ts` es la API pública del módulo. La arquitectura
  exige respetar las APIs públicas de módulos y coordinar casos de uso desde
  `workflows/`.
- `scripts/deploy-vps.sh` y `scripts/deploy/dashboard.service` muestran el
  despliegue actual con `systemd`; el servicio escucha en `127.0.0.1`. El
  PWA/service worker y `app/offline/page.tsx` no sustituyen al servidor ni a la
  base de datos.
- `docs/AUDITORIA_SYNC_OFFLINE.md` identifica colisiones de `SERIAL/IDENTITY`,
  claves naturales, stock, cierres/aprobaciones y fotos guardadas en
  `public/img/**`. También releva 166 rutas mutantes: la cobertura del dashboard
  debe crecer por dominios, no asumir que ya existe una cola web completa.

### Decisiones técnicas

- Ejecutar la misma aplicación Next.js y PostgreSQL en un equipo dedicado de la
  LAN, accesible mediante un nombre/IP local estable y HTTPS; los puestos siguen
  usando navegador. Usar el despliegue `systemd` de VPS como referencia para el
  nodo Linux. Mantener PostgreSQL inaccesible directamente desde los puestos.
- Tratar ambos servidores como emisores, pero no usar replicación PostgreSQL
  bidireccional de filas. Implementar un protocolo de eventos/outbox-inbox de
  aplicación, con entrega al menos una vez, aplicación idempotente y
  transacciones agrupadas por operación de negocio.
- Insertar el evento de salida dentro de la misma transacción de la escritura de
  negocio. La sincronización se integra en workflows/módulos; `withRoute` por sí
  solo no garantiza atomicidad entre el cambio de negocio y su evento.
- Crear identidad persistente por nodo y resolver antes de sincronizar el
  esquema de IDs: reutilizar una copia inicial común y asignar espacios de
  secuencia no solapados para nuevos IDs numéricos donde sea compatible; agregar
  identidad de evento UUID y códigos de negocio con origen de nodo. Toda
  colisión de claves naturales o actualización concurrente se deriva a
  conciliación.
- Aplicar por clase de dato: operaciones nuevas sin conflicto se entregan
  automáticamente; modificaciones concurrentes incompatibles y hechos DI
  (dinero/aprobaciones) se conservan como conflictos; datos maestros también se
  ponen en conflicto si ambos nodos modifican el mismo registro. EF y ME no se
  replican; EX se degrada sin Internet.

### Contrato del evento y flujo

Cada evento durable llevará como mínimo: `event_id` UUID, `origin_node_id`,
`entity_type`, `entity_id`, `operation`, `schema_version`,
`occurred_at`/`device_date`, `idempotency_key`, versión o huella base y el
payload necesario. El receptor registra primero el evento en su inbox; si ya lo
recibió, responde el resultado previo; si el estado base coincide, aplica el
evento; si difiere, conserva el evento y abre un conflicto. `sync_operations`
permanece como ledger local de idempotencia de requests, separado del transporte
de eventos.

```mermaid
graph LR
LAN[Clientes LAN] --> LAPP[Next local]
LAPP --> LDB[PostgreSQL local]
WEB[Clientes remotos] --> RAPP[Next VPS]
RAPP --> RDB[PostgreSQL VPS]
LDB --> LOUT[Outbox local]
RDB --> ROUT[Outbox VPS]
LOUT <--> RELAY[Relay autenticado]
ROUT <--> RELAY
RELAY --> INBOX[Inbox y validación]
INBOX -->|compatible| TARGET[Base destino]
INBOX -->|conflicto| REVIEW[Conciliación humana]
```

### Archivos/componentes previstos

- Nuevo `modules/sincronizacion/index.ts` y `contracts.ts` para el contrato
  público; persistencia privada del módulo para nodos, outbox, inbox y
  conflictos.
- Nuevo workflow en `workflows/` para reclamar, entregar, deduplicar y conciliar
  operaciones entre nodos.
- Nuevas rutas autenticadas bajo `app/api/sync/` para intercambio de lotes,
  confirmaciones, salud y resolución autorizada de conflictos.
- Nueva migración siguiente a la existente para identidad de nodo, eventos,
  conflictos y soporte de IDs/secuencias; no replicar `sync_operations`,
  migraciones ni logs del nodo.
- Extender la administración existente de operaciones offline
  (`app/api/sync-operations/route.ts` es actualmente consulta de
  estado/idempotencia) con una vista separada de estado de nodo y conflictos.
- Nuevo despliegue/configuración local inspirado en `scripts/deploy-vps.sh` y
  `scripts/deploy/dashboard.service`, con bind a LAN detrás de firewall/proxy,
  URL local, health check, backups y configuración de PostgreSQL local.

### Riesgos y límites

- La auditoría recomienda un solo escritor/traspaso de autoridad; el modelo
  elegido de dos escritores tiene mayor riesgo. Mientras un conflicto esté
  abierto no existe una vista consolidada segura para ese recurso: el sistema
  debe señalarlo y no inventar un ganador.
- Las secuencias distribuidas, códigos de pedido, DNI/email, claves únicas,
  orden de operaciones dependientes y eliminaciones deben probarse antes de
  habilitar sincronización por dominio.
- Las fotos/archivos no viajan dentro de eventos PostgreSQL; se requiere
  transferencia de archivos durable y verificable.
- La autenticación local requiere una copia controlada de usuarios, roles y
  permisos; no replicar sesiones ni secretos efímeros. Aplicar autenticación
  mutua entre nodos, TLS, autorización de conciliación y auditoría.
- Una caída del nodo local o de la LAN sigue interrumpiendo los puestos; para
  cubrirla se necesitaría una etapa posterior de alta disponibilidad local.

# Testing

### Validación

- Verificar que navegador y API locales funcionen con WAN desconectada, usando
  PostgreSQL local y credenciales/permisos sincronizados.
- Simular operaciones emitidas en ambos nodos, reintentos, duplicados, reinicio
  del proceso durante el envío y reconexión tardía; comprobar que no haya
  pérdida ni doble aplicación.
- Modificar simultáneamente el mismo pedido/recurso/caja en ambos nodos y
  comprobar que el evento conflictivo se conserva, aparece en conciliación y no
  sobrescribe silenciosamente el otro.
- Validar IDs, referencias foráneas, claves naturales, orden entre consumos y
  cobros, efectos de venta sobre inventario/caja y transferencia de archivos.
- Verificar que los servicios externos indiquen indisponibilidad temporal sin
  bloquear las operaciones locales.

### Suites y gates del proyecto

- Para cada etapa: `corepack pnpm typecheck`, `corepack pnpm lint:full`,
  `corepack pnpm test:unit:affected` y `corepack pnpm build`.
- Cambios de persistencia: `corepack pnpm test:integration:legacy-db` y
  verificación de migraciones con `corepack pnpm db:verify`.
- Añadir pruebas unitarias del protocolo/idempotencia, integración Postgres de
  transacciones y conflictos, y E2E de caída/reconexión usando la
  infraestructura existente de `tests/`.

# Delivery Steps

### ! Step 1: Preparar el nodo local y acceso por LAN

El dashboard web y PostgreSQL pueden arrancar en un host local y atender los
puestos por una URL estable de la red.

- Añadir configuración de instalación/servicio local siguiendo
  `scripts/deploy-vps.sh` y `scripts/deploy/dashboard.service`, con `DB_HOST`
  local, health check, firewall y proxy HTTPS.
- Definir bootstrap de base local desde una copia consistente de la VPS y
  respaldos recuperables.
- Mantener los puestos en navegador; documentar la URL local y el comportamiento
  degradado de integraciones externas.
- Probar lectura, autenticación local y creación de datos con WAN desconectada.

### * Step 2: Crear identidad distribuida y protocolo durable

Cada nodo puede producir eventos identificables y conservarlos hasta que el otro
nodo los confirme.

- Inventariar tablas `SERIAL/IDENTITY`, claves naturales y escrituras manuales;
  implementar identidad de nodo y asignación no solapada de IDs antes de activar
  la réplica.
- Añadir migración y contratos de outbox, inbox, versión/huella de base, estado
  de entrega y conflicto; mantener `sync_operations` separado.
- Añadir relay autenticado y endpoints `app/api/sync/` con reintento,
  deduplicación, confirmación y cursor durable.
- Probar atomicidad negocio-evento, duplicados, caída del proceso y reanudación
  entre dos bases PostgreSQL.

### Step 3: Sincronizar pedidos, servicios y ventas

Los flujos principales generan eventos durables completos y se sincronizan sin
duplicar operaciones al restablecer Internet.

- Integrar captura/aplicación en las APIs de `orders`, `services` y `sales`,
  respetando `modules/operacion/index.ts`, `modules/ventas` y
  `workflows/registrar-venta.ts`.
- Incluir en la unidad de negocio los efectos relacionados —detalles, usuarios,
  inventario/caja y asignaciones— en vez de enviar solo la fila principal.
- Aplicar automáticamente operaciones compatibles; registrar sin sobrescribir
  las modificaciones concurrentes del mismo recurso.
- Añadir pruebas unitarias e integración para retries, dependencias, IDs y
  escrituras simultáneas local/VPS.

### Step 4: Ampliar la cobertura al resto de módulos internos

Los demás flujos internos quedan clasificados e incorporados al protocolo por
dominios, con datos maestros disponibles en el nodo local.

- Extender cobertura según `docs/AUDITORIA_SYNC_OFFLINE.md` a cuentas,
  inventario, clientes, entradas, habitaciones, asistencia, personal, limpieza y
  configuración, respetando APIs públicas de módulos y workflows.
- Replicar usuarios/roles/permisos y catálogos necesarios para iniciar sesión y
  operar localmente; detectar concurrencia sobre claves naturales y datos
  maestros.
- No replicar datos efímeros/meta ni ejecutar integraciones EX que dependen de
  Internet; hacer visible su degradación.
- Añadir transferencia verificable de fotos y archivos que hoy viven en
  `public/img/**`; probar descarga/recuperación después de una desconexión.

### Step 5: Habilitar conciliación y operación de recuperación

Los operadores pueden revisar conflictos, mantener ambos eventos y retomar
sincronización sin perder trazabilidad.

- Añadir vista/API administrativa separada del estado de `sync_operations` para
  salud de nodos, cola pendiente, conflictos, intentos y resolución autorizada.
- Mantener hechos financieros y aprobaciones en conflicto hasta decisión humana;
  registrar quién resolvió y qué evento prevalece o cómo se contabilizan ambos.
- Añadir procedimientos de reintento seguro, resincronización desde checkpoint,
  backup/restore y alertas de nodo desconectado.
- Validar E2E de corte prolongado, escrituras en ambos lados, conflicto visible
  y convergencia después de la resolución.
