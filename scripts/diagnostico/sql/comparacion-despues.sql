WITH parametros AS (
  SELECT CAST($1 AS timestamp) AS ahora, CAST($2 AS timestamp) AS ayer
), rangos AS (
  SELECT
    p.ahora::date AS hoy,
    p.ayer::date AS dia_ayer,
    date_trunc('week', p.ahora::date) AS inicio_semana,
    date_trunc('week', p.ahora::date) - make_interval(days => CAST(7 AS integer)) AS inicio_semana_previa,
    date_trunc('week', p.ahora::date) + make_interval(days => CAST(7 AS integer)) AS fin_semana,
    p.ahora::date + (p.ahora::time - time '00:00') AS corte_hoy,
    p.ayer::date + (p.ahora::time - time '00:00') AS corte_ayer
  FROM parametros p
), agg_ventas AS (
  SELECT
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.hoy AND v.fecha_crea < r.hoy + make_interval(days => CAST(1 AS integer))
    ), 0) AS sales_today,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.dia_ayer AND v.fecha_crea < r.dia_ayer + make_interval(days => CAST(1 AS integer))
    ), 0) AS sales_yesterday,
    COUNT(*) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana AND v.fecha_crea < r.fin_semana
    ) AS sales_count_week,
    COUNT(*) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana_previa AND v.fecha_crea < r.inicio_semana
    ) AS sales_count_previous_week,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana AND v.fecha_crea < r.fin_semana
    ), 0) AS sales_total_week,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana_previa AND v.fecha_crea < r.inicio_semana
    ), 0) AS sales_total_previous_week,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.hoy AND v.fecha_crea <= r.corte_hoy
    ), 0) AS sales_same_time_today,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.dia_ayer AND v.fecha_crea <= r.corte_ayer
    ), 0) AS sales_same_time_yesterday
  FROM ventas v
  CROSS JOIN rangos r
  WHERE v.estado IN (1, 2)
    AND v.fecha_crea >= r.inicio_semana_previa
    AND v.fecha_crea < r.fin_semana
), agg_servicios AS (
  SELECT
    COALESCE(SUM(s.total) FILTER (
      WHERE s.fecha_crea >= r.hoy AND s.fecha_crea < r.hoy + make_interval(days => CAST(1 AS integer))
    ), 0) AS services_today,
    COALESCE(SUM(s.total) FILTER (
      WHERE s.fecha_crea >= r.dia_ayer AND s.fecha_crea < r.dia_ayer + make_interval(days => CAST(1 AS integer))
    ), 0) AS services_yesterday
  FROM servicios s
  CROSS JOIN rangos r
  WHERE s.estado = 1
    AND s.fecha_crea >= r.dia_ayer
    AND s.fecha_crea < r.hoy + make_interval(days => CAST(1 AS integer))
)
SELECT
  v.sales_today,
  v.sales_yesterday,
  sv.services_today,
  sv.services_yesterday,
  v.sales_count_week,
  v.sales_count_previous_week,
  v.sales_total_week,
  v.sales_total_previous_week,
  v.sales_same_time_today,
  v.sales_same_time_yesterday
FROM agg_ventas v
CROSS JOIN agg_servicios sv
