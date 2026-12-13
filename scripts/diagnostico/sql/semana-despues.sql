WITH dias AS (
  SELECT (CAST(DATE($1) AS timestamp) - make_interval(days => CAST((t.n + $2 * 7) AS integer))) as d
  FROM generate_series(0, 6) AS t(n)
)
SELECT
  TO_CHAR(dias.d, 'YYYY-IW') as semana,
  TO_CHAR(dias.d, 'FMDay') as dia_semana,
  dias.d as fecha_inicio,
  (EXTRACT(ISODOW FROM dias.d)::integer - 1) as orden,
  COALESCE(agg.total, 0) as total,
  COALESCE(agg.cantidad, 0) as cantidad
FROM dias
LEFT JOIN LATERAL (
  SELECT
    COALESCE(SUM(v.total), 0) as total,
    COUNT(v.id_venta) as cantidad
  FROM ventas v
  WHERE v.estado IN (1, 2)
    AND v.fecha_crea >= dias.d
    AND v.fecha_crea < dias.d + make_interval(days => CAST(1 AS integer))
) agg ON true
ORDER BY fecha_inicio ASC
