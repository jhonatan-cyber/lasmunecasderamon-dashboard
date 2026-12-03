import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  AUTHENTICATED_ONLY_APIS,
  KIOSK_DEVICE_APIS,
  PUBLIC_PATHS
} from '@/lib/constants/route-permissions';
import {
  classifyGuard,
  exportedMethods,
  listApiRouteFiles,
  routeFromFilePath,
  type GuardLevel
} from './_walk-helpers';

/**
 * La matriz de autorización.
 *
 * El sistema tiene dos capas que deben coincidir: el middleware (`proxy.ts`, con
 * PUBLIC_PATHS como única barrera para quien no trae token) y el guard por ruta
 * (withRoute con su config, o lógica propia del handler). Históricamente divergían: había
 * rutas con `withPublicRoute` que el middleware igual bloqueaba sin sesión —funcionaban de
 * casualidad y mentían sobre su nivel real— y rutas de escritura sin guard explícito.
 *
 * Este test recorre TODAS las rutas API del árbol y las compara contra la política escrita
 * acá abajo. Si falla al agregar una ruta nueva, la ruta no declara su nivel de acceso:
 * agregá el guard correcto y, si es genuinamente pública, declarala en PUBLIC_PATHS y en
 * la política con el motivo.
 *
 * Convenciones del triage (2026-09):
 *
 *  1. `withPublicRoute` es, en la práctica de este repo, "lee la sesión dentro del
 *     handler con getAuth y funciona igual sin ella". El middleware solo deja pasar
 *     estas rutas si están en PUBLIC_PATHS, así que el nivel real es el del middleware.
 *     La convención se permite, pero una ruta con withPublicRoute que NO esté en la
 *     política pública no puede figurar en PUBLIC_PATHS (y viceversa).
 *  2. Un endpoint público es una decisión con motivo. Cada entrada de la política tiene
 *     el porqué de no exigir sesión.
 *  3. El kiosko es una credencial propia de dispositivo, ni pública ni de persona.
 */

interface RouteMethod {
  route: string;
  method: string;
  guard: GuardLevel;
}

function scanApiRoutes(): RouteMethod[] {
  const out: RouteMethod[] = [];
  for (const file of listApiRouteFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    const route = routeFromFilePath(file);
    for (const { method, snippet } of exportedMethods(source)) {
      out.push({ route, method, guard: classifyGuard(method, snippet) });
    }
  }
  return out;
}

// ─── La política escrita ────────────────────────────────────────────────────────

/**
 * Wrappers compuestos de proyecto considerados guard válido. Hoy está vacío: los
 * handlers que componían rate limit en memoria se migraron a `withPublicRoute` +
 * el limitador de proxy.ts.
 */
const KNOWN_COMPOUND_WRAPPERS = new Set<string>([]);

/** Métodos que cambian estado: exigen guard con sesión o credencial propia. */
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Rutas API genuinamente públicas: figuran en PUBLIC_PATHS y su handler lo declara con
 * withPublicRoute (o el wrapper compuesto correspondiente). El valor es el motivo por el
 * que NO exige sesión.
 */
