SELECT
  TO_CHAR(fecha_crea, 'YYYY-MM') as mes,
  COUNT(*) as cantidad_ventas,
  SUM(total) as total_ventas
FROM ventas
WHERE estado IN (1, 2)
GROUP BY TO_CHAR(fecha_crea, 'YYYY-MM')
ORDER BY mes DESC
LIMIT 12 OFFSET $1
