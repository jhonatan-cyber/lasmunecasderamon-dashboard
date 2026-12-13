import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import db from '@/lib/database/db';
import { StatsRepository } from '@/modules/reportes/dashboard/repositorio';
import { SQL_ASISTENCIAS_RESUMEN } from '@/modules/reportes/dashboard/consultas';
import { DashboardCompositeSchema } from '@/lib/business/schemas/dashboard';

afterAll(async () => {
  await db.pool.end();
  globalThis.__lasMunecasPgPool = undefined;
});

const fuente = (relativa: string) => readFileSync(join(process.cwd(), relativa), 'utf8');

/** El SQL del modulo usa marcadores `?`; el cliente de postgres usa `$n`. */
const aMarcadoresPostgres = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

describe('contrato del dashboard', () => {
  it('el composite real cumple DashboardCompositeSchema', async () => {
    const data = await StatsRepository.getDashboardComposite();

    // El panel recibe JSON, no el objeto de Node: se replica el viaje por la red
    // antes de validar (así también se cubren las claves que JSON omite).
    const wire = JSON.parse(JSON.stringify(data));

    // `parse` lanza con la ruta exacta del campo que dejó de coincidir con el SQL.
    DashboardCompositeSchema.parse(wire);

    // Guardia: el contrato no es un no-op. Si el SQL renombra un alias, falla.
    const sinAlias = { ...wire, cajaStats: { ...wire.cajaStats } };
    delete sinAlias.cajaStats.total_ventas;
    expect(DashboardCompositeSchema.safeParse(sinAlias).success).toBe(false);
  });
});

describe('contrato del dashboard: forma de las consultas', () => {
  it('las consultas del panel declaran las columnas que el codigo lee', () => {
    for (const ruta of [
      'modules/reportes/dashboard/consultas.ts',
      'modules/operacion/habitaciones/repositorio.ts',
      'modules/operacion/solicitudes/repositorio.ts'
    ]) {
      const codigo = fuente(ruta);
      expect(codigo, ruta).not.toMatch(/SELECT\s+(?:\w+\.)?\*/i);
    }
  });

  it('el conteo de semanas se resuelve con un rango de fechas, no con texto', () => {
    const codigo = fuente('modules/reportes/dashboard/consultas.ts');

    expect(codigo).not.toContain("TO_CHAR(fecha, 'IYYY-IW')");
    expect(SQL_ASISTENCIAS_RESUMEN).toContain('a.fecha >= s.inicio');
  });

  it('el conteo por rango de fechas cuenta las mismas semanas que la cuenta ISO', async () => {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');

      // Se usa un usuario real: las asistencias tienen clave foranea y la
      // transaccion se revierte al terminar.
      const usuarios = await client.query<{ id_usuario: string }>(
        'SELECT id_usuario FROM usuarios LIMIT 1'
      );
      const usuarioId = usuarios.rows[0].id_usuario;

      // Tres marcas: dos semanas con dia laboral y un lunes (que el filtro excluye).
      for (const fecha of ['2026-12-07', '2026-12-09', '2026-12-16']) {
        await client.query(
          'INSERT INTO asistencias (id_asistencia, usuario_id, fecha, hora, estado) VALUES ($1, $2, $3, $4, 1)',
          [crypto.randomUUID(), usuarioId, fecha, '12:00:00']
        );
      }

      const porRango = await client.query<{ total: number; weeks: number }>(
        aMarcadoresPostgres(SQL_ASISTENCIAS_RESUMEN),
        [usuarioId, usuarioId, usuarioId]
      );
      const porIso = await client.query<{ total: number; weeks: number }>(
        `SELECT COUNT(*) AS total,
           COUNT(DISTINCT TO_CHAR(fecha, 'IYYY-IW'))
             FILTER (WHERE (EXTRACT(DOW FROM fecha)::integer + 1) IN (3,4,5,6,7,1)) AS weeks
         FROM asistencias
         WHERE usuario_id = $1 AND estado = 1 AND fecha_pago IS NULL`,
        [usuarioId]
      );

      expect(porRango.rows[0].total).toBe(3);
      expect(porRango.rows[0].weeks).toBe(2);
      expect(porRango.rows[0]).toEqual(porIso.rows[0]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
