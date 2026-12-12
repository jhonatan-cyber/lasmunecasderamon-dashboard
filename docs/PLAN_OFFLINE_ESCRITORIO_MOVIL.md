# Plan Maestro: Operación Offline Multi-Usuario, Sincronización Bidireccional, Escritorio (Electron) y App Móvil (Expo)

> **Objetivo:** Permitir que **todas las funcionalidades** del sistema operen
> sin conexión a Internet con **múltiples usuarios simultáneos** (PCs de
> caja/bar/administración + app móvil Expo) y que, al volver la conexión, las
> bases de datos y archivos locales se sincronicen de forma segura e idempotente
> con la VPS.

---

## 1. Diagnóstico del punto de partida actual

El sistema ya cuenta con una base sólida sobre la cual construir (sin reescribir
el stack):

| Capa / Repositorio                                | Qué existe hoy                                                                                                                                                                                                              | Qué falta                                                                                                                                                                                                                                                                         |
| :------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Backend / API (`lasmunecasderamon-dashboard`)** | Idempotencia universal en mutaciones (`withRoute` → `runRegistration` → `runIdempotent` → `sync_operations`).                                                                                                               | Conectar los módulos de negocio a `sync_outbox` y crear el aplicador de `sync_inbox`.                                                                                                                                                                                             |
| **Motor Sync v1 (`modules/sincronizacion/`)**     | Tablas `sync_nodes`, `sync_node_sequence_allocations`, `sync_outbox`, `sync_inbox`, `sync_conflicts`; firma HMAC + mTLS; endpoints `/api/sync/v1/{outbox,events,ack,relay}` y workflow `workflows/sincronizacion-relay.ts`. | `encolarEventoSincronizacionEnTransaccion` aún no se invoca desde `modules/*`, y `recibirEventosSincronizacion` solo registra en `sync_inbox` (`received`) sin aplicar aún a tablas de dominio.                                                                                   |
| **Secuencias distribuidas**                       | `scripts/sync/configure-id-sequences.mjs` con slots pares/impares (`SYNC_NODE_SLOT=0` / `1`).                                                                                                                               | Mantenerlo en cada migración nueva y resolver claves únicas naturales (`pedidos.codigo`, `clientes.run`, `ventas.entrada_id`).                                                                                                                                                    |
| **Despliegue Nodo Local**                         | `scripts/deploy/install-local-node.sh`, `docs/NODO_LOCAL.md`, Nginx mTLS, servicios/timers systemd de backup y relay cada 1 minuto.                                                                                         | Desplegar en el servidor/mini-PC del local y probar failover.                                                                                                                                                                                                                     |
| **Archivos (`public/img/**`)**                    | Fotos de productos, usuarios y bauchers viven en filesystem local (`public/img/`).                                                                                                                                          | Replicación de binarios entre Nodo Local y VPS.                                                                                                                                                                                                                                   |
| **Dashboard Web**                                 | Caché de lectura React Query en IndexedDB (`lib/utils/indexedDBCache.ts`, `lib/utils/queryPersistence.ts`, TTL 5 min).                                                                                                      | Indicador visual de estado de red/nodo y panel de conflictos/pendientes en UI.                                                                                                                                                                                                    |
| **App Móvil (`lasmunecasderamon-app`)**           | SQLite local (`expo-sqlite`, `lasmunecas-offline-mirror.db`) con `mirror_cache` + `outbox` para 4 intenciones (`order.create`, `sale.create`, `account.consumptions`, `account.checkout`).                                  | En `services/connectivity.ts`, `isInternetReachable === false` fuerza estado `offline` (bloqueando operar contra LAN sin Internet); en `api/base-url.ts`, `BASE_URL` es estática en producción (no hace failover LAN ↔ VPS); ampliar caché/outbox si un rol opera fuera del WiFi. |
| **App de Escritorio**                             | No existe aún (solo web / PWA con `public/sw.js`).                                                                                                                                                                          | Empaquetado **Electron** conectado al Nodo Local con soporte nativo para hardware POS.                                                                                                                                                                                            |

