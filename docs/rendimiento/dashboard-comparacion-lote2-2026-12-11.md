# Comparacion de las consultas del dashboard: antes y despues del Lote 2

- Generado por: `scripts/diagnostico/dashboard-comparacion-lote2.mjs`
- Base: lasmunecasderamon en 127.0.0.1:5432
- Los datos sinteticos se siembran dentro de una transaccion que se revierte: la base local queda intacta.
- Historico simulado: 60000 ventas y 15000 servicios repartidos en 1200 cajas a lo largo de 730 dias.
- Cada medicion es la mediana de 7 ejecuciones, con warm-up previo.
- Filas durante la medicion: 60003 ventas, 15004 servicios y 1201 cajas.

## Comparativa (hoy contra ayer, semana actual contra previa)

Resultado identico: **si**

```json
[
  {
    "sales_today": "2148532",
    "sales_yesterday": "2079070",
    "services_today": "285021",
    "services_yesterday": "181995",
    "sales_count_week": "431",
    "sales_count_previous_week": "581",
    "sales_total_week": "10811850",
    "sales_total_previous_week": "14373003",
    "sales_same_time_today": "459996",
    "sales_same_time_yesterday": "0"
  }
]
```

| Version | Mediana (ms) | Min (ms) | Max (ms) |
| --- | ---: | ---: | ---: |
| Antes (diez sub-consultas) | 5.2 | 4.5 | 8.1 |
| Despues (dos agregados condicionales) | 4.9 | 4.2 | 5.7 |

Antes/despues: **1.05x** mas lento antes.

Plan de ejecucion despues:

```
Nested Loop (actual rows=1.00 loops=1)
  Buffers: shared hit=104
  CTE rangos
    ->  Result (actual rows=1.00 loops=1)
  ->  Aggregate (actual rows=1.00 loops=1)
        Buffers: shared hit=82
        ->  Nested Loop (actual rows=1012.00 loops=1)
              Buffers: shared hit=82
              ->  CTE Scan on rangos r (actual rows=1.00 loops=1)
                    Storage: Memory  Maximum Storage: 17kB
              ->  Bitmap Heap Scan on ventas v (actual rows=1012.00 loops=1)
                    Recheck Cond: ((estado = ANY ('{1,2}'::integer[])) AND (fecha_crea >= r.inicio_semana_previa) AND (fecha_crea < r.fin_semana))
                    Heap Blocks: exact=71
                    Buffers: shared hit=82
                    ->  Bitmap Index Scan on idx_ventas_estado_fecha (actual rows=1012.00 loops=1)
                          Index Cond: ((estado = ANY ('{1,2}'::integer[])) AND (fecha_crea >= r.inicio_semana_previa) AND (fecha_crea < r.fin_semana))
                          Index Searches: 2
                          Buffers: shared hit=11
  ->  Aggregate (actual rows=1.00 loops=1)
        Buffers: shared hit=22
        ->  Nested Loop (actual rows=20.00 loops=1)
              Buffers: shared hit=22
              ->  CTE Scan on rangos r_1 (actual rows=1.00 loops=1)
                    Storage: Memory  Maximum Storage: 17kB
              ->  Index Scan using idx_servicios_estado_fecha on servicios s (actual rows=20.00 loops=1)
                    Index Cond: ((estado = 1) AND (fecha_crea >= r_1.dia_ayer) AND (fecha_crea < (r_1.hoy + '1 day'::interval)))
                    Index Searches: 1
                    Buffers: shared hit=22
Planning:
  Buffers: shared hit=2
Planning Time: 1.179 ms
Execution Time: 2.842 ms
```

## Ventas por mes (getSalesByMonth)

Resultado identico: **si**

