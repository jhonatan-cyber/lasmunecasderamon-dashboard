# Linea base de SQL del dashboard — 2026-12-11

Generado por `scripts/diagnostico/dashboard-sql-baseline.mjs` (solo lectura,
contra la base local).

Comando:

    corepack pnpm exec node --import dotenv/config scripts/diagnostico/dashboard-sql-baseline.mjs

Este documento es la referencia contra la que se contrasta el Lote 2 del plan de
seguimiento (`docs/PLAN_SEGUIMIENTO_DASHBOARD_2026-12-11.md`). Las consultas de
las secciones de EXPLAIN son copias de lectura de
`modules/reportes/dashboard/consultas.ts`; si esas consultas cambian, hay que
actualizar el script en el mismo commit.

## Lectura rapida de los hallazgos

- **La base local es minima** (3 ventas, 4 servicios, 1 caja, 10 habitaciones).
  Los tiempos absolutos no son representativos de produccion; lo que se congela
  aqui es la _forma_ del plan de ejecucion (recorrido secuencial, ordenacion,
  ausencia de filtro de fecha), que si escala con el volumen.
- **No hay ningun indice sobre `habitacion_id`** salvo el de la clave foranea de
  `detalle_pedidos`: la condicion de ocupacion hace un recorrido secuencial
  sobre `servicios`, `ventas` y `cuentas` por cada habitacion (hallazgo A3).
- **Actividad reciente, ventas por mes e ingresos del pronostico** se resuelven
  con recorrido secuencial y ordenacion en memoria, sin filtro de fecha
  (hallazgos A2 y M2).
- **La comparativa semanal usa la semana equivocada**: con la fecha de
  referencia (lunes 2026-12-14) el rango calculado de la semana previa es
  2026-11-30 a 2026-12-07 y el correcto es 2026-12-07 a 2026-12-14 (hallazgo
  A4).
- **El endpoint semanal devuelve el dia mas reciente primero**: LUN 2026-12-14
  (semana 51) y despues MAR a DOM de la semana 50 (hallazgo M4).

---

# Linea base SQL del dashboard

- Base: lasmunecasderamon en 127.0.0.1:5432
- Generado por: scripts/diagnostico/dashboard-sql-baseline.mjs

## Inventario de filas

```json
[
  {
    "ventas": 3,
    "servicios": 4,
    "anticipos": 3,
    "horas_extras": 3,
    "cajas": 1,
    "habitaciones": 10,
    "venta_mas_antigua": "2026-10-20T04:00:00.000Z",
    "venta_mas_reciente": "2026-10-23T04:00:00.000Z"
  }
]
```

## Indices sobre habitacion_id

```json
[
  {
    "tablename": "detalle_pedidos",
    "indexname": "fk_detalle_pedidos_habitacion_id",
    "indexdef": "CREATE INDEX fk_detalle_pedidos_habitacion_id ON public.detalle_pedidos USING btree (habitacion_id)"
  }
]
```

## EXPLAIN actividad reciente (getRecentActivity)

```json
[
  {
    "QUERY PLAN": "Limit (actual time=0.197..0.200 rows=8.00 loops=1)"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=7"
  },
  {
    "QUERY PLAN": "  ->  Sort (actual time=0.192..0.194 rows=8.00 loops=1)"
  },
  {
    "QUERY PLAN": "        Sort Key: ventas.fecha_crea DESC"
  },
  {
    "QUERY PLAN": "        Sort Method: quicksort  Memory: 27kB"
  },
  {
    "QUERY PLAN": "        Buffers: shared hit=7"
  },
  {
    "QUERY PLAN": "        ->  Append (actual time=0.043..0.116 rows=13.00 loops=1)"
  },
  {
    "QUERY PLAN": "              Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on ventas (actual time=0.041..0.043 rows=3.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on servicios (actual time=0.022..0.025 rows=4.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on anticipos (actual time=0.021..0.023 rows=3.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on horas_extras (actual time=0.019..0.020 rows=3.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "Planning:"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=32"
  },
  {
    "QUERY PLAN": "Planning Time: 1.033 ms"
  },
  {
    "QUERY PLAN": "Execution Time: 0.316 ms"
  }
]
```

## EXPLAIN ventas por mes (getSalesByMonth)

```json
[
  {
    "QUERY PLAN": "Limit (actual time=3.699..3.703 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "  ->  GroupAggregate (actual time=3.696..3.698 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "        Group Key: (to_char(fecha_crea, 'YYYY-MM'::text))"
  },
  {
    "QUERY PLAN": "        Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "        ->  Sort (actual time=2.067..2.072 rows=2.00 loops=1)"
  },
  {
    "QUERY PLAN": "              Sort Key: (to_char(fecha_crea, 'YYYY-MM'::text)) DESC"
  },
  {
    "QUERY PLAN": "              Sort Method: quicksort  Memory: 25kB"
  },
  {
    "QUERY PLAN": "              Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on ventas (actual time=1.969..1.994 rows=2.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Filter: (estado = ANY ('{1,2}'::integer[]))"
  },
  {
    "QUERY PLAN": "                    Rows Removed by Filter: 1"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "Planning:"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=36"
  },
  {
    "QUERY PLAN": "Planning Time: 1.585 ms"
  },
  {
    "QUERY PLAN": "Execution Time: 3.798 ms"
  }
]
```

## EXPLAIN ingresos del pronostico (getShiftForecast)