---

## 2. Arquitectura recomendada: Estrella por Local + Failover Móvil

En lugar de instalar una base de datos independiente en cada PC (lo que
provocaría sobreventa de stock y descuadres de caja entre puestos), la topología
recomendada para **múltiples usuarios + móvil** es:

```mermaid
flowchart LR
  subgraph LAN["Red Local del Negocio (WiFi + Ethernet, funciona sin Internet)"]
    E1["PC Caja / Bar (Electron)"]
    E2["PC Recepción / Admin (Electron)"]
    M1["App Móvil Expo (WiFi Local)"]
    NL["Nodo Local LAN (Nginx + Next.js + PostgreSQL 18 + Redis)"]
    DB_L[("PostgreSQL Local (Slot 1)")]
    IMG_L[("public/img Local")]

    E1 --> NL
    E2 --> NL
    M1 -->|"Healthcheck LAN OK"| NL
    NL --- DB_L
    NL --- IMG_L
  end

  M1 -.->|"Microcorte WiFi: SQLite mirror_cache + outbox"| M1
  M1 -.->|"Fuera del local (4G/casa)"| VPS

  subgraph CLOUD["Nube (Internet)"]
    VPS["VPS Producción (Nginx + Next.js + PostgreSQL 18)"]
    DB_V[("PostgreSQL VPS (Slot 0)")]
    IMG_V[("public/img VPS")]
    VPS --- DB_V
    VPS --- IMG_V
  end

  NL <==>|"Sync v1 mTLS + HMAC (/api/sync/v1/*) al volver Internet"| VPS
```

### Por qué Electron + PostgreSQL (y no SQLite/Tauri)

1. **Reutilización total del backend y SQL**: los módulos en `modules/` usan
   PostgreSQL real (`FOR UPDATE`, `FILTER (WHERE ...)`, `ON CONFLICT`, `JSONB`,
   transacciones en `lib/transaction/`). Con Electron + Nodo Local PostgreSQL no
   se reescribe ni una sola consulta.
2. **Mismo runtime Node.js**: dependencias nativas como `koffi`,
   `onnxruntime-node`, `sharp` y `argon2` corren nativamente sin sidecars ni
   bridges Rust.
3. **Hardware POS en escritorio**: impresión térmica silenciosa (ESC/POS sin
   diálogo de navegador), apertura de cajón de dinero y lectores locales desde
   el proceso principal de Electron.
4. **Cero pérdida de estado compartido**: mientras el router/WiFi del local
   funcione, caja, bar, meseros, anfitrionas y móviles ven exactamente las
   mismas mesas, cuentas abiertas, turnos y stock en tiempo real aunque caiga
   Internet.

---

## 3. Reglas de autoridad y resolución de conflictos

Basado en `docs/AUDITORIA_SYNC_OFFLINE.md`, la sincronización debe operar por
**clase de dato y autoridad explícita**, nunca como maestro-maestro ciego:

| Clase                        | Dominios / Tablas                                                                                                                                                                                          | Autoridad                                                | Comportamiento sin Internet                                                                                                      | Sincronización al reconectar                                                                                                                           |
| :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OP** (Operación)           | `ventas`, `pedidos`, `cuentas`, `servicios`, `solicitudes_atencion`, `entradas_clientes`, `colaciones`, `reservas_quincho`, `asistencias`, `clientes`, `limpieza_*`, `inventario_movimientos`, `anticipos` | **Nodo Local**                                           | Escritura y lectura completa en LAN.                                                                                             | Bidireccional por eventos idempotentes (`sync_outbox` → `sync_inbox`) respetando `device_date`.                                                        |
| **MA** (Maestro)             | `productos`, `categorias`, `inventario_presentaciones`, `habitaciones`, `usuarios`, `roles`, `permissions`, `configuraciones`                                                                              | **VPS** (o nodo único designado)                         | Lectura local completa; edición restringida o marcada para revisión si ocurre en corte.                                          | Replicación **VPS → Nodo Local** al reconectar; si hubo alta excepcional local, pasa por revisión de conflicto si choca clave única.                   |
| **DI** (Dinero irreversible) | `cajas`, `retiros_caja`, `solicitudes_cierre_caja`, `pagos_nomina`, `gratificaciones`, `comisiones`, `propinas`, `horas_extras`, `devoluciones_ventas`, `solicitudes_anulacion_*`                          | **Autoridad vigente** (Nodo Local durante turno abierto) | Se opera normal en el Nodo Local; la VPS bloquea escrituras administrativas de caja/nómina mientras el local tenga turno activo. | Replicación Local → VPS; si hubiera colisión en ambos lados, **nunca se fusiona automático** (se registra en `sync_conflicts` para resolución humana). |
| **EX** (Externo)             | Twilio (WhatsApp), Resend (Email), Expo Push, Hardware DVR remoto                                                                                                                                          | **Internet / Hardware**                                  | No bloquea transacciones locales; se registra en cola diferida.                                                                  | Al reconectar, envía pendientes vigentes (ej. comprobantes/correos) y descarta alertas caducadas por TTL.                                              |
| **EF / ME** (Efímero / Meta) | `error_logs`, `query_logs`, `notificaciones` efímeras, `sync_operations`, `_migrations`, `backups`                                                                                                         | **Solo nodo local**                                      | Opera normalmente en cada nodo.                                                                                                  | **No se replica** (evita romper deduplicación e historiales locales).                                                                                  |

---

## 4. Plan de Implementación por Fases

### Fase 0 — Definición de contratos de dominio y reglas de identidad (2–3 días)

- [ ] **Congelar la matriz de autoridad por módulo**: formalizar qué endpoints
      son editables solo en VPS cuando el Nodo Local está online vs cuáles
      operan siempre en el local.
- [ ] **Auditar identificadores y claves únicas naturales**:
  - Verificar que todas las tablas con PK numérica usen secuencias gestionadas
    por `scripts/sync/configure-id-sequences.mjs`.
  - Resolver `pedidos.codigo` (hoy único por convención) añadiendo prefijo de
    slot/nodo (ej. `L-` para local, `V-` para VPS) o índice único compuesto.
  - Definir estrategia ante colisiones de `clientes.run`, `usuarios.email` y
    `ventas.entrada_id`: si el registro ya existe en el peer, emitir conflicto
    en `sync_conflicts` o reconciliar por UUID/RUN según regla de negocio.
- [ ] **Definir contrato de eventos por `entityType`**: versionar
      (`schemaVersion = 1`) los payloads en
      `modules/sincronizacion/contracts.ts` para cada dominio (`venta`,
      `pedido`, `cuenta`, `servicio`, `entrada`, `caja`, `asistencia`,
      `inventario`, `cliente`, `colacion`, `quincho`, `personal`, `catalogo`).

---

### Fase 1 — Despliegue del Nodo Local LAN (base multi-usuario) (1 semana)

- [ ] **Hardware y red del local**:
  - Mini-PC / servidor Linux (Debian o Ubuntu) dedicado conectado por Ethernet
    al router del local + **UPS** para proteger PostgreSQL ante cortes
    eléctricos.
  - IP fija en el router + nombre DNS interno (`dashboard.lan`) y certificado
    TLS interno (CA raíz instalada en PCs Windows y dispositivos móviles).
- [ ] **Bootstrap inicial según `docs/NODO_LOCAL.md`**:
  - Tomar snapshot consistente de la VPS en ventana de mantenimiento.
  - Instalar PostgreSQL 18, Redis y Nginx en el nodo local.
  - Ejecutar `corepack pnpm db:migrate` y `corepack pnpm sync:configure-ids`
    (`SYNC_NODE_SLOT=0` en VPS, `SYNC_NODE_SLOT=1` en Local).
  - Copiar el estado inicial de `public/img/**` desde la VPS al almacenamiento
    compartido del Nodo Local.
  - Ejecutar `scripts/deploy/install-local-node.sh` para activar
    `lasmunecasderamon-local.service`, `lasmunecasderamon-local-db-backup.timer`
    y `lasmunecasderamon-local-sync-relay.timer`.