```json
[
  {
    "mes": "2026-12",
    "cantidad_ventas": "930",
    "total_ventas": "23194442"
  },
  {
    "mes": "2026-11",
    "cantidad_ventas": "2495",
    "total_ventas": "62596457"
  },
  {
    "mes": "2026-10",
    "cantidad_ventas": "2560",
    "total_ventas": "63680464"
  },
  {
    "mes": "2026-09",
    "cantidad_ventas": "2555",
    "total_ventas": "64019019"
  },
  {
    "mes": "2026-08",
    "cantidad_ventas": "2561",
    "total_ventas": "64437565"
  },
  {
    "mes": "2026-07",
    "cantidad_ventas": "2556",
    "total_ventas": "63695974"
  },
  {
    "mes": "2026-06",
    "cantidad_ventas": "2511",
    "total_ventas": "62476609"
  },
  {
    "mes": "2026-05",
    "cantidad_ventas": "2575",
    "total_ventas": "64385896"
  },
  {
    "mes": "2026-04",
    "cantidad_ventas": "2514",
    "total_ventas": "62240419"
  },
  {
    "mes": "2026-03",
    "cantidad_ventas": "2551",
    "total_ventas": "64975435"
  },
  {
    "mes": "2026-02",
    "cantidad_ventas": "2334",
    "total_ventas": "57476835"
  },
  {
    "mes": "2026-01",
    "cantidad_ventas": "2546",
    "total_ventas": "64347767"
  }
]
```

| Version | Mediana (ms) | Min (ms) | Max (ms) |
| --- | ---: | ---: | ---: |
| Antes (historico completo + OFFSET) | 63.4 | 55.3 | 71.3 |
| Despues (ventana acotada por fecha) | 46.7 | 42.9 | 52.0 |

Antes/despues: **1.36x** mas lento antes.

Plan de ejecucion despues:

```
Limit (actual rows=12.00 loops=1)
  Buffers: shared hit=1273
  ->  Sort (actual rows=12.00 loops=1)
        Sort Key: (to_char(v.fecha_crea, 'YYYY-MM'::text)) DESC
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=1273
        ->  HashAggregate (actual rows=12.00 loops=1)
              Group Key: to_char(v.fecha_crea, 'YYYY-MM'::text)
              Batches: 1  Memory Usage: 97kB
              Buffers: shared hit=1273
              ->  Seq Scan on ventas v (actual rows=28688.00 loops=1)
                    Filter: ((estado = ANY ('{1,2}'::integer[])) AND (fecha_crea >= '2026-01-01 00:00:00'::timestamp without time zone) AND (fecha_crea < '2027-01-01 00:00:00'::timestamp without time zone))
                    Rows Removed by Filter: 31315
                    Buffers: shared hit=1273
Planning:
  Buffers: shared hit=2
Planning Time: 0.325 ms
Execution Time: 50.477 ms
```

## Ventas por semana (getSalesByWeek)

Resultado identico: **si**

```json
[
  {
    "semana": "2026-49",
    "dia_semana": "Saturday",
    "fecha_inicio": "2026-12-05T04:00:00.000Z",
    "orden": 5,
    "total": "2068119",
    "cantidad": "82"
  },
  {
    "semana": "2026-49",
    "dia_semana": "Sunday",
    "fecha_inicio": "2026-12-06T04:00:00.000Z",
    "orden": 6,
    "total": "2051967",
    "cantidad": "85"
  },
  {
    "semana": "2026-50",
    "dia_semana": "Monday",
    "fecha_inicio": "2026-12-07T04:00:00.000Z",
    "orden": 0,
    "total": "2282221",
    "cantidad": "85"
  },
  {
    "semana": "2026-50",
    "dia_semana": "Tuesday",
    "fecha_inicio": "2026-12-08T04:00:00.000Z",
    "orden": 1,
    "total": "2278783",
    "cantidad": "87"
  },
  {
    "semana": "2026-50",
    "dia_semana": "Wednesday",
    "fecha_inicio": "2026-12-09T04:00:00.000Z",
    "orden": 2,
    "total": "2044744",
    "cantidad": "85"
  },
  {
    "semana": "2026-50",
    "dia_semana": "Thursday",
    "fecha_inicio": "2026-12-10T04:00:00.000Z",
    "orden": 3,
    "total": "2090070",
    "cantidad": "87"
  },
  {
    "semana": "2026-50",
    "dia_semana": "Friday",
    "fecha_inicio": "2026-12-11T04:00:00.000Z",
    "orden": 4,
    "total": "2159532",
    "cantidad": "87"
  }
]
```

