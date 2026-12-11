import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { logger } from '@/lib/utils/logger';

/**
 * Version global de la cache.
 *
 * Toda entrada lleva la version global en su clave, de modo que rotarla
 * invalida todo (comportamiento de una invalidacion completa) mientras que
 * rotar solo un alcance deja vivas las entradas que no dependen de el.
 */
const ALCANCE_GLOBAL = 'global';

/**
 * Lectura: resuelve la version vigente de la version global y de cada alcance
 * declarado, y busca el valor bajo la combinacion de esas versiones.
 *
 * La clave del valor incluye las versiones, asi que rotar un alcance deja la
 * entrada vieja inalcanzable en vez de tener que borrarla. Lua mantiene la
 * resolucion atomica: dos workers que toquen por primera vez un alcance
 * obtienen la misma version.
 *
 * Convencion de argumentos: KEYS son las claves de version (una por alcance,
 * la global primero) y ARGV[1] es el uuid de respaldo, ARGV[2] el prefijo de
 * los valores y ARGV[3] la clave.
 */
const READ = `
local uuid = ARGV[1]
local valuePrefix = ARGV[2]
local key = ARGV[3]
local composite = ''
for i = 1, #KEYS do
  local v = redis.call('GET', KEYS[i])
  if not v then
    v = uuid .. '-' .. i
    redis.call('SET', KEYS[i], v)
  end
  composite = composite .. v .. ':'
end
local value = redis.call('GET', valuePrefix .. composite .. key)
if value == false then value = '' end
return { composite, value }
`;

/**
 * Escritura: solo guarda el valor si las versiones siguen siendo las que se
 * leyeron. Si se rotó un alcance mientras la consulta corria, el valor es
 * viejo y no debe repoblar la cache.
 */
const WRITE = `
local valuePrefix = ARGV[1]
local key = ARGV[2]
local composite = ARGV[3]
local data = ARGV[4]
local ttl = ARGV[5]
local parts = {}
for s in string.gmatch(composite, '([^:]+):') do
  parts[#parts + 1] = s
end
if #parts ~= #KEYS then return 0 end
for i = 1, #KEYS do
  if redis.call('GET', KEYS[i]) ~= parts[i] then return 0 end
end
redis.call('SET', valuePrefix .. composite .. key, data, 'PX', ttl)
return 1
`;

/** Rotacion de las versiones de los alcances indicados. */
const ROTATE = `
local uuid = ARGV[1]
for i = 1, #KEYS do
  redis.call('SET', KEYS[i], uuid .. '-' .. i)
end
return 1
`;

export class RedisDashboardCache {
  private client: Redis | null = null;
  private connecting: Promise<Redis | null> | null = null;
  private retryAt = 0;
  private dirty = false;

  constructor(
    private readonly url: string,
    private readonly prefix: string
  ) {}

  private fail(client: Redis): void {
    client.disconnect();
    if (this.client === client) this.client = null;
    this.retryAt = Date.now() + 5000;
    // A write may have occurred while unavailable. Rotate on recovery.
    this.dirty = true;
    logger.warn('[DashboardCache] Redis no disponible; consultas directas hasta reconectar');
  }

  private scopeKey(alcance: string): string {
    return `${this.prefix}scope:${alcance}`;
  }

  private async connection(): Promise<Redis | null> {
    if (this.connecting) return this.connecting;
    if (this.client?.status === 'ready') return this.client;
    if (Date.now() < this.retryAt) return null;
    this.connecting = (async () => {
      const client = new Redis(this.url, {
        lazyConnect: true,
        connectTimeout: 500,
        commandTimeout: 500,
        enableOfflineQueue: false,
        retryStrategy: () => null,
        maxRetriesPerRequest: 0,
        autoResendUnfulfilledCommands: false
      });
      client.on('error', () => {});
      this.client = client;
      try {
        await client.connect();
        if (this.dirty) {
          await this.rotar(client, [ALCANCE_GLOBAL]);
          this.dirty = false;
        }
        return client;
      } catch {
        this.fail(client);
        return null;
      }
    })();
    try {
      return await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  /** Rota las versiones de los alcances indicados. */
  private async rotar(client: Redis, alcances: readonly string[]): Promise<void> {
    if (alcances.length === 0) return;
    await client.eval(
      ROTATE,
      alcances.length,
      ...alcances.map(alcance => this.scopeKey(alcance)),
      randomUUID()
    );
  }

  async getOrFetch<T>(
    key: string,
    fetch: () => Promise<T>,
    ttlMs = 15000,
    alcances: readonly string[] = []
  ): Promise<{
    data: T;
    fromCache: boolean;
    cacheMs: number;
  }> {
    // El orden se fija para que dos workers construyan la misma clave de valor.
    // La version global va siempre: es lo que permite invalidar todo de una vez.
    const alcancesEfectivos = [
      ALCANCE_GLOBAL,
      ...(alcances.length > 0 ? [...new Set(alcances)].sort() : [])
    ];

    let cacheMs = 0;
    let startedAt = performance.now();
    const client = await this.connection();
    cacheMs += performance.now() - startedAt;
    let composite: string | undefined;
    let cachedValue: string | null = null;
    if (client) {
      startedAt = performance.now();
      try {
        const result = (await client.eval(
          READ,
          alcancesEfectivos.length,
          ...alcancesEfectivos.map(alcance => this.scopeKey(alcance)),
          randomUUID(),
          `${this.prefix}value:`,
          key
        )) as [string, string];
        composite = result[0];
        cachedValue = result[1] === '' ? null : result[1];
      } catch {
        this.fail(client);
      } finally {
        cacheMs += performance.now() - startedAt;
      }
    }

    if (cachedValue !== null) {
      startedAt = performance.now();
      const data = JSON.parse(cachedValue) as T;
      cacheMs += performance.now() - startedAt;
      return { data, fromCache: true, cacheMs };
    }

    // Never retain a local fallback: workers could miss invalidations during an outage.
    const data = await fetch();
    if (client?.status === 'ready' && composite && ttlMs > 0) {
      startedAt = performance.now();
      try {
        await client.eval(
          WRITE,
          alcancesEfectivos.length,
          ...alcancesEfectivos.map(alcance => this.scopeKey(alcance)),
          `${this.prefix}value:`,
          key,
          composite,
          JSON.stringify(data),
          Math.min(ttlMs, 30000)
        );
      } catch {
        this.fail(client);
      } finally {
        cacheMs += performance.now() - startedAt;
      }
    }
    return { data, fromCache: false, cacheMs };
  }

  /**
   * Invalida las entradas de los alcances indicados.
   *
   * Sin argumentos rota la version global, que deja inalcanzables todas las
   * entradas: es el comportamiento de una invalidacion completa. Una lista
   * vacia no invalida nada.
   */
  async invalidate(alcances?: readonly string[]): Promise<void> {
    const objetivo = alcances === undefined ? [ALCANCE_GLOBAL] : [...new Set(alcances)];
    if (objetivo.length === 0) return;
    this.dirty = true;
    const client = await this.connection();
    if (!client) return;
    try {
      await this.rotar(client, objetivo);
      this.dirty = false;
    } catch {
      this.fail(client);
    }
  }

  close(): void {
    this.client?.disconnect();
    this.client = null;
  }
}