const PUBLIC_API_POLICY: Record<string, string> = {
  // Ciclo de sesión (rate-limited en proxy.ts).
  '/api/auth/login': 'inicio de sesión',
  '/api/auth/logout': 'cierre de sesión incluso cuando el token venció',
  '/api/auth/reset-password': 'recuperación de contraseña por RUN',
  '/api/auth/register-first-user': 'primer administrador; el servicio rechaza si ya hay usuarios',
  '/api/auth/check-users':
    'pantalla de login: booleano hasUsers para ofrecer el registro del primer administrador',
  '/api/health': 'sondeo de infraestructura',
  // Sin sesión de usuario: los peers firman cada request y el relay usa un token dedicado.
  '/api/sync/v1/ack': 'confirmación de entrega autenticada con HMAC del peer configurado',
  '/api/sync/v1/events': 'recepción de eventos autenticada con HMAC del peer configurado',
  '/api/sync/v1/outbox': 'consulta del outbox autenticada con HMAC del peer configurado',
  '/api/sync/v1/relay': 'disparo del relay protegido por token Bearer dedicado',
  '/api/whatsapp/webhook': 'webhook de WhatsApp, verificado por firma',
  '/api/whatsapp/status':
    'estado de entrega de WhatsApp; exige firma de Twilio y Account SID configurado',
  // Páginas de confirmación por enlace de un solo uso (token en la URL, sin sesión):
  '/api/sales/cancellation-request': 'confirmación de anulación por token de un solo uso',
  '/api/sales/process-cancellation': 'confirmación de anulación por token de un solo uso',
  '/api/services/cancellation-request': 'confirmación de anulación por token de un solo uso',
  '/api/services/process-cancellation': 'confirmación de anulación por token de un solo uso',
  '/api/accounts/cancellation-request': 'confirmación de anulación por token de un solo uso',
  '/api/accounts/process-cancellation': 'confirmación de anulación por token de un solo uso',
  '/api/cashregister/closing-request': 'confirmación de cierre de caja por token de un solo uso',
  '/api/cashregister/closing-pdf': 'PDF del cierre por el token impredecible de la solicitud',
  '/api/cashregister/pdf-report':
    'PDF de caja para Twilio mediante token firmado de corta duración',
  '/api/cashregister/process-closing':
    'confirmación de cierre de caja por token de un solo uso (el administrador abre el link sin sesión)',
  '/api/advances/request-details': 'confirmación de anticipo por token de un solo uso',
  '/api/gratifications/request-details': 'confirmación de gratificación por token',
  '/api/gratifications/approve': 'confirmación de gratificación por token',
  // Públicos de producto:
  '/api/public/users': 'padrón para la pantalla del local (sin credenciales desde la 024)',
  '/api/timers/active': 'lectura de timers activos para pantallas del local',
  '/api/images/users/[filename]': 'fotos de perfil publicadas del personal',
  '/api/images/products/[filename]': 'imágenes de productos públicas del catálogo'
};

/**
 * Rutas que ya no existen pero siguen en las listas del middleware: se permiten por ahora
 * con motivo, y este test las tiene visibles para no olvidarlas.
 */
const TOLERATED_DEAD_ROUTES: Record<string, string> = {
  '/api/reviews/create': 'legado: la ruta real es /api/reviews; el dato quedó en el historial'
};

/** Rutas kiosko: la credencial es de dispositivo y la verifica cada handler. */
const KIOSK_POLICY: Record<string, string> = {
  '/api/kiosk/session': 'activacion por administrador y renovacion con credencial de dispositivo',
  '/api/kiosk/board': 'tablero; exige cookie de dispositivo firmada',
  '/api/kiosk/attendance/challenge': 'emite el desafío; exige cookie de dispositivo firmada',
  '/api/notifications/kiosk': 'canal SSE público con proyección mínima'
};

/** withPublicRoute legítimo fuera de PUBLIC_PATHS: sesión leída dentro del handler. */
const SESSION_WRAPPED_POLICY: Record<string, string> = {
  '/api/kiosk/session':
    'GET informa estado; PATCH exige credencial de dispositivo vigente; POST y DELETE exigen administrador',
  '/api/attendance/register': 'exige sesión dentro del handler y valida el desafío de asistencia',
  '/api/auth/logout': 'cierre de sesión; con o sin token el resultado es el mismo',
  '/api/auth/refresh':
    'renovación de sesión: el middleware valida el refresh token y el handler rota el par',
  '/api/error-logs': 'POST ingesta de errores del cliente (logErrorToService, aún sin cablear)',
  '/api/reviews':
    'reseñas de clientes; arma un enlace de WhatsApp para el admin (sin escribir a la base)',
  '/api/orders/check-active-room': 'polling del modal de pedidos; GET equivalente exige sesión',
  '/api/csp-violation': 'report-uri de CSP; el navegador no envía el flujo autenticado',
  '/api/ping': 'telemetría de montaje del cliente; solo escribe un log',
  '/api/notifications/sse':
    'stream SSE: lee la sesión al abrir y no puede pasar por withRoute (normaliza la respuesta)',
  '/api/orders/sse': 'stream SSE de pedidos: lee la sesión al abrir y no puede pasar por withRoute',
  '/api/payroll': 'GET con payroll.view en el middleware; el POST usa withRoute payroll.write',
  '/api/reports/cash-register':
    'GET con reports.view en el middleware (handler solo arma la respuesta)',
  '/api/reports/commissions':
    'GET con reports.view en el middleware (handler solo arma la respuesta)',
  '/api/reports/sales': 'GET con reports.view en el middleware (handler solo arma la respuesta)',
  '/api/roles/[id]/permissions':
    'GET con roles.view en el middleware; el PUT usa withRoute roles.write',
  '/api/roles/[id]':
    'GET con roles.view en el middleware; PUT/DELETE con withRoute roles.write/delete',
  '/api/roles/[id]/users': 'GET con roles.view en el middleware (handler solo arma la respuesta)',
  '/api/roles/admin/permissions':
    'GET con roles.view en el middleware (handler solo arma la respuesta)',
  '/api/roles': 'GET con roles.view en el middleware; el POST usa withRoute roles.write'
};