| Version | Mediana (ms) | Min (ms) | Max (ms) |
| --- | ---: | ---: | ---: |
| Antes (DATE(fecha_crea) = dia) | 51.4 | 47.8 | 53.7 |
| Despues (LATERAL con rango por fecha) | 2.4 | 2.2 | 2.7 |

Antes/despues: **21.12x** mas lento antes.

Plan de ejecucion despues:

```
Sort (actual rows=7.00 loops=1)
  Sort Key: (((date('2026-12-11 15:23:43-03'::timestamp with time zone))::timestamp without time zone - make_interval(0, 0, 0, (t.n + 0), 0, 0, '0'::double precision)))
  Sort Method: quicksort  Memory: 25kB
  Buffers: shared hit=641
  ->  Nested Loop Left Join (actual rows=7.00 loops=1)
        Buffers: shared hit=641
        ->  Function Scan on generate_series t (actual rows=7.00 loops=1)
        ->  Aggregate (actual rows=1.00 loops=7)
              Buffers: shared hit=641
              ->  Index Scan using idx_ventas_estado_fecha on ventas v (actual rows=85.43 loops=7)
                    Index Cond: ((estado = ANY ('{1,2}'::integer[])) AND (fecha_crea >= ((date('2026-12-11 15:23:43-03'::timestamp with time zone))::timestamp without time zone - make_interval(0, 0, 0, (t.n + 0), 0, 0, '0'::double precision))) AND (fecha_crea < (((date('2026-12-11 15:23:43-03'::timestamp with time zone))::timestamp without time zone - make_interval(0, 0, 0, (t.n + 0), 0, 0, '0'::double precision)) + '1 day'::interval)))
                    Index Searches: 14
                    Buffers: shared hit=641
Planning:
  Buffers: shared hit=2
Planning Time: 0.358 ms
Execution Time: 0.483 ms
```

## Pronostico del turno (getShiftForecast)

Resultado identico: **si**

```json
[
  {
    "caja_id": "perf-caja-01200",
    "elapsed_minutes": "180.0911358000000000",
    "expected_minutes": "480.0000000000000000",
    "history_count": "14",
    "current_revenue": "1388205",
    "previous_revenue": "1244626"
  }
]
```

| Version | Mediana (ms) | Min (ms) | Max (ms) |
| --- | ---: | ---: | ---: |
| Antes (CTE revenue sin acotar) | 67.5 | 58.2 | 77.5 |
| Despues (CTE revenue acotada a las cajas) | 6.0 | 5.6 | 7.6 |

Antes/despues: **11.32x** mas lento antes.

Plan de ejecucion despues:

