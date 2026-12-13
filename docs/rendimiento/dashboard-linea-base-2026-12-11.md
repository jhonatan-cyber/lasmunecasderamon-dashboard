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
- **Las ventanas de la comparativa semanal son correctas**: con el ancla en
  `now`, la semana previa es la que termina el mismo dia en que arranca la
  actual, para cualquier dia de la semana. El hallazgo A4 de la auditoria era un
  falso positivo y quedo retirado; el comportamiento queda fijado con pruebas.
- **El endpoint semanal ya devuelve los dias en orden cronologico** (T4 lo
  corrigio): la version anterior ordenaba por la semana ISO descendente y ponia
  el dia mas reciente primero, partiendo la ventana en dos semanas al cruzar el
  cambio de semana.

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
    "QUERY PLAN": "Limit (actual time=0.179..0.181 rows=8.00 loops=1)"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=7"
  },
  {
    "QUERY PLAN": "  ->  Sort (actual time=0.175..0.176 rows=8.00 loops=1)"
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
    "QUERY PLAN": "        ->  Append (actual time=0.046..0.097 rows=13.00 loops=1)"
  },
  {
    "QUERY PLAN": "              Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on ventas (actual time=0.044..0.046 rows=3.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on servicios (actual time=0.017..0.018 rows=4.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on anticipos (actual time=0.015..0.016 rows=3.00 loops=1)"
  },
  {
    "QUERY PLAN": "                    Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "              ->  Seq Scan on horas_extras (actual time=0.013..0.013 rows=3.00 loops=1)"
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
    "QUERY PLAN": "Planning Time: 1.016 ms"
  },
  {
    "QUERY PLAN": "Execution Time: 0.262 ms"
  }
]
```

## EXPLAIN ventas por mes (getSalesByMonth)

```json
[
  {
    "QUERY PLAN": "Limit (actual time=0.956..0.958 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "  ->  GroupAggregate (actual time=0.953..0.954 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "        Group Key: (to_char(fecha_crea, 'YYYY-MM'::text))"
  },
  {
    "QUERY PLAN": "        Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "        ->  Sort (actual time=0.630..0.633 rows=2.00 loops=1)"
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
    "QUERY PLAN": "              ->  Seq Scan on ventas (actual time=0.570..0.583 rows=2.00 loops=1)"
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
    "QUERY PLAN": "Planning Time: 0.723 ms"
  },
  {
    "QUERY PLAN": "Execution Time: 1.044 ms"
  }
]
```

## EXPLAIN ingresos del pronostico (getShiftForecast)

```json
[
  {
    "QUERY PLAN": "Subquery Scan on a (actual time=0.835..0.839 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "  Buffers: shared hit=4"
  },
  {
    "QUERY PLAN": "  CTE revenue"
  },
  {
    "QUERY PLAN": "    ->  Append (actual time=0.068..0.095 rows=6.00 loops=1)"
  },
  {
    "QUERY PLAN": "          Buffers: shared hit=2"
  },
  {
    "QUERY PLAN": "          ->  Seq Scan on ventas (actual time=0.066..0.068 rows=2.00 loops=1)"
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
    "QUERY PLAN": "          ->  Seq Scan on servicios (actual time=0.022..0.024 rows=4.00 loops=1)"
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
    "QUERY PLAN": "    ->  Aggregate (actual time=0.050..0.051 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "          Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "          InitPlan 3"
  },
  {
    "QUERY PLAN": "            ->  Limit (actual time=0.044..0.044 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                  Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                  ->  Subquery Scan on history (actual time=0.042..0.042 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                        Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                        ->  Limit (actual time=0.041..0.041 rows=0.00 loops=1)"
  },
  {
    "QUERY PLAN": "                              Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "                              ->  Sort (actual time=0.040..0.041 rows=0.00 loops=1)"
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
    "QUERY PLAN": "                                    ->  Seq Scan on cajas cajas_1 (actual time=0.016..0.017 rows=0.00 loops=1)"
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
    "QUERY PLAN": "          ->  CTE Scan on revenue revenue_1 (actual time=0.048..0.048 rows=0.00 loops=1)"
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
    "QUERY PLAN": "  ->  Limit (actual time=0.040..0.041 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "        Buffers: shared hit=1"
  },
  {
    "QUERY PLAN": "        ->  Sort (actual time=0.039..0.040 rows=1.00 loops=1)"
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
    "QUERY PLAN": "              ->  Seq Scan on cajas (actual time=0.027..0.028 rows=1.00 loops=1)"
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
    "QUERY PLAN": "    ->  Aggregate (actual time=0.115..0.116 rows=1.00 loops=1)"
  },
  {
    "QUERY PLAN": "          Buffers: shared hit=2"
  },
  {
    "QUERY PLAN": "          ->  CTE Scan on revenue (actual time=0.078..0.106 rows=3.00 loops=1)"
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
    "QUERY PLAN": "Planning Time: 1.149 ms"
  },
  {
    "QUERY PLAN": "Execution Time: 0.942 ms"
  }
]
```

## Ventanas semanales que usa la comparativa (ancla en now, como el codigo)

```json
[
  {
    "ancla": "2026-12-14",
    "inicio_semana_actual": "2026-12-14",
    "fin_semana_actual": "2026-12-21",
    "inicio_semana_previa": "2026-12-07",
    "fin_semana_previa": "2026-12-14"
  },
  {
    "ancla": "2026-12-16",
    "inicio_semana_actual": "2026-12-14",
    "fin_semana_actual": "2026-12-21",
    "inicio_semana_previa": "2026-12-07",
    "fin_semana_previa": "2026-12-14"
  },
  {
    "ancla": "2026-12-13",
    "inicio_semana_actual": "2026-12-07",
    "fin_semana_actual": "2026-12-14",
    "inicio_semana_previa": "2026-11-30",
    "fin_semana_previa": "2026-12-07"
  }
]
```

## Orden real del endpoint semanal (getSalesByWeek, offset 0)

```json
[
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
  },
  {
    "semana": "2026-51",
    "dia_semana": "Monday",
    "fecha_inicio": "2026-12-14T04:00:00.000Z",
    "orden": 0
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
   comparacion siga siendo valida.

---

## Cierre del Lote 2

Este documento congela el estado **anterior** al Lote 2. La comparacion de ese
lote se hizo con otro script, que siembra un historico sintetico dentro de una
transaccion revertida y contrasta cada consulta con su version previa:
`scripts/diagnostico/dashboard-comparacion-lote2.mjs`, con el resultado en
`docs/rendimiento/dashboard-comparacion-lote2-2026-12-11.md`.

El script de esta linea base (`scripts/diagnostico/dashboard-sql-baseline.mjs`)
conserva las consultas con las que se genero este documento, de modo que la
referencia siga siendo reproducible.