- [ ] **Validación de Fase 1**:
  - Verificar `https://dashboard.lan/api/health` con firewall UFW restringiendo
    HTTP/HTTPS a la LAN y bloqueando exposición externa de `3000`/`5432`.

---

### Fase 2 — Sincronización completa de BD y archivos (`Nodo Local ↔ VPS`) (2–3 semanas)

#### 2.1 Productores de eventos (Outbox transaccional)

- [ ] Integrar `encolarEventoSincronizacionEnTransaccion(trx, draft)` en la
      misma transacción SQL (`withTransaction` / `lib/transaction/`) de cada
      caso de uso en:
  - `modules/ventas/` (ventas, anulaciones, logs).
  - `modules/operacion/` (pedidos, cuentas, consumos, cobros, servicios,
    solicitudes de atención, habitaciones).
  - `modules/entradas/` (tickets emitidos, entregados, anulados).
  - `modules/caja/` (apertura, retiros, solicitudes y cierre de caja).
  - `modules/inventario/` (movimientos de stock, bar, compras, transferencias,
    limpieza, ajustes).
  - `modules/clientes/` (altas, ediciones, movimientos prepago, devoluciones).
  - `modules/asistencia/` (marcas, eventos biométricos consolidados).
  - `modules/personal/` y `modules/colaciones/` y `modules/quinchos/`.
  - `modules/identidad/` y `modules/configuracion/` (desde la autoridad MA hacia
    el peer).

#### 2.2 Consumidor / Aplicador idempotente de `sync_inbox`

- [ ] Crear el procesador de inbox (por ejemplo
      `workflows/sincronizacion-aplicar.ts` + registro de handlers por
      `entityType` en `modules/sincronizacion/`):
  - Leer eventos en `sync_inbox` con `status = 'received'` ordenados causalmente
    por `origin_node_id`, `source_sequence` (y respetando dependencias: ej.
    crear cuenta/cliente antes de su cobro).
  - Ejecutar la aplicación dentro de transacción usando `idempotencyKey`,
    cambiando estado a `'applied'` o `'conflict'` (registrando detalle en
    `sync_conflicts`).
  - Integrar la ejecución del aplicador al final de
    `workflows/sincronizacion-relay.ts` y tras `POST /api/sync/v1/events`.

#### 2.3 Política de stock e inventario concurrente

- [ ] Permitir que ventas/consumos ocurridos offline no se rechacen en
      `sync_inbox` por falta de stock momentánea en el peer: registrar el
      descuento + generar registro/alerta de ajuste de inventario para revisión
      administrativa.

#### 2.4 Replicación de archivos (`public/img/**`)

- [ ] Crear cola/manifiesto de archivos binarios (`sync_media_outbox` o campo en
      eventos que referencien imágenes de productos, usuarios o bauchers).
- [ ] Exponer endpoints autenticados por mTLS + HMAC en `/api/sync/v1/media`
      (subida/descarga por hash SHA-256) y dispararlos desde
      `workflows/sincronizacion-relay.ts` antes de marcar el evento de negocio
      como aplicado si depende de una foto.

#### 2.5 Cola diferida de integraciones externas (Twilio / Resend / Expo Push)

- [ ] Desacoplar envíos externos de la respuesta HTTP crítica: guardar intención
      en tabla de cola de envíos con `expires_at` y `max_attempts`.
- [ ] Si falla por falta de Internet en el local, no abortar la operación ni
      dejar `sync_operations` en error; reintentar cuando vuelva WAN si sigue
      dentro de la ventana de vigencia.

#### 2.6 Observabilidad y resolución humana en el Dashboard

- [ ] Añadir endpoint de estado (`/api/sync/status` o ampliar `sync-operations`)
      para mostrar: estado de conexión con VPS, cantidad de eventos pendientes
      en `sync_outbox`, última sincronización exitosa y conflictos en
      `sync_conflicts`.
