WITH parametros AS (
  SELECT CAST($1 AS timestamp) AS ahora, CAST($2 AS integer) AS meses_atras
), ventana AS (
  SELECT
    date_trunc('month', p.ahora) - make_interval(months => p.meses_atras * 12 + 11) AS desde,
    date_trunc('month', p.ahora) - make_interval(months => p.meses_atras * 12) + make_interval(months => 1) AS hasta
  FROM parametros p
)
SELECT
  TO_CHAR(v.fecha_crea, 'YYYY-MM') as mes,
  COUNT(*) as cantidad_ventas,
  SUM(v.total) as total_ventas
FROM ventas v
CROSS JOIN ventana w
WHERE v.estado IN (1, 2)
  AND v.fecha_crea >= w.desde
  AND v.fecha_crea < w.hasta
GROUP BY TO_CHAR(v.fecha_crea, 'YYYY-MM')
ORDER BY mes DESC
LIMIT 12
