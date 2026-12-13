/**
 * Comparacion antes/despues de las consultas del dashboard (Lote 2).
 *
 * Usage: corepack pnpm exec node --import dotenv/config scripts/diagnostico/dashboard-comparacion-lote2.mjs [--out docs/rendimiento/algo.md]
 *
 * Siembra datos sinteticos dentro de una transaccion que se revierte al final
 * (la base local queda intacta) y ejecuta dos veces cada consulta: la version
 * vigente antes del Lote 2 y la actual. Comprueba que los resultados coinciden
 * y mide el tiempo de cada una.
 *
 * El SQL de cada version vive en scripts/diagnostico/sql/*.sql.
 * No imprime credenciales: las lee del entorno.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { conectar, sembrar, negocio } from './perf-dataset.mjs';

const PUERTOS = [process.env.DB_PORT, '5432'].filter(Boolean);
const ARG_OUT = process.argv.indexOf('--out');
const SALIDA = ARG_OUT > -1 ? process.argv[ARG_OUT + 1] : null;

const NUM_VENTAS = Number(process.env.PERF_VENTAS || 60000);
const NUM_SERVICIOS = Number(process.env.PERF_SERVICIOS || 15000);
const REPETICIONES = Number(process.env.PERF_REPETICIONES || 7);

const SQL_DIR = path.join('scripts', 'diagnostico', 'sql');
function leerSql(nombre) {
  return fs.readFileSync(path.join(SQL_DIR, nombre + '.sql'), 'utf8');
}

async function medir(cliente, sql, params) {
  await cliente.query(sql, params);
  const muestras = [];
  for (let i = 0; i < REPETICIONES; i += 1) {
    const t0 = process.hrtime.bigint();
    await cliente.query(sql, params);
    const t1 = process.hrtime.bigint();
    muestras.push(Number(t1 - t0) / 1e6);
  }
  muestras.sort((a, b) => a - b);
  return {
    mediana: muestras[Math.floor(muestras.length / 2)],
    min: muestras[0],
    max: muestras[muestras.length - 1]
  };
}

async function plan(cliente, sql, params) {
  const r = await cliente.query('EXPLAIN (ANALYZE, TIMING OFF, BUFFERS, COSTS OFF) ' + sql, params);
  return r.rows.map(x => x['QUERY PLAN']);
}

function normalizar(obj) {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'number') return obj;
  if (typeof obj === 'string') {
    const n = Number(obj);
    return Number.isFinite(n) ? n : obj;
  }
  if (obj instanceof Date) return obj.toISOString();
  if (Array.isArray(obj)) return obj.map(normalizar);
  const salida = {};
  for (const k of Object.keys(obj).sort()) salida[k] = normalizar(obj[k]);
  return salida;
}

function iguales(a, b) {
  return JSON.stringify(normalizar(a)) === JSON.stringify(normalizar(b));
}

function diferencias(a, b) {
  const na = normalizar(a);
  const nb = normalizar(b);
  const salida = [];
  if (Array.isArray(na) && Array.isArray(nb)) {
    const largo = Math.max(na.length, nb.length);
    for (let i = 0; i < largo; i += 1) {
      if (JSON.stringify(na[i]) !== JSON.stringify(nb[i])) {
        salida.push({ indice: i, antes: na[i] ?? null, despues: nb[i] ?? null });
      }
    }
    return salida;
  }
  if (JSON.stringify(na) !== JSON.stringify(nb)) salida.push({ antes: na, despues: nb });
  return salida;
}

function tabla(nombreAntes, a, nombreDespues, b) {
  const factor = a.mediana > 0 ? a.mediana / b.mediana : 0;
  return [
    '| Version | Mediana (ms) | Min (ms) | Max (ms) |',
    '| --- | ---: | ---: | ---: |',
    '| ' +
      nombreAntes +
      ' | ' +
      a.mediana.toFixed(1) +
      ' | ' +
      a.min.toFixed(1) +
      ' | ' +
      a.max.toFixed(1) +
      ' |',
    '| ' +
      nombreDespues +
      ' | ' +
      b.mediana.toFixed(1) +
      ' | ' +
      b.min.toFixed(1) +
      ' | ' +
      b.max.toFixed(1) +
      ' |',
    '',
    'Antes/despues: **' +
      factor.toFixed(2) +
      'x** ' +
      (factor >= 1 ? 'mas lento' : 'mas rapido') +
      ' antes.'
  ];
}

async function main() {
  const { cliente, puerto } = await conectar();
  const doc = [];
  const push = s => {
    doc.push(s);
  };

  push('# Comparacion de las consultas del dashboard: antes y despues del Lote 2');
  push('');
  push('- Generado por: `scripts/diagnostico/dashboard-comparacion-lote2.mjs`');
  push('- Base: ' + process.env.DB_NAME + ' en 127.0.0.1:' + puerto);
  push(
    '- Los datos sinteticos se siembran dentro de una transaccion que se revierte: la base local queda intacta.'
  );
  push(
    '- Historico simulado: ' +
      NUM_VENTAS +
      ' ventas y ' +
      NUM_SERVICIOS +
      ' servicios repartidos en 1200 cajas a lo largo de 730 dias.'
  );
  push('- Cada medicion es la mediana de ' + REPETICIONES + ' ejecuciones, con warm-up previo.');

  await cliente.query('BEGIN');
  try {
    const conteo = await sembrar(cliente, NUM_VENTAS, NUM_SERVICIOS);
    push(
      '- Filas durante la medicion: ' +
        conteo.ventas +
        ' ventas, ' +
        conteo.servicios +
        ' servicios y ' +
        conteo.cajas +
        ' cajas.'
    );

    const now = negocio(new Date());
    const ayer = negocio(new Date(Date.now() - 24 * 3600 * 1000));

    const casos = [
      {
        titulo: 'Comparativa (hoy contra ayer, semana actual contra previa)',
        antes: 'comparacion-antes',
        despues: 'comparacion-despues',
        paramsAntes: [
          now,
          now,
          ayer,
          ayer,
          now,
          now,
          ayer,
          ayer,
          now,
          now,
          now,
          now,
          now,
          now,
          now,
          now,
          now,
          now,
          now,
          ayer,
          ayer,
          now
        ],
        paramsDespues: [now, ayer],
        etiquetaAntes: 'Antes (diez sub-consultas)',
        etiquetaDespues: 'Despues (dos agregados condicionales)'
      },
      {
        titulo: 'Ventas por mes (getSalesByMonth)',
        antes: 'mes-antes',
        despues: 'mes-despues',
        paramsAntes: [0],
        paramsDespues: [now, 0],
        etiquetaAntes: 'Antes (historico completo + OFFSET)',
        etiquetaDespues: 'Despues (ventana acotada por fecha)'
      },
      {
        titulo: 'Ventas por semana (getSalesByWeek)',
        antes: 'semana-antes',
        despues: 'semana-despues',
        paramsAntes: [now, 0],
        paramsDespues: [now, 0],
        etiquetaAntes: 'Antes (DATE(fecha_crea) = dia)',
        etiquetaDespues: 'Despues (LATERAL con rango por fecha)'
      },
      {
        titulo: 'Pronostico del turno (getShiftForecast)',
        antes: 'pronostico-antes',
        despues: 'pronostico-despues',
        paramsAntes: [now],
        paramsDespues: [now],
        etiquetaAntes: 'Antes (CTE revenue sin acotar)',
        etiquetaDespues: 'Despues (CTE revenue acotada a las cajas)'
      }
    ];

    for (const caso of casos) {
      const sqlAntes = leerSql(caso.antes);
      const sqlDespues = leerSql(caso.despues);
      const filasAntes = (await cliente.query(sqlAntes, caso.paramsAntes)).rows;
      const filasDespues = (await cliente.query(sqlDespues, caso.paramsDespues)).rows;
      const mismo = iguales(filasAntes, filasDespues);

      push('');
      push('## ' + caso.titulo);
      push('');
      push(
        'Resultado identico: **' +
          (mismo ? 'si' : 'NO') +
          '**' +
          (mismo ? '' : ' (revisar diferencias)')
      );
      push('');
      push('```json');
      push(JSON.stringify(filasDespues, null, 2));
      push('```');
      if (!mismo) {
        push('');
        push('Diferencias:');
        push('');
        push('```json');
        push(JSON.stringify(diferencias(filasAntes, filasDespues), null, 2));
        push('```');
      }

      const tA = await medir(cliente, sqlAntes, caso.paramsAntes);
      const tD = await medir(cliente, sqlDespues, caso.paramsDespues);
      push('');
      push(tabla(caso.etiquetaAntes, tA, caso.etiquetaDespues, tD).join('\n'));
      push('');
      push('Plan de ejecucion despues:');
      push('');
      push('```');
      push((await plan(cliente, sqlDespues, caso.paramsDespues)).join('\n'));
      push('```');
    }
  } finally {
    await cliente.query('ROLLBACK');
    await cliente.end();
  }

  const documento = doc.join('\n') + '\n';
  if (SALIDA) {
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, documento, 'utf8');
    console.log('Documento escrito en ' + SALIDA);
  } else {
    console.log(documento);
  }
}

await main();