```
CTE Scan on active a (actual rows=1.00 loops=1)
  Storage: Memory  Maximum Storage: 17kB
  Buffers: shared hit=885
  CTE active
    ->  Limit (actual rows=1.00 loops=1)
          Buffers: shared hit=3
          ->  Sort (actual rows=1.00 loops=1)
                Sort Key: cajas.fecha_apertura DESC
                Sort Method: quicksort  Memory: 25kB
                Buffers: shared hit=3
                ->  Index Scan using idx_cajas_estado on cajas (actual rows=2.00 loops=1)
                      Index Cond: (estado = 1)
                      Index Searches: 1
                      Buffers: shared hit=3
  CTE history
    ->  Limit (actual rows=14.00 loops=1)
          Buffers: shared hit=21
          ->  Sort (actual rows=14.00 loops=1)
                Sort Key: cajas_1.fecha_cierre DESC
                Sort Method: top-N heapsort  Memory: 27kB
                Buffers: shared hit=21
                ->  Seq Scan on cajas cajas_1 (actual rows=1199.00 loops=1)
                      Filter: ((fecha_cierre > fecha_apertura) AND (estado <> 1) AND ((fecha_cierre - fecha_apertura) <= '24:00:00'::interval))
                      Rows Removed by Filter: 2
                      Buffers: shared hit=21
  CTE revenue
    ->  GroupAggregate (actual rows=15.00 loops=1)
          Group Key: ventas.caja_id
          Buffers: shared hit=861
          ->  Sort (actual rows=784.00 loops=1)
                Sort Key: ventas.caja_id
                Sort Method: quicksort  Memory: 55kB
                Buffers: shared hit=861
                ->  Append (actual rows=784.00 loops=1)
                      Buffers: shared hit=861
                      ->  Nested Loop (actual rows=640.00 loops=1)
                            Buffers: shared hit=687
                            ->  HashAggregate (actual rows=15.00 loops=1)
                                  Group Key: active.id_caja
                                  Batches: 1  Memory Usage: 32kB
                                  ->  Append (actual rows=15.00 loops=1)
                                        ->  CTE Scan on active (actual rows=1.00 loops=1)
                                              Storage: Memory  Maximum Storage: 17kB
                                        ->  CTE Scan on history (actual rows=14.00 loops=1)
                                              Storage: Memory  Maximum Storage: 17kB
                            ->  Index Scan using idx_ventas_caja_estado_fecha on ventas (actual rows=42.67 loops=15)
                                  Index Cond: (((caja_id)::text = (active.id_caja)::text) AND (estado = ANY ('{1,2}'::integer[])))
                                  Index Searches: 15
                                  Buffers: shared hit=687
                      ->  Nested Loop (actual rows=144.00 loops=1)
                            Buffers: shared hit=174
                            ->  HashAggregate (actual rows=15.00 loops=1)
                                  Group Key: active_1.id_caja
                                  Batches: 1  Memory Usage: 32kB
                                  ->  Append (actual rows=15.00 loops=1)
                                        ->  CTE Scan on active active_1 (actual rows=1.00 loops=1)
                                              Storage: Memory  Maximum Storage: 17kB
                                        ->  CTE Scan on history history_1 (actual rows=14.00 loops=1)
                                              Storage: Memory  Maximum Storage: 17kB
                            ->  Index Scan using idx_servicios_caja_estado_fecha on servicios (actual rows=9.60 loops=15)
                                  Index Cond: (((caja_id)::text = (active_1.id_caja)::text) AND (estado = ANY ('{1,2}'::integer[])))
                                  Index Searches: 15
                                  Buffers: shared hit=174
  InitPlan 4
    ->  Aggregate (actual rows=1.00 loops=1)
          Buffers: shared hit=21
          ->  CTE Scan on history history_2 (actual rows=14.00 loops=1)
                Storage: Memory  Maximum Storage: 17kB
                Buffers: shared hit=21
  InitPlan 5
    ->  Aggregate (actual rows=1.00 loops=1)
          ->  CTE Scan on history history_3 (actual rows=14.00 loops=1)
                Storage: Memory  Maximum Storage: 17kB
  InitPlan 8
    ->  Aggregate (actual rows=1.00 loops=1)
          InitPlan 7
            ->  Limit (actual rows=1.00 loops=1)
                  ->  CTE Scan on history history_4 (actual rows=1.00 loops=1)
                        Storage: Memory  Maximum Storage: 17kB
          ->  CTE Scan on revenue revenue_1 (actual rows=1.00 loops=1)
                Filter: ((caja_id)::text = ((InitPlan 7).col1)::text)
                Rows Removed by Filter: 14
                Storage: Memory  Maximum Storage: 17kB
  SubPlan 6
    ->  Aggregate (actual rows=1.00 loops=1)
          Buffers: shared hit=861
          ->  CTE Scan on revenue (actual rows=1.00 loops=1)
                Filter: ((caja_id)::text = (a.id_caja)::text)
                Rows Removed by Filter: 14
                Storage: Memory  Maximum Storage: 17kB
                Buffers: shared hit=861
Planning:
  Buffers: shared hit=2
Planning Time: 0.555 ms
Execution Time: 4.404 ms
```
