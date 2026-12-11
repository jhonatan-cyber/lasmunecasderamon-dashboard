export const getSystemTimezone = (): string => {
  return 'America/Santiago';
};

export const getSQLTimezoneOffset = (): string => {
  if (process.env.DB_TZ) {
    return process.env.DB_TZ === 'Z' ? '+00:00' : process.env.DB_TZ;
  }

  try {
    const tz = getSystemTimezone();
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });

    const parts = formatter.formatToParts(now);
    const getVal = (type: string) => parts.find(p => p.type === type)?.value || '0';
    const localDateText = `${getVal('year')}-${getVal('month')}-${getVal('day')}T${getVal('hour')}:${getVal('minute')}:${getVal('second')}Z`;
    const localDate = new Date(localDateText);
    const utcDate = new Date(now.toISOString());
    const diffMinutes = Math.round((localDate.getTime() - utcDate.getTime()) / 60000);
    const sign = diffMinutes >= 0 ? '+' : '-';
    const absMinutes = Math.abs(diffMinutes);
    const hours = Math.floor(absMinutes / 60);
    const minutes = absMinutes % 60;
    return `${sign}${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
  } catch (error) {
    return '-04:00';
  }
};

let formateadorFecha: { zona: string; valor: Intl.DateTimeFormat } | undefined;

export const getNowInBusinessTimezone = (inputDate?: Date | string | number): string => {
  const tz = getSystemTimezone();
  const dateToProcess = inputDate ? new Date(inputDate) : new Date();
  const finalDate = isNaN(dateToProcess.getTime()) ? new Date() : dateToProcess;

  // Solo se reutiliza el formateador: cada llamada procesa su propia fecha y
  // aplica las reglas de horario de verano correspondientes a ese instante.
  if (!formateadorFecha || formateadorFecha.zona !== tz) {
    formateadorFecha = {
      zona: tz,
      valor: new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      })
    };
  }
  const formatter = formateadorFecha.valor;

  const parts = formatter.formatToParts(finalDate);
  const getVal = (type: string) => parts.find(p => p.type === type)?.value || '00';

  return `${getVal('year')}-${getVal('month')}-${getVal('day')} ${getVal('hour')}:${getVal('minute')}:${getVal('second')}`;
};

/** Fecha de negocio en formato YYYY-MM-DD (por defecto, hoy). */
export const fechaDeNegocio = (inputDate: Date = new Date()): string => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: getSystemTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = formatter.formatToParts(inputDate);
  const get = (type: string) => parts.find(part => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};

/**
 * Ayer por calendario en la zona de negocio ("YYYY-MM-DD 00:00:00").
 *
 * No es "ahora menos 24 horas": en los cambios de horario de verano de Chile
 * ese calculo puede devolver el mismo dia (el dia que se repite) o saltarse
 * uno. Aqui se toma el dia de hoy en la zona del negocio y se retrocede un
 * dia en el calendario.
 */
export const getYesterdayInBusinessTimezone = (inputDate?: Date | string | number): string => {
  const instante = inputDate === undefined ? new Date() : new Date(inputDate);
  // Una fecha invalida no se puede formatear: se usa el dia del reloj.
  const hoy = Number.isNaN(instante.getTime()) ? '' : fechaDeNegocio(instante);
  const [anio, mes, dia] = hoy.split('-').map(Number);

  if (!Number.isFinite(anio) || !Number.isFinite(mes) || !Number.isFinite(dia)) {
    // Fecha invalida: se usa el dia anterior del reloj.
    const respaldo = new Date();
    respaldo.setUTCDate(respaldo.getUTCDate() - 1);
    return `${respaldo.getUTCFullYear()}-${String(respaldo.getUTCMonth() + 1).padStart(2, '0')}-${String(
      respaldo.getUTCDate()
    ).padStart(2, '0')} 00:00:00`;
  }

  // Mediodia en UTC: restar un dia no depende de la hora local.
  const referencia = new Date(Date.UTC(anio, mes - 1, dia, 12));
  referencia.setUTCDate(referencia.getUTCDate() - 1);

  const ayer = `${referencia.getUTCFullYear()}-${String(referencia.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}-${String(referencia.getUTCDate()).padStart(2, '0')}`;

  return `${ayer} 00:00:00`;
};

export const parseBusinessDate = (dateStr: string | Date | null | undefined): Date => {
  if (!dateStr) return new Date();
  if (dateStr instanceof Date) return dateStr;

  const cleanStr = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T');

  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(cleanStr)) {
    return new Date(cleanStr);
  }

  try {
    const tz = getSystemTimezone();

    const offset = getSQLTimezoneOffset();
    return new Date(`${cleanStr}${offset}`);
  } catch {
    return new Date(cleanStr);
  }
};

export const getNowInBusinessTimezoneISO = (inputDate?: Date | string | number): string => {
  const dateToProcess = inputDate ? new Date(inputDate) : new Date();
  const finalDate = isNaN(dateToProcess.getTime()) ? new Date() : dateToProcess;
  return finalDate.toISOString();
};

/**
 * Hora (HH:mm) de una marca de tiempo del negocio.
 *
 * Las fechas que entrega la API son texto naive en la zona del negocio
 * ("2026-10-20 21:10:00"), no un instante: convertirlas con `new Date` las
 * mueve a la zona del navegador y ese formato con espacio ni siquiera lo
 * parsea Safari. Un texto naive se lee tal cual; un instante (con zona) se
 * traduce a la hora del negocio.
 */
export const horaDeNegocio = (fecha: string): string => {
  const texto = (fecha ?? '').trim();
  // Un texto con zona explícita es un instante: hay que traducirlo. Sin zona
  // es la hora de pared del negocio y se lee tal cual.
  const esInstante = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(texto);
  if (!esInstante) {
    const naive = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(texto);
    if (naive) return `${naive[2]}:${naive[3]}`;
  }
  const instante = new Date(texto);
  if (Number.isNaN(instante.getTime())) return '—';
  return getNowInBusinessTimezone(instante).slice(11, 16);
};