```json
[
  {
    "QUERY PLAN": "Subquery Scan on a (actual time=11.806..11.812 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "  CTE revenue"
  },
  {
    "QUERY PLAN": "    ->  Append (actual time=0.166..0.204 rows=6.00 loops=1)"
  },
  {
    "QUERY PLAN": "          Buffers: shared hit=2"
  },
  {
    "QUERY PLAN": "          ->  Seq Scan on ventas (actual time=0.163..0.165 rows=2.00 loops=1)"
  },
  {
    "QUERY PLAN": "                Filter: (estado = ANY ('{1,2}'::integer[]))"
  },
  {
    "QUERY PLAN": "                Rows Removed by Filter: 1"
  },
  {
    "QUERY PLAN": "                Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "          ->  Seq Scan on servicios (actual time=0.032..0.034 rows=4.00 loops=1)"
  },
  {
    "QUERY PLAN": "                Filter: (estado = ANY ('{1,2}'::integer[]))"
  },
  {
    "QUERY PLAN": "                Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "  InitPlan 4"
  },
  {
    "QUERY PLAN": "    ->  Aggregate (actual time=0.053..0.055 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "          Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "          InitPlan 3"
  },
  {
    "QUERY PLAN": "            ->  Limit (actual time=0.047..0.047 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                  Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                  ->  Subquery Scan on history (actual time=0.044..0.045 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                        Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                        ->  Limit (actual time=0.043..0.044 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                              Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                              ->  Sort (actual time=0.042..0.043 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                                    Sort Key: cajas_1.fecha_cierre DESC"
  },
  {
    "QUERY PLAN": "                                    Sort Method: quicksort  Memory: 25kB"
  },
  {
    "QUERY PLAN": "                                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                                    ->  Seq Scan on cajas cajas_1 (actual time=0.021..0.021 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                                          Filter: ((fecha_cierre > fecha_apertura) AND (estado <> 1) AND ((fecha_cierre - fecha_apertura) <= '24:00:00'::interval))"
  },
  {
    "QUERY PLAN": "                                          Rows Removed by Filter: 1"
  },
  {
    "QUERY PLAN": "                                          Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "          ->  CTE Scan on revenue revenue_1 (actual time=0.050..0.051 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                Filter: ((caja_id)::text = ((InitPlan 3).col1)::text)"
  },
  {
    "QUERY PLAN": "                Rows Removed by Filter: 6"
  },
  {
    "QUERY PLAN": "                Storage: Memory  Maximum Storage: 17kB"
  },
  {
    "QUERY PLAN": "                Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "  ->  Limit (actual time=6.240..6.242 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "        Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "        ->  Sort (actual time=6.238..6.239 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "              Sort Key: cajas.fecha_apertura DESC"
  },
  {
    "QUERY PLAN": "              Sort Method: quicksort  Memory: 25kB"
  },
  {
    "QUERY PLAN": "              Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on cajas (actual time=6.210..6.213 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Filter: (estado = 1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "  SubPlan 2"
  },
  {
    "QUERY PLAN": "    ->  Aggregate (actual time=0.233..0.234 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "          Buffers: shared hit=2"
  },
  {
    "QUERY PLAN": "          ->  CTE Scan on revenue (actual time=0.182..0.220 rows=3.00 loops=1)"
  },
  {
    "QUERY PLAN": "                Filter: ((caja_id)::text = (a.id_caja)::text)"
  },
  {
    "QUERY PLAN": "                Rows Removed by Filter: 3"
  },
  {
    "QUERY PLAN": "                Storage: Memory  Maximum Storage: 17kB"
  },
  {
    "QUERY PLAN": "                Buffers: shared hit=2"
  },
  {
    "QUERY PLAN": "Planning:"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=13"
  },
  {
    "QUERY PLAN": "Planning Time: 1.714 ms"
  },
  {
    "QUERY PLAN": "Execution Time: 11.980 ms"
  }
]
```

## Rango de la semana previa (referencia fija: now = 2026-12-14, lunes)

```json
[
  {
    "inicio_calculado": "2026-11-30T04:00:00.000Z",
    "fin_calculado": "2026-12-07T04:00:00.000Z",
    "inicio_correcto": "2026-12-07T04:00:00.000Z",
    "fin_correcto": "2026-12-14T04:00:00.000Z"
  }
]
```

## Orden real del endpoint semanal (getSalesByWeek, offset 0)

```json
[
  {
    "semana": "2026-51",
    "dia_semana": "Monday",
    "fecha_inicio": "2026-12-14T04:00:00.000Z",
    "orden": 0
  },
  {
    "semana": "2026-50",
    "dia_semana": "Tuesday",
    "fecha_inicio": "2026-12-08T04:00:00.000Z",
    "orden": 1
  },
  {
    "semana": "2026-50",
    "dia_semana": "Wednesday",
    "fecha_inicio": "2026-12-09T04:00:00.000Z",
    "orden": 2
  },
  {
    "semana": "2026-50",
    "dia_semana": "Thursday",
    "fecha_inicio": "2026-12-10T04:00:00.000Z",
    "orden": 3
  },
  {
    "semana": "2026-50",
    "dia_semana": "Friday",
    "fecha_inicio": "2026-12-11T04:00:00.000Z",
    "orden": 4
  },
  {
    "semana": "2026-50",
    "dia_semana": "Saturday",
    "fecha_inicio": "2026-12-12T04:00:00.000Z",
    "orden": 5
  },
  {
    "semana": "2026-50",
    "dia_semana": "Sunday",
    "fecha_inicio": "2026-12-13T04:00:00.000Z",
    "orden": 6
  }
]
```

---

## Como usar esta linea base

1. Al cerrar el Lote 2 se vuelve a ejecutar el script y se compara la salida con
   la de este documento.
2. Cada diferencia relevante se anota en la bitacora del plan
   (`docs/PLAN_SEGUIMIENTO_DASHBOARD_2026-12-11.md`, seccion 10).
3. Si una consulta del panel cambia su forma (por ejemplo, la CTE de ingresos o
   la comparativa), el script se actualiza en el mismo commit para que la
   comparación siga siendo valida.
