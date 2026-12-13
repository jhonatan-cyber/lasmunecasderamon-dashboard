import { describe, expect, it } from 'vitest';
import { getYesterdayInBusinessTimezone } from '@/lib/business/timezoneService';

describe('ayer por calendario en la zona de negocio', () => {
  it('devuelve el dia anterior en horario de invierno', () => {
    expect(getYesterdayInBusinessTimezone('2026-06-15T23:30:00-04:00')).toBe('2026-06-14 00:00:00');
  });

  it('devuelve el dia anterior en horario de verano', () => {
    expect(getYesterdayInBusinessTimezone('2026-12-15T12:00:00-03:00')).toBe('2026-12-14 00:00:00');
  });

  it('no repite el dia cuando el reloj atrasa una hora', () => {
    // 2026-04-05T03:30Z es el 4 de abril a las 23:30 en Santiago (UTC-4):
    // restar 24 horas cae en el mismo 4 de abril, no en el dia anterior.
    expect(getYesterdayInBusinessTimezone('2026-04-05T03:30:00Z')).toBe('2026-04-03 00:00:00');
  });

  it('no se salta el dia cuando el reloj adelanta una hora', () => {
    // 2026-09-06T04:30Z es el 6 de septiembre a las 01:30 en Santiago (UTC-3):
    // restar 24 horas cae en el 4 de septiembre.
    expect(getYesterdayInBusinessTimezone('2026-09-06T04:30:00Z')).toBe('2026-09-05 00:00:00');
  });

  it('acepta una fecha invalida sin romperse', () => {
    const ayer = getYesterdayInBusinessTimezone('no-es-una-fecha');

    expect(ayer).toMatch(/^\d{4}-\d{2}-\d{2} 00:00:00$/);
  });
});