- [ ] Añadir vista/panel en Configuración/Auditoría para inspeccionar y resolver
      conflictos (`DI`, duplicados de RUN/DNI, descuadres de stock).

---

### Fase 3 — Adaptación Offline / LAN-First de la App Móvil (`lasmunecasderamon-app`) (1–2 semanas)

#### 3.1 Conectividad real en LAN sin Internet (`services/connectivity.ts`)

- [ ] **Corregir `classifyNetworkState`**: actualmente
      `snapshot.isInternetReachable === false` fuerza `'offline'`, lo cual
      bloquearía al teléfono si está en el WiFi del local pero sin Internet.
- [ ] Cambiar la verificación a **alcanzabilidad del servidor activo**
      (`/api/health` con timeout corto de ~1.5–2 s), combinada con
      `NetInfo`/`expo-network` para detectar cambios de WiFi/datos móviles.

#### 3.2 Selector dinámico LAN ↔ VPS (`api/base-url.ts` y `api/request.ts`)

- [ ] Reemplazar los valores estáticos en tiempo de carga (`BASE_URL` /
      `API_URL`) por un resolver dinámico con caché corta:
  1. Si hay WiFi activo, probar primero la URL del **Nodo Local**
     (`EXPO_PUBLIC_LOCAL_API_BASE_URL`, ej. `https://dashboard.lan`).
  2. Si el Nodo Local no responde (usuario fuera del local en 4G/casa), usar
     `PROD_API_BASE_URL` (VPS).
  3. Propagar el cambio al cliente SSE (`react-native-sse`) y a las URLs de
     imágenes.

#### 3.3 Ampliar SQLite (`lasmunecas-offline-mirror.db`)

- [ ] **Lectura offline completa (`mirror_cache`)**: asegurar que catálogo de
      productos, presentaciones, habitaciones, categorías, cuentas activas y
      permisos del rol se hidraten vía `readThrough` al iniciar sesión y tras
      cada SSE/sync.
- [ ] **Outbox móvil (`services/outbox/`)**:
  - Migrar definitivamente cualquier resto de `services/offlineSync.ts`
    (`AsyncStorage`) hacia `outbox` en `expo-sqlite`.
  - Mantener las 4 intenciones actuales (`order.create`, `sale.create`,
    `account.consumptions`, `account.checkout`) y agregar las adicionales que
    usen los roles móviles (ej. entrega/anulación de entradas, solicitudes de
    atención, limpieza, marcas de asistencia si aplica), todas con
    `x-idempotency-key` + `device_date` (`stampDeviceDate`).
- [ ] **Banner de estado en la app**: mostrar claramente al mesero/anfitriona si
      está operando vía _LAN Local (sin internet)_, _Nube (Online)_ o _Offline
      del teléfono (N acciones en cola)_.

---

### Fase 4 — App de Escritorio con Electron (`desktop/`) (1–2 semanas)

Crear un paquete nuevo `desktop/` dentro del workspace (`pnpm-workspace.yaml`)
para no mezclar dependencias de Electron con el build web de Next.js.

#### 4.1 Shell de escritorio y conexión

- [ ] **Ventana principal Electron**: carga la URL del **Nodo Local**
      (`https://dashboard.lan`) con fallback configurable a la VPS para
      administradores remotos.
- [ ] **Confianza TLS interna**: cargar la CA raíz del local dentro de Electron
      (`app.on('certificate-error')` validando fingerprint/CA interna explícita,
      sin desactivar verificación global) para evitar errores de certificado
      autofirmado en las PCs de caja.
- [ ] **Gestión de ventanas / sesiones**: persistencia controlada de sesión,
      bloqueo de múltiples instancias accidentales
      (`app.requestSingleInstanceLock()`), icono en bandeja (_system tray_) y
      arranque automático con Windows en PCs de caja/bar.

#### 4.2 Integración nativa POS (Main Process + `contextBridge`)

