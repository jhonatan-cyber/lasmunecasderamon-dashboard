import 'dotenv/config';
import pg from 'pg';

const PUERTOS = [process.env.DB_PORT, '5432'].filter(Boolean);
const ZONA = 'America/Santiago';
export const TOTAL_CAJAS = Number(process.env.PERF_CAJAS || 1200);

export async function conectar() {
  for (const puerto of PUERTOS) {
    const cliente = new pg.Client({
      host: '127.0.0.1',
      port: Number(puerto),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME
    });
    try {
      await cliente.connect();
      // La sesion usa la zona del negocio: los timestamps sin zona que se
      // guardan deben coincidir con la hora local que usa la aplicacion.
      await cliente.query("SET TIME ZONE '" + ZONA + "'");
      return { cliente, puerto: String(puerto) };
    } catch (error) {
      await cliente.end().catch(() => {});
    }
  }
  throw new Error('No se pudo conectar a Postgres en los puertos ' + PUERTOS.join(', '));
}

/** Fecha y hora local del negocio (America/Santiago), como timestamp sin zona. */
export function negocio(d) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(d);
  const valor = {};
  for (const q of partes) valor[q.type] = q.value;
  return (
    valor.year +
    '-' +
    valor.month +
    '-' +
    valor.day +
    ' ' +
    valor.hour +
    ':' +
    valor.minute +
    ':' +
    valor.second
  );
}

/** El total de cajas se inyecta con un placeholder para no depender de la concatenacion. */
function conTotal(sql, total) {
  return sql.split('__TOTAL__').join(String(total));
}

/**
 * Siembra un historico plausible: una caja por turno (dos por dia) repartida
 * en 730 dias. Cada venta se asigna a una caja concreta, de modo que acotar la
 * consulta del pronostico a las cajas comparadas sea realmente selectivo, como
 * en produccion.
 */
export async function sembrar(cliente, numVentas, numServicios) {
  const habitacion = await cliente.query(
    'SELECT id_habitacion FROM habitaciones ORDER BY id_habitacion LIMIT 1'
  );
  const habId = habitacion.rows[0] ? habitacion.rows[0].id_habitacion : null;
  const total = TOTAL_CAJAS;

  // Cajas: g = 1 es la mas antigua, g = __TOTAL__ la mas reciente y abierta.
  const sqlCajas = [
    'INSERT INTO cajas (id_caja, fecha_apertura, monto_apertura, efectivo, tarjeta, monto_cierre, venta, fecha_cierre, estado)',
    "SELECT 'perf-caja-' || lpad(g::text, 5, '0'),",
    "  (CASE WHEN g = __TOTAL__ THEN (now() - interval '3 hours')",
    "    ELSE (now() - (((__TOTAL__ - g) / 2) * interval '1 day')) END)::timestamp,",
    '  100000, 500000, 0, 500000, 0,',
    "  (CASE WHEN g = __TOTAL__ THEN (now() - interval '3 hours')",
    "    ELSE (now() - (((__TOTAL__ - g) / 2) * interval '1 day')) END)::timestamp + interval '8 hours',",
    '  CASE WHEN g = __TOTAL__ THEN 1 ELSE 0 END',
    'FROM generate_series(1, __TOTAL__) g'
  ].join('\n');
  await cliente.query(conTotal(sqlCajas, total));

  // La caja de cada venta se deriva de su numero de serie: el reparto es
  // uniforme y cada caja recibe la misma cantidad de operaciones.
  const exprCaja = "'perf-caja-' || lpad((((g - 1) % __TOTAL__) + 1)::text, 5, '0')";

  const sqlVentas = [
    'INSERT INTO ventas (id_venta, codigo, caja_id, habitacion_id, metodo_pago, propina, cargo_tarjeta, sub_total, total, total_comision, fecha_crea, estado, origen)',
    "SELECT 'perf-v-' || g, 'V-' || g, c.id_caja, $1::text,",
    "  (ARRAY['efectivo','tarjeta','transferencia'])[1 + floor(random() * 3)::int],",
    '  0, (CASE WHEN random() < 0.2 THEN 500 ELSE 0 END),',
    '  5000 + floor(random() * 40000)::int, 5000 + floor(random() * 40000)::int, 0,',
    "  c.fecha_apertura + random() * interval '8 hours',",
    "  (CASE WHEN random() < 0.08 THEN 3 WHEN random() < 0.1 THEN 4 ELSE 1 + floor(random() * 2)::int END), 'barra'",
    'FROM generate_series(1, $2) g',
    'JOIN cajas c ON c.id_caja = ' + exprCaja
  ].join('\n');
  await cliente.query(conTotal(sqlVentas, total), [habId, numVentas]);

  const sqlServicios = [
    'INSERT INTO servicios (id_servicio, codigo, habitacion_id, precio_habitacion, precio_servicio, iva, sub_total, total, tiempo, metodo_pago, caja_id, fecha_crea, estado, es_temporal)',
    "SELECT 'perf-s-' || g, 'S-' || g, $1::text,",
    '  5000 + floor(random() * 20000)::int, 3000 + floor(random() * 15000)::int, 0,',
    '  8000 + floor(random() * 35000)::int, 8000 + floor(random() * 35000)::int, 60,',
    "  (ARRAY['efectivo','tarjeta'])[1 + floor(random() * 2)::int], c.id_caja,",
    "  c.fecha_apertura + random() * interval '8 hours',",
    '  (CASE WHEN random() < 0.1 THEN 3 WHEN random() < 0.15 THEN 4 ELSE 1 + floor(random() * 2)::int END), 0',
    'FROM generate_series(1, $2) g',
    'JOIN cajas c ON c.id_caja = ' + exprCaja
  ].join('\n');
  await cliente.query(conTotal(sqlServicios, total), [habId, numServicios]);

  const conteo = await cliente.query(
    'SELECT (SELECT COUNT(*) FROM ventas)::int AS ventas, (SELECT COUNT(*) FROM servicios)::int AS servicios, (SELECT COUNT(*) FROM cajas)::int AS cajas'
  );
  return conteo.rows[0];
}
