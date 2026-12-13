import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { getEmployeeModules, type EmployeeModuleKey } from '@/lib/constants/employee-modules';

const dashboard = process.cwd();
const expo = process.env.EXPO_PARITY_ROOT || path.resolve(dashboard, '../lasmunecasderamon-app');

/**
 * Pestañas de la app que puede ocupar cada módulo personal. El nombre del archivo no
 * es estable entre versiones: el cajero llama "extras" a la de horas extras y el
 * calendario no tiene archivo propio (vive en la pestaña de Inicio). Se listan las
 * candidatas y se toma la primera que exista.
 */
const PESTANAS_POR_MODULO: Record<EmployeeModuleKey, string[]> = {
  asistencias: ['asistencia'],
  anticipos: ['anticipos'],
  propinas: ['propinas'],
  'horas-extras': ['horas-extras', 'extras'],
  comisiones: ['comisiones'],
  servicios: ['servicios'],
  calendar: ['calendar', 'index']
};

/** Pantalla que la app tiene que compartir con el dashboard, por módulo. */
const PANTALLA_POR_MODULO: Partial<Record<EmployeeModuleKey, string>> = {
  propinas: 'PropinasScreen',
  'horas-extras': 'HorasExtrasScreen'
};

const pestanaDe = (role: string, modulo: EmployeeModuleKey): string | null => {
  for (const nombre of PESTANAS_POR_MODULO[modulo]) {
    const ruta = path.join(expo, 'app', '(app)', role, '(tabs)', `${nombre}.tsx`);
    if (fs.existsSync(ruta)) return ruta;
  }
  return null;
};

/** Módulos que la pestaña importa con el alias `@/` de la app. */
const modulosImportados = (pestana: string): string[] => {
  const contenido = fs.readFileSync(pestana, 'utf8');
  return [...contenido.matchAll(/from\s+['"]@\/([^'"]+)['"]/g)].map(m => m[1]);
};

/** Si el módulo que importa la pestaña existe de verdad en la app. */
const existeEnLaApp = (modulo: string): boolean => {
  const base = path.join(expo, modulo);
  return (
    fs.existsSync(`${base}.tsx`) ||
    fs.existsSync(`${base}.ts`) ||
    fs.existsSync(path.join(base, 'index.tsx')) ||
    fs.existsSync(path.join(base, 'index.ts'))
  );
};

it.each(['cajero', 'barman', 'garzon', 'anfitriona'])(
  'mantiene los módulos personales de %s disponibles en ambas plataformas',
  role => {
    const modules = getEmployeeModules(role);
    expect(modules.map(item => item.key)).toEqual(
      role === 'anfitriona'
        ? ['asistencias', 'anticipos', 'comisiones', 'servicios', 'calendar']
        : ['asistencias', 'anticipos', 'propinas', 'horas-extras', 'calendar']
    );
    for (const item of modules) {
      expect(
        fs.existsSync(path.join(dashboard, 'app', item.href.slice(1), 'page.tsx')),
        item.href
      ).toBe(true);

      const pestana = pestanaDe(role, item.key);
      expect(pestana, `${role}/${item.key}`).not.toBeNull();
      if (!pestana) continue;

      // La pestaña tiene que apuntar a una pantalla que exista en la app. Así el
      // contrato se comprueba sin depender de dónde vivan las pantallas (hoy en
      // components/screens, en el refactor en curso en features/<modulo>/screens).
      const importadas = modulosImportados(pestana);
      expect(
        importadas.filter(modulo => existeEnLaApp(modulo)).length,
        `${role}/${item.key}: ${pestana}`
      ).toBeGreaterThan(0);
    }
  }
);

it.each(['cajero', 'barman', 'garzon'])(
  'comparte las pantallas de propinas y horas extras de %s en Expo',
  role => {
    for (const modulo of ['propinas', 'horas-extras'] as const) {
      const pantalla = PANTALLA_POR_MODULO[modulo];
      const pestana = pestanaDe(role, modulo);
      expect(pestana, `${role}/${modulo}`).not.toBeNull();
      if (!pestana || !pantalla) continue;

      const compartida = modulosImportados(pestana).find(
        modulo => modulo.endsWith(pantalla) && existeEnLaApp(modulo)
      );
      expect(compartida, `${role}/${modulo}: ${pestana}`).toBeDefined();
    }
  }
);
