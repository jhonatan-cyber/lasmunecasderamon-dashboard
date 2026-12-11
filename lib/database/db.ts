import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import { env } from '@/lib/utils/env';
import { prepareQuery } from './postgres.cjs';
import { perfilActivo, registrarConexion, registrarConsulta } from './perfilConsultas';

/**
 * Ejecuta una consulta y, en desarrollo, la anota en el perfil de rendimiento
 * (`lib/database/perfilConsultas.ts`). En producción `perfilActivo()` es `false` y lo único
 * que se paga es la llamada.
 *
 * Cuando el pool está frío se toma el cliente explícitamente para medir por
 * separado el establecimiento de la conexión. Sin esa separación, la primera
 * consulta de cada proceso se llevaba dentro del tiempo de PostgreSQL el costo
 * del handshake TCP —unos 65 ms medidos frente a 0,05 ms de ejecución— y
 * aparecía como la consulta lenta del flujo. No es un problema de índice: es
 * contabilidad mal atribuida.
 */
async function ejecutar<T>(sql: string, params: any[] = []): Promise<{ rows: T; command: string }> {
  const pool = getPool();
  if (!perfilActivo()) {
    const result = await pool.query(prepareQuery(sql, params));
    return { rows: result.rows as T, command: result.command };
  }
  const frio = pool.totalCount === 0;
  if (!frio) {
    const inicio = Date.now();
    const result = await pool.query(prepareQuery(sql, params));
    registrarConsulta(sql, Date.now() - inicio);
    return { rows: result.rows as T, command: result.command };
  }

  const inicioConexion = Date.now();
  const cliente = await pool.connect();
  registrarConexion(Date.now() - inicioConexion);
  try {
    const inicio = Date.now();
    const result = await cliente.query(prepareQuery(sql, params));
    registrarConsulta(sql, Date.now() - inicio);
    return { rows: result.rows as T, command: result.command };
  } finally {
    cliente.release();
  }
}

const defaultConfig = {
  host: env.DB_HOST,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  port: env.DB_PORT,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
  options:
    '-c timezone=America/Santiago -c statement_timeout=8000 -c idle_in_transaction_session_timeout=30000'
};

declare global {
  var __lasMunecasPgPool: Pool | undefined;
}
function getPool(): Pool {
  if (!globalThis.__lasMunecasPgPool) {
    const pool = new Pool(defaultConfig);
    pool.on('error', error => console.error('[PostgreSQL pool]', error.message));
    globalThis.__lasMunecasPgPool = pool;
  }
  return globalThis.__lasMunecasPgPool;
}

export type TransactionQuery = <R = any>(sql: string, params?: any[]) => Promise<R>;

function changesData(command: string, sql: string): boolean {
  // PostgreSQL reports SELECT for a writable CTE, so inspect that case too.
  return (
    /^(INSERT|UPDATE|DELETE|MERGE|TRUNCATE|ALTER|DROP|CREATE)$/.test(command) ||
    (command === 'SELECT' &&
      /^\s*WITH\b/i.test(sql) &&
      /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/i.test(sql))
  );
}

/**
 * Tablas que la sentencia escribe.
 *
 * Se deduce del SQL, no del nombre de la operacion: una transaccion de caja
 * escribe en varias tablas y cada una invalida un alcance distinto. Si la
 * tabla no se puede deducir, se devuelven todas lasalcances (invalidacion
 * completa), que es el comportamiento seguro.
 */
const PATRONES_ESCRITURA: ReadonlyArray<RegExp> = [
  /\bINSERT\s+(?:INTO\s+)?"?([a-z_][a-z0-9_]*)"?/gi,
  /\bUPDATE\s+(?:ONLY\s+)?"?([a-z_][a-z0-9_]*)"?/gi,
  /\bDELETE\s+(?:FROM\s+)?(?:ONLY\s+)?"?([a-z_][a-z0-9_]*)"?/gi,
  /\bTRUNCATE\s+(?:TABLE\s+)?"?([a-z_][a-z0-9_]*)"?/gi,
  /\bMERGE\s+INTO\s+"?([a-z_][a-z0-9_]*)"?/gi
];

/**
 * Palabras que pueden quedar como "tabla" cuando el SQL no lleva el nombre.
 *
 * Por ejemplo `ON CONFLICT DO UPDATE SET` deja "SET" justo despues de
 * UPDATE: sin este filtro, un upsert pareceria una escritura en una tabla
 * desconocida y dispararia una invalidacion completa.
 */
const PALABRAS_NO_TABLA = new Set([
  'set',
  'values',
  'select',
  'from',
  'where',
  'into',
  'table',
  'only',
  'and',
  'or',
  'using',
  'returning',
  'on',
  'conflict',
  'do'
]);

/** Tablas escritas por la sentencia; vacia si no se puede deducir. */
function tablasDeEscritura(command: string, sql: string): string[] {
  if (!changesData(command, sql)) return [];
  const tablas = new Set<string>();
  for (const patron of PATRONES_ESCRITURA) {
    patron.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = patron.exec(sql)) !== null) {
      const tabla = match[1].toLowerCase();
      if (PALABRAS_NO_TABLA.has(tabla)) continue;
      tablas.add(tabla);
    }
  }
  return [...tablas];
}