- [ ] **Impresión térmica silenciosa**: puente IPC
      `window.desktopPOS.printReceipt(...)` para enviar tickets, comandas de
      cocina/bar y reportes de cierre directo a impresoras térmicas USB/red
      (ESC/POS) sin abrir el diálogo de impresión de Windows.
- [ ] **Apertura de cajón de dinero**: comando ESC/POS al confirmar cobros en
      efectivo.
- [ ] **Soporte biométrico / periféricos locales**: si la PC de recepción
      conecta lectores USB/SDK local (`koffi` / `biometric-events-sdk.cjs`),
      exponer estado del dispositivo o correr el puente desde Electron.
- [ ] **Auto-actualización (`electron-updater`)**: publicar instaladores `.exe`
      (NSIS) servidos desde GitHub Releases o desde el propio Nodo Local para
      actualizar todas las PCs del local sin ir una por una.

#### 4.3 Modo autónomo opcional (solo si existe una PC aislada sin servidor LAN)

- [ ] Empaquetar `next build` (`output: 'standalone'`) iniciado como subproceso
      por Electron conectado a un PostgreSQL local en Windows, reutilizando
      exactamente la misma lógica de `sync/v1` contra la VPS. _(Solo activar
      para instalaciones de 1 sola PC; en locales multi-usuario usar siempre la
      Fase 1)._

---

### Fase 5 — Pruebas de Caos, Verificación y Despliegue (1 semana)

#### 5.1 Suite de pruebas automatizadas a añadir

- [ ] **Tests de integración PostgreSQL**:
  - Simular dos nodos (`Slot 0` y `Slot 1`) creando ventas, cuentas, consumos,
    entradas y cierres en paralelo, ejecutando `relay` + `aplicador`, y
    validando paridad total de filas y sumas de dinero.
  - Probar reenvío duplicado de lotes (idempotencia en `sync_inbox` y
    `sync_operations`).
  - Probar colisiones intencionales (doble cierre de caja, mismo RUN de cliente,
    stock insuficiente) verificando creación de registros en `sync_conflicts`.
- [ ] **Tests en app móvil (`lasmunecasderamon-app`)**:
  - Simular `isConnected: true, isInternetReachable: false` con Nodo Local
    activo → confirmar que no bloquea operaciones ni cae en falso offline.
  - Simular caída total de WiFi → encolar `order.create` +
    `account.consumptions` + `account.checkout` en
    `lasmunecas-offline-mirror.db` → reconectar y confirmar orden causal.

#### 5.2 Simulacro en vivo (Game Day antes de producción)

- [ ] Conectar al menos **2 PCs Electron + 2 teléfonos Expo** al Nodo Local en
      ambiente de pruebas.
- [ ] Cortar cable WAN (sin Internet) durante 30 minutos de operación continua
      (ventas, bar, cuentas, fotos de baucher, asistencia, cierre parcial).
- [ ] Reconectar Internet y auditar:
  1. `sync_outbox` queda en 0 pendientes.
  2. `public/img/**` coincide en la VPS.
  3. Totales de caja, ventas e inventario cuadran 1:1 entre Nodo Local y VPS.
  4. Cero duplicados en tablas de negocio.

---

## 5. Orden recomendado de ejecución (ruta crítica)

1. **Fase 0 + Fase 1**: despliegas el **Nodo Local LAN** → desde aquí, si falla
   Internet, el local ya sigue trabajando con múltiples usuarios y WiFi.
2. **Fase 4 (núcleo Electron)**: entregas la app de escritorio apuntando al Nodo
   Local + impresión térmica silenciosa.
3. **Fase 3 (ajustes LAN-first en Expo)**: el móvil deja de depender de Internet
   cuando está en el WiFi del local y sigue usando su SQLite ante microcortes.
4. **Fase 2 (Sync bidireccional completo + media + conflictos)**: se habilita la
   sincronización automática bidireccional hacia/desde la VPS al recuperar
   Internet.
5. **Fase 5**: simulacro completo de corte y paso a producción.
