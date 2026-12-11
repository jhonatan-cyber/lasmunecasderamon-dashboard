import { describe, expect, it } from 'vitest';
import {
  alcancesDeClave,
  alcancesDeTablas,
  DASHBOARD_ALCANCES
} from '@/lib/cache/dashboardAlcances';

describe('alcances de la cache del dashboard', () => {
  it('declara que dato depende de cada clave', () => {
    expect(alcancesDeClave('dashboard:sales-by-month:0')).toEqual(['operaciones']);
    expect(alcancesDeClave('dashboard:sales-by-week:3')).toEqual(['operaciones']);
    expect(alcancesDeClave('dashboard:logged-users')).toEqual(['personal']);
    expect(alcancesDeClave('dashboard:user-summary:u-1:garzon')).toEqual([
      'personal',
      'operaciones'
    ]);
    expect(alcancesDeClave('dashboard:stats')).toEqual(['caja', 'operaciones']);
    expect(alcancesDeClave('dashboard:composite:v2')).toEqual([...DASHBOARD_ALCANCES]);
  });

  it('una clave desconocida depende de todo', () => {
    expect(alcancesDeClave('dashboard:clave:nueva')).toEqual([...DASHBOARD_ALCANCES]);
  });

  it('una escritura de personal no invalida las series de ventas', () => {
    expect(alcancesDeTablas(['usuarios'])).toEqual(['personal']);
    expect(alcancesDeTablas(['logins'])).toEqual(['personal']);
    expect(alcancesDeTablas(['ventas'])).toEqual(['operaciones']);
    expect(alcancesDeTablas(['cajas'])).toEqual(['caja']);
    expect(alcancesDeTablas(['habitaciones'])).toEqual(['habitaciones']);
  });

  it('una tabla desconocida invalida todo', () => {
    expect(alcancesDeTablas(['tabla_que_no_existe'])).toEqual([...DASHBOARD_ALCANCES]);
    expect(alcancesDeTablas([])).toEqual([...DASHBOARD_ALCANCES]);
  });

  it('los registros de auditoria no invalidan nada', () => {
    expect(alcancesDeTablas(['audit_logs'])).toEqual([]);
    expect(alcancesDeTablas(['query_logs'])).toEqual([]);
    expect(alcancesDeTablas(['audit_logs', 'ventas'])).toEqual(['operaciones']);
  });

  it('acumula los alcances de varias tablas', () => {
    expect(alcancesDeTablas(['cajas', 'ventas'])).toEqual(['operaciones', 'caja']);
  });
});