/**
 * Invalida la cache del dashboard segun las tablas escritas.
 *
 * Solo se rotan los alcances de esas tablas: una escritura de personal no
 * invalida las series de ventas. Cuando no se puede saber que tabla cambio
 * (un DDL, por ejemplo) se invalida todo, que es el comportamiento seguro.
 */
async function invalidateAfterCommit(tablas: string[]): Promise<void> {
  try {
    const { invalidateDashboardCache } = await import('@/lib/cache/dashboardCache');
    const { alcancesDeTablas, DASHBOARD_ALCANCES } = await import('@/lib/cache/dashboardAlcances');
    if (tablas.length === 0) {
      await invalidateDashboardCache();
      return;
    }
    const alcances = alcancesDeTablas(tablas);
    if (alcances.length === 0) return;
    if (alcances.length === DASHBOARD_ALCANCES.length) {
      await invalidateDashboardCache();
      return;
    }
    await invalidateDashboardCache(alcances);
  } catch {
    // A committed write must never be reported as failed because of the cache.
    console.warn('[DashboardCache] No se pudo invalidar tras confirmar la escritura');
  }
}

export async function query<T = any>(sql: string, params: any[] = []): Promise<T> {
  // Do not retry writes: a lost connection can occur after the server committed.
  const { rows, command } = await ejecutar<T>(sql, params);
  if (changesData(command, sql)) await invalidateAfterCommit(tablasDeEscritura(command, sql));
  return rows;
}

export async function withTransaction<T>(
  callback: (trx: TransactionQuery) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  // Tablas escritas por la unidad: cada una invalida un alcance distinto.
  const tablas = new Set<string>();
  let cambio = false;
  let value: T;
  try {
    await client.query('BEGIN');
    const trx: TransactionQuery = async <R>(sql: string, params: any[] = []) => {
      if (perfilActivo()) {
        const inicio = Date.now();
        const result = await client.query(prepareQuery(sql, params));
        registrarConsulta(sql, Date.now() - inicio);
        cambio ||= changesData(result.command, sql);
        for (const tabla of tablasDeEscritura(result.command, sql)) tablas.add(tabla);
        return result.rows as R;
      }
      const result = await client.query(prepareQuery(sql, params));
      cambio ||= changesData(result.command, sql);
      for (const tabla of tablasDeEscritura(result.command, sql)) tablas.add(tabla);
      return result.rows as R;
    };
    value = await callback(trx);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  if (cambio) await invalidateAfterCommit([...tablas]);
  return value;
}

// Lista blanca de tablas permitidas para rawQuery
const ALLOWED_RAW_TABLES = new Set([
  'asistencias',
  'usuarios',
  'roles',
  'ventas',
  'servicios',
  'cuentas',
  'productos',
  'categorias',
  'pedidos',
  'detalle_pedidos',
  'detalle_pedidos_anfitrionas',
  'detalle_servicios',
  'detalle_ventas',
  'detalle_cuentas',
  'clientes',
  'clientes_prepago_movimientos',
  'anticipos',
  'propinas',
  'detalle_propinas',
  'comisiones',
  'detalle_comisiones',
  'horas_extras',
  'gratificaciones',
  'cajas',
  'logins',
  'habitaciones',
  'codigos',
  'permisos',
  'role_permissions',
  'permissions',
  'configuraciones',
  'notificaciones',
  'backups',
  'eventos',
  'solicitudes_anulacion_ventas',
  'solicitudes_anulacion_servicios',
  'solicitudes_anulacion_cuentas',
  'solicitudes_servicios',
  'solicitudes_atencion',
  'historial_anticipos',
  'anticipo_historial',
  'pagos',
  'push_tokens',
  'query_logs',
  '_postgres_migrations',
  'audit_logs'
]);

function validateTableNames(sql: string): boolean {
  const tableRefPattern = /(?:FROM|JOIN|UPDATE|INTO|TABLE)\s+"?(\w+)"?/gi;
  let match;
  while ((match = tableRefPattern.exec(sql)) !== null) {
    const tableName = match[1].toLowerCase();
    if (!ALLOWED_RAW_TABLES.has(tableName)) {
      return false;
    }
  }
  return true;
}

export async function rawQuery(sql: string) {
  if (!validateTableNames(sql)) {
    throw new Error('Seguridad: Tabla no permitida en rawQuery');
  }
  const { rows, command } = await ejecutar<any>(sql);
  if (changesData(command, sql)) await invalidateAfterCommit(tablasDeEscritura(command, sql));
  return rows;
}

export async function testConnection() {
  try {
    await getPool().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export function generateUUID(): string {
  return randomUUID();
}

/**
 * Sondeo de vida de la conexión. Vive acá y no en la ruta de health para que un
 * endpoint de infraestructura no tenga que escribir SQL: el `SELECT 1` es del
 * driver, no de un dominio.
 */
export async function verificarConexion<T = any>(): Promise<T> {
  return query<T>('SELECT 1 as health_check');
}

const database = {
  query,
  withTransaction,
  testConnection,
  get pool() {
    return getPool();
  },
  generateUUID
};

export default database;
