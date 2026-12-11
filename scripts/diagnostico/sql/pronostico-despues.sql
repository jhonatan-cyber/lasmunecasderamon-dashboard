WITH active AS (
  SELECT id_caja, fecha_apertura FROM cajas WHERE estado = 1
  ORDER BY fecha_apertura DESC LIMIT 1
), history AS (
  SELECT id_caja, fecha_apertura, fecha_cierre,
    EXTRACT(EPOCH FROM (fecha_cierre - fecha_apertura)) / 60 AS duration
  FROM cajas WHERE fecha_cierre > fecha_apertura AND estado <> 1
    AND fecha_cierre - fecha_apertura <= INTERVAL '24 hours'
  ORDER BY fecha_cierre DESC LIMIT 14
), revenue AS (
  SELECT caja_id, SUM(amount) AS amount
  FROM (
    SELECT caja_id, total - COALESCE(cargo_tarjeta, 0) AS amount
    FROM ventas
    WHERE estado IN (1, 2)
      AND caja_id IN (SELECT id_caja FROM active UNION SELECT id_caja FROM history)
    UNION ALL
    SELECT caja_id, total AS amount
    FROM servicios
    WHERE estado IN (1, 2)
      AND caja_id IN (SELECT id_caja FROM active UNION SELECT id_caja FROM history)
  ) ingresos
  GROUP BY caja_id
)
SELECT a.id_caja AS caja_id,
  EXTRACT(EPOCH FROM (CAST($1 AS timestamp) - a.fecha_apertura)) / 60 AS elapsed_minutes,
  (SELECT AVG(duration) FROM history) AS expected_minutes,
  (SELECT COUNT(*) FROM history) AS history_count,
  COALESCE((SELECT SUM(amount) FROM revenue WHERE caja_id = a.id_caja), 0) AS current_revenue,
  COALESCE((SELECT SUM(amount) FROM revenue WHERE caja_id =
    (SELECT id_caja FROM history ORDER BY fecha_cierre DESC LIMIT 1)), 0) AS previous_revenue
FROM active a
