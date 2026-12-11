/**
 * Linea base de SQL del dashboard (solo lectura).
 *
 * Usage: corepack pnpm exec node --import dotenv/config scripts/diagnostico/dashboard-sql-baseline.mjs
 *
 * Las consultas de las secciones 3, 4 y 5 son copias de lectura de:
 *   modules/reportes/dashboard/consultas.ts  (getRecentActivity, getSalesByMonth, getShiftForecast)
 * Si esas consultas cambian, este script se queda obsoleto: actualizalo en el mismo commit.
 *
 * No imprime credenciales: las lee del entorno.
 */
import 'dotenv/config';
import pg from 'pg';

const PUERTOS = [process.env.DB_PORT, '5432'].filter(Boolean);

async function conectar() {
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
      return { cliente, puerto: String(puerto) };
    } catch (error) {
      await cliente.end().catch(() => {});
    }
  }
  throw new Error('No se pudo conectar a Postgres en los puertos ' + PUERTOS.join(', '));
}

function seccion(titulo) {
  console.log('');
  console.log('## ' + titulo);
  console.log('');
}

async function bloque(cliente, titulo, sql, params = []) {
  seccion(titulo);
  try {
    const resultado = await cliente.query(sql, params);
    console.log('```json');
    console.log(JSON.stringify(resultado.rows, null, 2));
    console.log('```');
  } catch (error) {
    console.log('ERROR: ' + error.message);
  }
}

const { cliente, puerto } = await conectar();
console.log('# Linea base SQL del dashboard');
console.log('');
console.log('- Base: ' + process.env.DB_NAME + ' en 127.0.0.1:' + puerto);
console.log('- Generado por: scripts/diagnostico/dashboard-sql-baseline.mjs');

await bloque(
  cliente,
  'Inventario de filas',
  `SELECT
    (SELECT COUNT(*) FROM ventas)::int AS ventas,
    (SELECT COUNT(*) FROM servicios)::int AS servicios,
    (SELECT COUNT(*) FROM anticipos)::int AS anticipos,
    (SELECT COUNT(*) FROM horas_extras)::int AS horas_extras,
    (SELECT COUNT(*) FROM cajas)::int AS cajas,
    (SELECT COUNT(*) FROM habitaciones)::int AS habitaciones,
    (SELECT MIN(fecha_crea)::date FROM ventas) AS venta_mas_antigua,
    (SELECT MAX(fecha_crea)::date FROM ventas) AS venta_mas_reciente
  `
);

await bloque(
  cliente,
  'Indices sobre habitacion_id',
  `SELECT tablename, indexname, indexdef
   FROM pg_indexes
   WHERE indexdef ILIKE '%habitacion_id%'
   ORDER BY tablename, indexname`
);

await bloque(
  cliente,
  'EXPLAIN actividad reciente (getRecentActivity)',
  `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
   SELECT * FROM (
     SELECT 'venta' as type, id_venta as id, codigo, total as amount, fecha_crea as date, created_by as user_id, estado FROM ventas
     UNION ALL
     SELECT 'servicio' as type, id_servicio as id, codigo, total as amount, fecha_crea as date, created_by as user_id, estado FROM servicios
     UNION ALL
     SELECT 'anticipo' as type, id_anticipo as id, NULL as codigo, monto as amount, fecha_crea as date, usuario_id as user_id, estado FROM anticipos
     UNION ALL
     SELECT 'hora_extra' as type, id_hora_extra as id, NULL as codigo, total as amount, fecha_crea as date, usuario_id as user_id, estado FROM horas_extras
   ) act
   ORDER BY date DESC
   LIMIT 8`
);

await bloque(
  cliente,
  'EXPLAIN ventas por mes (getSalesByMonth)',
  `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
   SELECT TO_CHAR(fecha_crea, 'YYYY-MM') as mes, COUNT(*) as cantidad_ventas, SUM(total) as total_ventas
   FROM ventas
   WHERE estado IN (1, 2)
   GROUP BY TO_CHAR(fecha_crea, 'YYYY-MM')
   ORDER BY mes DESC
   LIMIT 12 OFFSET 0`
);

await bloque(
  cliente,
  'EXPLAIN ingresos del pronostico (getShiftForecast)',
  `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
   WITH active AS (
     SELECT id_caja, fecha_apertura FROM cajas WHERE estado = 1 ORDER BY fecha_apertura DESC LIMIT 1
   ), history AS (
     SELECT id_caja, fecha_apertura, fecha_cierre,
       EXTRACT(EPOCH FROM (fecha_cierre - fecha_apertura)) / 60 AS duration
     FROM cajas WHERE fecha_cierre > fecha_apertura AND estado <> 1
       AND fecha_cierre - fecha_apertura <= INTERVAL '24 hours'
     ORDER BY fecha_cierre DESC LIMIT 14
   ), revenue AS (
     SELECT caja_id, fecha_crea, total - COALESCE(cargo_tarjeta, 0) AS amount
     FROM ventas WHERE estado IN (1, 2)
     UNION ALL
     SELECT caja_id, fecha_crea, total AS amount FROM servicios WHERE estado IN (1, 2)
   )
   SELECT a.id_caja AS caja_id,
     (SELECT COALESCE(SUM(amount), 0) FROM revenue WHERE caja_id = a.id_caja) AS current_revenue,
     (SELECT COALESCE(SUM(amount), 0) FROM revenue WHERE caja_id =
       (SELECT id_caja FROM history ORDER BY fecha_cierre DESC LIMIT 1)) AS previous_revenue
   FROM active a`
);

await bloque(
  cliente,
  'Ventanas semanales que usa la comparativa (ancla en now, como el codigo)',
  `SELECT
    ancla,
    date_trunc('week', CAST(DATE(ancla) AS timestamp))::date::text AS inicio_semana_actual,
    (date_trunc('week', CAST(DATE(ancla) AS timestamp)) + make_interval(days => 7))::date::text AS fin_semana_actual,
    (date_trunc('week', CAST(DATE(ancla) AS timestamp)) - make_interval(days => 7))::date::text AS inicio_semana_previa,
    date_trunc('week', CAST(DATE(ancla) AS timestamp))::date::text AS fin_semana_previa
  FROM (VALUES ('2026-12-14'), ('2026-12-16'), ('2026-12-13')) AS anclas(ancla)`
);

await bloque(
  cliente,
  'Orden real del endpoint semanal (getSalesByWeek, offset 0)',
  `SELECT
    TO_CHAR(days.d, 'YYYY-IW') as semana,
    TO_CHAR(days.d, 'FMDay') as dia_semana,
    MIN(days.d)::date as fecha_inicio,
    (EXTRACT(ISODOW FROM days.d)::integer - 1) as orden
  FROM (
    SELECT (CAST(DATE($1) AS timestamp) - make_interval(days => CAST((t.n + $2 * 7) AS integer))) as d
    FROM (
      SELECT a.N + b.N * 10 + c.N * 100 AS n
      FROM (SELECT 0 AS N UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a
      CROSS JOIN (SELECT 0 AS N UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b
      CROSS JOIN (SELECT 0 AS N UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c
    ) t
    WHERE t.n < 7
  ) days
  GROUP BY TO_CHAR(days.d, 'YYYY-IW'), TO_CHAR(days.d, 'FMDay'), (EXTRACT(ISODOW FROM days.d)::integer - 1)
  ORDER BY semana DESC, orden ASC`,
  ['2026-12-14', 0]
);

await cliente.end();