/**
 * Rutas que declaran `access: 'authenticated'`: cualquier sesión válida, sin permiso de
 * módulo. Es el nivel más laxo que existe y por eso se documenta una por una.
 *
 * Antes esta lista era el residuo de una convención legacy: 41 lecturas operativas que
 * solo exigían sesión porque el handler no declaraba nada. La migración las repartió —
 * las que tienen módulo en la matriz declaran su par (`sales.read`, `clients.read`…) y
 * las que no (servicios, calendario, catálogos compartidos) quedaron acá con su motivo.
 * Lo que resta en `authenticated` es una decisión, no un olvido.
 */
const SESSION_ONLY_POLICY: Record<string, string> = {
  '/api/auth/change-password':
    'cambio forzado tras el login: exige sesión válida y renueva los tokens del usuario',
  '/api/bar':
    'catálogo del bar: el formulario de privados lo usa la anfitriona, que no tiene products.view',
  '/api/calendar': 'calendario personal de cualquier rol',
  '/api/calendar/data': 'calendario personal de cualquier rol',
  '/api/cron/check-timers': 'cron interno: no hay usuario que autorizar',
  '/api/hostesses': 'padrón de anfitrionas para ventas, pedidos y covers',
  '/api/hostesses/available': 'padrón de anfitrionas para asignar servicios',
  '/api/permissions': 'catálogo de permisos: lo leen la pantalla de roles y la de ajustes',
  '/api/rooms': 'catálogo de habitaciones que el modal de covers usa desde la barra',
  '/api/service-requests': 'la campana del header la consulta cualquier rol',
  '/api/service-requests/pending-count': 'contador de la campana del header, cualquier rol',
  '/api/services': 'servicios propios y ajenos según rol; el POST ya valida el rol en el handler',
  '/api/services/[id]': 'detalle que la anfitriona consulta de su propio servicio',
  '/api/services/by-dates': 'rango de servicios para las pantallas de rol',
  '/api/users/[id]/permissions': 'cada sesión lee sus propios permisos (el proxy lo permite)',
  '/api/waiters': 'listado de personal para los formularios personales'
};

/** Toda la política pública sumada, para los tests de paridad con el middleware. */
const ALL_PUBLIC_ROUTES = { ...PUBLIC_API_POLICY, ...KIOSK_POLICY };

// ─── Matching del middleware ────────────────────────────────────────────────────

function isUnder(route: string, prefix: string): boolean {
  return route === prefix || route.startsWith(prefix + '/');
}

/** Nivel de barrera del middleware para esta ruta (lo que ve un request sin token). */
function middlewareBarrier(route: string): 'publica' | 'kiosko' | 'autenticada' {
  if (KIOSK_DEVICE_APIS.some(p => isUnder(route, p))) return 'kiosko';
  if (PUBLIC_PATHS.some(p => p.startsWith('/api/') && isUnder(route, p))) return 'publica';
  return 'autenticada';
}

// ─── El recorrido ───────────────────────────────────────────────────────────────

const routes = scanApiRoutes();
const routeIndex = new Map<string, RouteMethod[]>();
for (const rm of routes) {
  routeIndex.set(rm.route, [...(routeIndex.get(rm.route) ?? []), rm]);
}

describe('matriz de autorización de la API', () => {
  it('hay rutas que recorrer (el walker no se rompió en silencio)', () => {
    expect(routes.length).toBeGreaterThan(250);
  });

  it('cada entrada de la política corresponde a una ruta real o está tolerada con motivo', () => {
    const rutasReales = new Set(routes.map(r => r.route));
    const fantasmas = Object.keys(ALL_PUBLIC_ROUTES).filter(
      route => !rutasReales.has(route) && TOLERATED_DEAD_ROUTES[route] === undefined
    );
    expect(fantasmas, `La política declara rutas inexistentes: ${fantasmas.join(', ')}`).toEqual(
      []
    );
  });

  it('PUBLIC_PATHS de API solo declara rutas vivas o muertas toleradas', () => {
    const rutasReales = routes.map(r => r.route);
    const muertos = PUBLIC_PATHS.filter(
      p =>
        p.startsWith('/api/') &&
        !rutasReales.some(r => isUnder(r, p)) &&
        TOLERATED_DEAD_ROUTES[p] === undefined
    );
    expect(muertos, `PUBLIC_PATHS declara rutas inexistentes: ${muertos.join(', ')}`).toEqual([]);
  });

  it('AUTHENTICATED_ONLY_APIS no declara prefijos muertos sin motivo', () => {
    const rutasReales = routes.map(r => r.route);
    const muertos = AUTHENTICATED_ONLY_APIS.filter(
      p => !rutasReales.some(r => isUnder(r, p)) && TOLERATED_DEAD_ROUTES[p] === undefined
    );
    expect(muertos, `Prefijos muertos nuevos: ${muertos.join(', ')} — borralos`).toEqual([]);
  });

  it('KIOSK_DEVICE_APIS apunta a rutas que existen', () => {
    const rutasReales = routes.map(r => r.route);
    for (const prefix of KIOSK_DEVICE_APIS) {
      expect(
        rutasReales.some(r => isUnder(r, prefix)),
        `${prefix} declarado en KIOSK_DEVICE_APIS pero no hay rutas debajo`
      ).toBe(true);
    }
  });

  it('cada ruta pública del middleware está en la política con su motivo', () => {
    const faltantes = routes
      .filter(rm => middlewareBarrier(rm.route) === 'publica')
      .filter(rm => PUBLIC_API_POLICY[rm.route] === undefined)
      .map(rm => rm.route);
    expect(
      [...new Set(faltantes)],
      `Públicas sin motivo en la política: ${[...new Set(faltantes)].join(', ')}`
    ).toEqual([]);
  });

  it('cada ruta pública por política figura en PUBLIC_PATHS', () => {
    const faltantes = Object.keys(PUBLIC_API_POLICY).filter(
      route => middlewareBarrier(route) !== 'publica'
    );
    expect(
      faltantes,
      `La política las declara públicas pero el middleware las bloquea: ${faltantes.join(', ')}`
    ).toEqual([]);
  });

  it('las rutas kiosko son bare (verifican su credencial en el handler) y no públicas', () => {
    for (const rm of routes.filter(r => middlewareBarrier(r.route) === 'kiosko')) {
      expect(
        PUBLIC_API_POLICY[rm.route],
        `${rm.route} no debe estar en la política pública`
      ).toBeUndefined();
      if (
        rm.route.startsWith('/api/kiosk/devices') ||
        (rm.route === '/api/kiosk/session' && ['POST', 'DELETE'].includes(rm.method))
      ) {
        expect(rm.guard).toBe('withRoute:administrator');
        continue;
      }
      if (rm.route === '/api/kiosk/session') {
        expect(rm.guard).toBe('withPublicRoute');
        continue;
      }
      expect(
        ['bare', 'custom-wrapper'].includes(rm.guard),
        `${rm.route} (${rm.guard}): el kiosko verifica su credencial en el handler, no con auth de persona`
      ).toBe(true);
    }
  });

  it('ninguna ruta de escritura queda sin guard de sesión o credencial propia', () => {
    const violaciones: string[] = [];
    for (const { route, method, guard } of routes) {
      if (!WRITE_METHODS.has(method)) continue;
      // Con política declarada (pública por token/firma o legacy con sesión en handler).
      if (PUBLIC_API_POLICY[route] !== undefined || SESSION_WRAPPED_POLICY[route] !== undefined)
        continue;
      if (middlewareBarrier(route) === 'kiosko') continue; // credencial de dispositivo
      const protegida =
        guard === 'withRoute:permission' ||
        guard === 'withRoute:administrator' ||
        guard === 'withRoute:authenticated' ||
        guard === 'custom-wrapper';
      if (!protegida) violaciones.push(`${method} ${route} (${guard})`);
    }
    expect(violaciones, `Escrituras sin guard: ${violaciones.join('; ')}`).toEqual([]);
  });

  it('ningún handler queda sin nivel de acceso declarado', () => {
    // El caso que abrió esta regla: 41 lecturas dependían de que el middleware exigiera
    // sesión, sin declarar nada en el handler. Ahora cada una dice module/action,
    // `administrator`, `authenticated` o está en la política pública con su motivo.
    // `withRoute:public` es un withRoute con `auth: true` pero sin `module` ni `access`:
    // la sesión se exige, pero el nivel quedó sin declarar. Cuenta como hueco.
    const sinNivel = routes
      .filter(r => r.guard === 'bare' || r.guard === 'withRoute:public')
      .filter(
        r =>
          PUBLIC_API_POLICY[r.route] === undefined &&
          KIOSK_POLICY[r.route] === undefined &&
          SESSION_WRAPPED_POLICY[r.route] === undefined
      )
      .map(r => `${r.method} ${r.route}`);
    expect(
      sinNivel,
      `Rutas sin nivel declarado: ${sinNivel.join('; ')} — declarales module/action, ` +
        `access o su motivo en la política pública`
    ).toEqual([]);
  });

  it('cada ruta de sesión declarada tiene motivo y sigue siendo de sesión', () => {
    for (const [route, motivo] of Object.entries(SESSION_ONLY_POLICY)) {
      expect(motivo.length, `${route}: el motivo es demasiado corto`).toBeGreaterThan(10);
      const handlers = (routeIndex.get(route) ?? []).filter(
        h => h.guard === 'withRoute:authenticated'
      );
      expect(
        handlers.length,
        `${route} declara access authenticated en la política pero el handler ya no lo usa`
      ).toBeGreaterThan(0);
    }
  });

  it('cada withPublicRoute está en la política: nada de públicos accidentales', () => {
    const fuera = routes
      .filter(
        r =>
          r.guard === 'withPublicRoute' &&
          PUBLIC_API_POLICY[r.route] === undefined &&
          SESSION_WRAPPED_POLICY[r.route] === undefined
      )
      .map(r => `${r.method} ${r.route}`);
    expect(
      fuera,
      `withPublicRoute fuera de la política: ${fuera.join('; ')} — declaralo con motivo o cambiá a withRoute`
    ).toEqual([]);
  });

  it('los wrappers compuestos son los de la lista blanca', () => {
    const desconocidos: string[] = [];
    for (const { route } of routes.filter(r => r.guard === 'custom-wrapper')) {
      const file = listApiRouteFiles().find(f => routeFromFilePath(f) === route)!;
      const src = fs.readFileSync(file, 'utf8');
      for (const { method, snippet } of exportedMethods(src)) {
        const wrapper = new RegExp(
          `export\\s+(?:const|async\\s+function)\\s+${method}\\b[^=]*=\\s*([A-Za-z_$][\\w$]*)\\s*\\(`
        ).exec(snippet)?.[1];
        if (!wrapper || wrapper === 'withRoute' || wrapper === 'withPublicRoute') continue;
        if (!KNOWN_COMPOUND_WRAPPERS.has(wrapper)) {
          desconocidos.push(`${method} ${route} usa "${wrapper}"`);
        }
      }
    }
    expect(desconocidos, `Wrappers no reconocidos: ${desconocidos.join('; ')}`).toEqual([]);
  });

  it('las rutas de administración sensible son access: administrator', () => {
    for (const route of ['/api/error-logs', '/api/monitoring/slow-queries', '/api/auth/logs']) {
      const metodos = routeIndex.get(route) ?? [];
      expect(metodos.length, `${route} debería existir`).toBeGreaterThan(0);
      for (const { guard, method } of metodos) {
        if (method === 'POST' && route === '/api/error-logs') continue; // ingesta pública
        expect(
          guard,
          `${method} ${route}: administración debe declarar access: 'administrator'`
        ).toBe('withRoute:administrator');
      }
    }
  });

  it('cada handler exportado pertenece a un método HTTP estándar', () => {
    expect(routes.every(r => /^(GET|POST|PUT|PATCH|DELETE|HEAD)$/.test(r.method))).toBe(true);
  });

  it('el scan es determinista', () => {
    expect(scanApiRoutes()).toHaveLength(routes.length);
  });
});
