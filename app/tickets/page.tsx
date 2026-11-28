'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Ban,
  ChevronDown,
  DollarSign,
  Eye,
  LoaderCircle,
  Minus,
  Plus,
  Ticket,
  TicketCheck,
  UserRoundPlus
} from 'lucide-react';
import { BaucherFileInput } from '@/components/shared/BaucherFileInput';
import { BaucherFoto } from '@/components/shared/BaucherFoto';
import { CajaStatusBanner } from '@/components/sales/CajaStatusBanner';
import { MetricCard } from '@/components/shared/MetricCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { EntregaCoversDialog, type GrupoCover } from '@/components/bar/EntregaCoversDialog';
import { useCashRegisterStatus } from '@/hooks/cash-register/useCashRegisterStatus';
import { useUserPermissions } from '@/hooks/auth/useUserPermissions';
import { useRealtimeRefresh } from '@/hooks/realtime/useRealtimeRefresh';
import { formatCurrencyCLP } from '@/lib/utils/formatters';
import { fechaDeNegocio } from '@/lib/business/timezoneService';
import { useConfigValue } from '@/hooks/shared/useConfigValue';
import { CreditCard, Clock } from 'lucide-react';

type EstadoCover = 'pendiente' | 'entregada' | 'anulada';
/** Anulada a mano se devuelve; anulada por el cierre del turno se cobra en caja. */
type AnulacionOrigen = 'manual' | 'cierre';

type Entrada = {
  id: string;
  grupo_registro_id: string | null;
  cliente_nombre: string | null;
  monto_entrada: number;
  monto_bebida_adicional: number;
  metodo_pago: 'efectivo' | 'tarjeta' | 'transferencia';
  /** Nombre del archivo en `public/img/tickets`; sólo lo tienen las de transferencia. */
  baucher_foto: string | null;
  venta_id: string | null;
  bebida_cover_presentacion_id: string | null;
  bebida_cover: string | null;
  bebida_acompanamiento_presentacion_id: string | null;
  acompanamiento_bebida: string | null;
  productos_cover?: string | null;
  cantidad_productos_cover: number;
  fecha: string;
  hora: string;
  registrado_por_nombre: string;
  cover_estado: EstadoCover;
  /** Solo tiene valor cuando `cover_estado` es `anulada`. */
  anulacion_origen: AnulacionOrigen | null;
  cover_entregada_at: string | null;
  cover_entregada_por_nombre: string | null;
};

type GrupoEntrada = {
  id: string;
  registros: Entrada[];
  monto_entrada: number;
  monto_bebida_adicional: number;
  venta_id: string | null;
  pendientes: Entrada[];
  entregadas: Entrada[];
  anuladasManuales: Entrada[];
  anuladasCierre: Entrada[];
};

const horaLocal = () =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Santiago',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date());

const fechaHoraLocal = () => {
  const ahora = new Date();
  return { fecha: fechaDeNegocio(ahora), hora: horaLocal() };
};

const formatoFechaHora = ({ fecha, hora }: { fecha: string; hora: string }) => {
  const [year, month, day] = fecha.split('-');
  return `${day}/${month}/${year} · ${hora}`;
};

/** `cover_entregada_at` llega como `AAAA-MM-DD HH:MM` desde el listado. */
const formatoEntrega = (valor: string | null) => {
  if (!valor) return 'Entregada';
  const [fecha, hora = ''] = valor.split(' ');
  return fecha && hora ? `Entregada ${formatoFechaHora({ fecha, hora })}` : `Entregada ${valor}`;
};

const estadoEtiqueta = (entrada: Pick<Entrada, 'cover_estado' | 'anulacion_origen'>) => {
  if (entrada.cover_estado === 'entregada') return 'Entregada';
  if (entrada.cover_estado === 'anulada') {
    if (entrada.anulacion_origen === 'cierre') return 'Anulada al cierre';
    if (entrada.anulacion_origen === 'manual') return 'Devuelta';
    return 'Anulada';
  }
  return 'Pendiente';
};

const varianteEstado = (
  entrada: Pick<Entrada, 'cover_estado' | 'anulacion_origen'>
): 'success' | 'secondary' | 'destructive' => {
  if (entrada.cover_estado === 'entregada') return 'success';
  if (entrada.cover_estado === 'anulada') return 'destructive';
  return 'secondary';
};

/** Resumen del grupo: distingue lo devuelto de lo que el cierre posteó a caja. */
const estadoGrupo = (grupo: GrupoEntrada) => {
  const anuladas = grupo.anuladasManuales.length + grupo.anuladasCierre.length;
  if (grupo.pendientes.length === 0 && anuladas === 0) return 'Entregada';
  const partes: string[] = [];
  if (grupo.pendientes.length > 0) partes.push('Pendiente');
  if (grupo.entregadas.length > 0) partes.push('Entregada');
  if (grupo.anuladasManuales.length > 0) partes.push('Devuelta');
  if (grupo.anuladasCierre.length > 0) partes.push('Anulada al cierre');
  return partes.join(' · ');
};

const varianteGrupo = (grupo: GrupoEntrada): 'success' | 'secondary' | 'destructive' => {
  const anuladas = grupo.anuladasManuales.length + grupo.anuladasCierre.length;
  if (grupo.pendientes.length === 0 && anuladas === 0) return 'success';
  if (grupo.pendientes.length > 0) return 'secondary';
  return 'destructive';
};

export default function EntradasPage() {
  const [fechaHoraEntrada, setFechaHoraEntrada] = useState(fechaHoraLocal);
  const [clienteNombre, setClienteNombre] = useState('');
  const [cantidadEntradas, setCantidadEntradas] = useState(1);
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'tarjeta' | 'transferencia'>(
    'efectivo'
  );
  /** Foto del baucher en data URL: obligatoria cuando el pago es transferencia. */
  const [baucherFoto, setBaucherFoto] = useState<string | null>(null);
  const [entradas, setEntradas] = useState<Entrada[]>([]);
  const [grupoDetalleId, setGrupoDetalleId] = useState<string | null>(null);
  const [grupoAEntregar, setGrupoAEntregar] = useState<GrupoCover | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [anulandoGrupoId, setAnulandoGrupoId] = useState<string | null>(null);
  const [grupoAAnular, setGrupoAAnular] = useState<GrupoEntrada | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [formExpanded, setFormExpanded] = useState(true);
  const operacionEntrada = useRef<{ signature: string; key: string } | null>(null);
  const { hasOpenCaja } = useCashRegisterStatus();
  const { hasPermission, isAdministrator } = useUserPermissions();
  const canCreate = hasPermission('entradas', 'create');
  const canDeliver = hasPermission('entradas', 'deliver');
  const costoEntradaPredeterminado = Number(useConfigValue('comisiones', 'costo_entrada', 10000));
  const topeCover = Number(useConfigValue('comisiones', 'monto_base_trago_cover_cliente', 10000));
  const totalPuerta = costoEntradaPredeterminado * cantidadEntradas;

  useEffect(() => {
    const actualizarFechaHora = () => setFechaHoraEntrada(fechaHoraLocal());
    const interval = window.setInterval(actualizarFechaHora, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const cargar = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const entriesResponse = await fetch('/api/tickets', { cache: 'no-store' });
      const entriesJson = await entriesResponse.json();
      if (!entriesResponse.ok || !entriesJson.success)
        throw new Error(entriesJson.message || 'No se pudieron cargar las entradas');
      setEntradas(entriesJson.data || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al cargar entradas');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // La puerta y la barra mueven la misma lista: se refresca en vivo sin
  // reemplazar la tabla por el mensaje de carga.
  useRealtimeRefresh('tickets', () => cargar(true));

  const gruposEntradas = useMemo(() => {
    const grupos = new Map<string, GrupoEntrada>();
    for (const entrada of entradas) {
      const id = entrada.grupo_registro_id || entrada.id;
      let grupo = grupos.get(id);
      if (!grupo) {
        grupo = {
          id,
          registros: [],
          monto_entrada: 0,
          monto_bebida_adicional: 0,
          venta_id: null,
          pendientes: [],
          entregadas: [],
          anuladasManuales: [],
          anuladasCierre: []
        };
        grupos.set(id, grupo);
      }
      grupo.registros.push(entrada);
      grupo.monto_entrada += Number(entrada.monto_entrada);
      grupo.monto_bebida_adicional += Number(entrada.monto_bebida_adicional || 0);
      if (!grupo.venta_id && entrada.venta_id) grupo.venta_id = entrada.venta_id;
      if (entrada.cover_estado === 'pendiente') grupo.pendientes.push(entrada);
      else if (entrada.cover_estado === 'entregada') grupo.entregadas.push(entrada);
      else if (entrada.anulacion_origen === 'manual') grupo.anuladasManuales.push(entrada);
      else grupo.anuladasCierre.push(entrada);
    }
    return Array.from(grupos.values());
  }, [entradas]);

  // Sólo es dinero cobrado lo que no se devolvió: las anuladas a mano salieron
  // del cajón, mientras que el barrido del cierre sí posteó su monto.
  const total = useMemo(
    () =>
      entradas.reduce(
        (sum, entrada) =>
          entrada.anulacion_origen === 'manual' ? sum : sum + Number(entrada.monto_entrada),
        0
      ),
    [entradas]
  );
  const grupoDetalle = gruposEntradas.find(grupo => grupo.id === grupoDetalleId) ?? null;
  // El baucher se guarda una vez por grupo: las filas del registro comparten el archivo.
  const baucherDetalle = grupoDetalle?.registros.find(registro => registro.baucher_foto) ?? null;
  const baucherDescripcion =
    grupoDetalle && baucherDetalle
      ? `${grupoDetalle.registros[0].cliente_nombre || 'Entrada'} · ${formatoFechaHora({
          fecha: grupoDetalle.registros[0].fecha,
          hora: grupoDetalle.registros[0].hora
        })}`
      : '';
  // Anular a mano devuelve el dinero de esa entrada; el barrido del cierre lo
  // deja cobrado en caja, por eso sólo se descuenta lo devuelto.
  const devueltoDetalle =
    grupoDetalle?.anuladasManuales.reduce(
      (suma, registro) => suma + Number(registro.monto_entrada),
      0
    ) ?? 0;
  const cobradoPuertaDetalle = grupoDetalle ? grupoDetalle.monto_entrada - devueltoDetalle : 0;

  const registrar = async (event: FormEvent) => {
    event.preventDefault();
    if (!Number.isInteger(cantidadEntradas) || cantidadEntradas < 1 || cantidadEntradas > 100) {
      toast.error('Indica entre 1 y 100 entradas para registrar');
      return;
    }
    if (metodoPago === 'transferencia' && !baucherFoto) {
      toast.error('Adjunta la foto del baucher de la transferencia');
      return;
    }
    const montoEntrada = costoEntradaPredeterminado * cantidadEntradas;
    if (!Number.isInteger(montoEntrada) || montoEntrada <= 0) {
      toast.error('El costo de entrada no está configurado');
      return;
    }
    const { fecha, hora } = fechaHoraLocal();
    const payload = {
      cliente_nombre: clienteNombre.trim(),
      cantidad_entradas: cantidadEntradas,
      metodo_pago: metodoPago,
      ...(metodoPago === 'transferencia' && baucherFoto ? { baucher_foto: baucherFoto } : {}),
      fecha,
      hora,
      monto_entrada: montoEntrada
    };
    // La clave se deriva sólo del intento (cliente, cantidad, método): reintentar
    // el mismo envío no duplica filas aunque cambie el minuto de la puerta.
    const signature = JSON.stringify({
      cliente_nombre: payload.cliente_nombre,
      cantidad_entradas: payload.cantidad_entradas,
      metodo_pago: payload.metodo_pago
    });
    const anterior = operacionEntrada.current;
    const operacion =
      anterior?.signature === signature
        ? anterior
        : {
            signature,
            key:
              globalThis.crypto?.randomUUID?.() ||
              `entrada-${Date.now()}-${Math.random().toString(36).slice(2)}`
          };
    operacionEntrada.current = operacion;
    setSaving(true);
    try {
      const response = await fetch('/api/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': operacion.key
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.message || 'No se pudo registrar la entrada');
      toast.success(
        cantidadEntradas > 1 ? `${cantidadEntradas} entradas registradas` : 'Entrada registrada'
      );
      setClienteNombre('');
      setCantidadEntradas(1);
      setFechaHoraEntrada(fechaHoraLocal());
      setBaucherFoto(null);
      operacionEntrada.current = null;
      await cargar();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al registrar la entrada');
    } finally {
      setSaving(false);
    }
  };

  const anularPendientes = (grupo: GrupoEntrada) => {
    if (grupo.pendientes.length === 0) return;
    setGrupoDetalleId(null);
    setGrupoAAnular(grupo);
    setMotivoAnulacion('');
  };

  const confirmarAnulacion = async () => {
    const grupo = grupoAAnular;
    if (!grupo || grupo.pendientes.length === 0) return;
    if (!motivoAnulacion.trim()) {
      toast.error('Debes ingresar el motivo de la anulación');
      return;
    }
    setAnulandoGrupoId(grupo.id);
    let anuladas = 0;
    try {
      for (const pendiente of grupo.pendientes) {
        const response = await fetch(`/api/tickets/${pendiente.id}/anular`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ motivo: motivoAnulacion.trim() })
        });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(
            result.message ||
              (isAdministrator
                ? 'No se pudo anular la entrada'
                : 'No se pudo solicitar la anulación')
          );
        anuladas += 1;
      }
      toast.success(
        isAdministrator
          ? anuladas === 1
            ? '1 entrada anulada directamente'
            : `${anuladas} entradas anuladas directamente`
          : anuladas === 1
            ? 'Solicitud enviada al administrador'
            : `${anuladas} solicitudes enviadas al administrador`
      );
      setGrupoAAnular(null);
      setMotivoAnulacion('');
      await cargar();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : isAdministrator
            ? 'Error al anular la entrada'
            : 'Error al solicitar la anulación'
      );
      if (anuladas > 0) {
        setGrupoAAnular(null);
        setMotivoAnulacion('');
        await cargar();
      }
    } finally {
      setAnulandoGrupoId(null);
    }
  };

  const abrirEntregaMultiple = (grupo: GrupoEntrada, pendientes = grupo.pendientes) => {
    if (pendientes.length === 0) return;
    const primero = pendientes[0];
    setGrupoAEntregar({
      id: grupo.id,
      cliente:
        pendientes.find(fila => fila.cliente_nombre)?.cliente_nombre ??
        grupo.registros[0]?.cliente_nombre ??
        null,
      filas: pendientes.map(fila => ({
        id: fila.id,
        monto_entrada: Number(fila.monto_entrada),
        hora: fila.hora
      })),
      cantidad: pendientes.length,
      total: pendientes.reduce((suma, fila) => suma + Number(fila.monto_entrada), 0),
      montoUnitario: Number(primero.monto_entrada),
      metodo: primero.metodo_pago,
      hora: primero.hora,
      registradoPor: primero.registrado_por_nombre
    });
    setGrupoDetalleId(null);
  };

  return (
    <main className='w-full space-y-6 p-4 sm:p-6 lg:p-8'>
      <CajaStatusBanner entityName='entradas' />
      <header className='flex items-center gap-3'>
        <div className='rounded-xl border bg-card p-3 text-primary shadow-xs'>
          <Ticket className='h-6 w-6' />
        </div>
        <div>
          <h1 className='text-xl font-bold tracking-tight sm:text-2xl lg:text-3xl'>Entradas</h1>
          <p className='text-sm text-muted-foreground sm:text-base'>
            Registro de ingresos de clientes.
          </p>
        </div>
      </header>

      <section aria-label='Resumen de entradas' className='grid gap-3 grid-cols-2'>
        <MetricCard
          icon={<Ticket />}
          badge='Registros'
          label='Entradas del día'
          value={entradas.length}
          tone='blue'
          className='hover:scale-100'
        />
        <MetricCard
          icon={<DollarSign />}
          badge='Cobrado en la puerta'
          label='Total de entradas'
          value={formatCurrencyCLP(total)}
          tone='emerald'
          className='hover:scale-100'
        />
      </section>

      {canCreate && (
        <div className='rounded-2xl border bg-card shadow-xs overflow-hidden'>
          <Button
            type='button'
            onClick={() => setFormExpanded(expanded => !expanded)}
            className='w-full flex items-center justify-between p-4 sm:p-5 hover:bg-muted/50 transition-colors rounded-none'
            variant='ghost'
          >
            <div>
              <h2 className='font-semibold'>Registrar entrada</h2>
              <p className='text-xs text-muted-foreground'>
                En la puerta sólo se cobra la entrada; la bebida se elige y se entrega en la barra.
              </p>
            </div>
            <ChevronDown
              className={`h-5 w-5 text-muted-foreground transition-transform duration-200 ${
                formExpanded ? 'rotate-180' : ''
              }`}
            />
          </Button>
          {formExpanded && (
            <form onSubmit={registrar} className='px-4 pb-4 pt-0 space-y-4 sm:px-5 sm:pb-5'>
              <div className='grid gap-4 sm:grid-cols-2 xl:grid-cols-5'>
                <div className='space-y-2'>
                  <Label htmlFor='entrada-cliente'>Cliente (opcional)</Label>
                  <Input
                    id='entrada-cliente'
                    type='text'
                    value={clienteNombre}
                    onChange={event => setClienteNombre(event.target.value)}
                    placeholder='Sin nombre'
                    autoComplete='off'
                    maxLength={120}
                  />
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='entrada-cantidad'>Cantidad de entradas</Label>
                  <div className='flex items-center gap-1'>
                    <Button
                      type='button'
                      variant='outline'
                      size='icon'
                      aria-label='Disminuir cantidad de entradas'
                      onClick={() => setCantidadEntradas(prev => Math.max(1, prev - 1))}
                      disabled={cantidadEntradas <= 1}
                      className='rounded-full'
                    >
                      <Minus className='h-4 w-4' />
                    </Button>
                    <Input
                      id='entrada-cantidad'
                      type='number'
                      inputMode='numeric'
                      min={1}
                      max={100}
                      value={cantidadEntradas}
                      onChange={event => {
                        const siguiente = event.target.valueAsNumber;
                        if (!Number.isFinite(siguiente)) return;
                        setCantidadEntradas(Math.min(100, Math.max(1, Math.trunc(siguiente))));
                      }}
                      className='text-center'
                    />
                    <Button
                      type='button'
                      variant='outline'
                      size='icon'
                      aria-label='Aumentar cantidad de entradas'
                      onClick={() => setCantidadEntradas(prev => Math.min(100, prev + 1))}
                      disabled={cantidadEntradas >= 100}
                      className='rounded-full'
                    >
                      <Plus className='h-4 w-4' />
                    </Button>
                  </div>
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='entrada-metodo-pago'>Método de pago</Label>
                  <Select
                    value={metodoPago}
                    onValueChange={(value: string) => setMetodoPago(value as typeof metodoPago)}
                  >
                    <SelectTrigger id='entrada-metodo-pago' className='w-full'>
                      <SelectValue placeholder='Selecciona un método de pago' />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='efectivo'>Efectivo</SelectItem>
                      <SelectItem value='tarjeta'>Tarjeta</SelectItem>
                      <SelectItem value='transferencia'>Transferencia</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='entrada-total'>Total a cobrar</Label>
                  <Input
                    id='entrada-total'
                    type='text'
                    value={formatCurrencyCLP(totalPuerta)}
                    readOnly
                    aria-readonly='true'
                  />
                  {cantidadEntradas > 1 && (
                    <p className='text-xs text-muted-foreground'>
                      {cantidadEntradas} × {formatCurrencyCLP(costoEntradaPredeterminado)}
                    </p>
                  )}
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='entrada-fecha-hora'>Fecha y hora</Label>
                  <Input
                    id='entrada-fecha-hora'
                    type='text'
                    value={formatoFechaHora(fechaHoraEntrada)}
                    readOnly
                    aria-readonly='true'
                  />
                </div>
              </div>
              {metodoPago === 'transferencia' && (
                <div className='rounded-xl border border-dashed border-amber-400/70 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10'>
                  <BaucherFileInput
                    id='entrada-baucher'
                    label='Foto del baucher (obligatoria)'
                    hint='Es la constancia del pago: sin la foto no se registra la entrada.'
                    value={baucherFoto}
                    onChange={setBaucherFoto}
                  />
                </div>
              )}
              <div className='flex justify-center pt-1'>
                <Button
                  type='submit'
                  disabled={saving || !hasOpenCaja}
                  className='w-full rounded-full sm:w-auto'
                >
                  <UserRoundPlus className='mr-2 h-4 w-4' />
                  {saving ? 'Registrando…' : 'Registrar entrada'}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      <section className='space-y-4'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <h2 className='font-semibold'>Entradas registradas</h2>
            <p className='text-sm text-muted-foreground'>
              Entradas de la caja abierta, sin filtro de fecha.
            </p>
          </div>
        </div>
        {loading ? (
          <p className='text-sm text-muted-foreground'>Cargando entradas…</p>
        ) : entradas.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            No hay entradas registradas en la caja abierta.
          </p>
        ) : (
          <>
            {/* Mobile card view */}
            <div className='space-y-3 lg:hidden'>
              {gruposEntradas.map(grupo => {
                const primero = grupo.registros[0];
                return (
                  <Card key={grupo.id} className='shadow-xs hover:shadow-md transition-shadow'>
                    <CardContent className='p-4'>
                      <div className='space-y-3'>
                        <div className='flex items-center justify-between'>
                          <div className='space-y-1'>
                            <h3 className='font-semibold text-base'>
                              {primero.cliente_nombre || 'Sin nombre'}
                            </h3>
                            <p className='text-xs text-muted-foreground'>
                              {primero.registrado_por_nombre} · {primero.hora}
                            </p>
                          </div>
                          <Badge variant={varianteGrupo(grupo)} className='px-2 py-0 text-[11px]'>
                            {estadoGrupo(grupo)}
                          </Badge>
                        </div>

                        <div className='grid grid-cols-2 gap-2 text-sm'>
                          <div className='flex items-center gap-2'>
                            <Ticket className='text-muted-foreground h-4 w-4 shrink-0' />
                            <span className='text-muted-foreground'>Entradas:</span>
                            <span className='font-medium tabular-nums'>
                              {grupo.registros.length}
                            </span>
                          </div>

                          <div className='flex items-center gap-2'>
                            <CreditCard className='text-muted-foreground h-4 w-4 shrink-0' />
                            <span className='text-muted-foreground'>Pago:</span>
                            <span className='font-medium capitalize'>{primero.metodo_pago}</span>
                          </div>

                          <div className='flex items-center gap-2 col-span-2'>
                            <DollarSign className='text-muted-foreground h-4 w-4 shrink-0' />
                            <span className='text-muted-foreground'>Monto:</span>
                            <span className='font-semibold tabular-nums'>
                              {formatCurrencyCLP(grupo.monto_entrada)}
                            </span>
                          </div>
                        </div>

                        {grupo.entregadas.length > 0 && (
                          <div className='flex items-center gap-2 text-xs text-muted-foreground'>
                            <Clock className='h-3.5 w-3.5 shrink-0' />
                            {grupo.entregadas.map(entrega => (
                              <span key={entrega.id}>
                                {formatoEntrega(entrega.cover_entregada_at)}
                                {entrega.cover_entregada_por_nombre
                                  ? ` · ${entrega.cover_entregada_por_nombre}`
                                  : ''}
                              </span>
                            ))}
                          </div>
                        )}

                        {grupo.venta_id && (
                          <p className='text-xs text-muted-foreground'>
                            Adicional {formatCurrencyCLP(grupo.monto_bebida_adicional)}
                          </p>
                        )}

                        <div className='flex flex-wrap gap-2 border-t pt-2'>
                          <TooltipProvider delayDuration={0}>
                            {canDeliver && grupo.pendientes.length > 0 && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type='button'
                                    size='icon'
                                    aria-label='Entregar cover'
                                    disabled={anulandoGrupoId === grupo.id}
                                    onClick={() => abrirEntregaMultiple(grupo)}
                                    className='rounded-full'
                                  >
                                    <TicketCheck className='h-4 w-4' />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>Entregar cover</TooltipContent>
                              </Tooltip>
                            )}
                            {canDeliver && grupo.pendientes.length > 0 && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type='button'
                                    variant='outline'
                                    size='icon'
                                    aria-label={
                                      isAdministrator
                                        ? `Anular directamente las pendientes (${grupo.pendientes.length})`
                                        : `Solicitar anulación de las pendientes (${grupo.pendientes.length})`
                                    }
                                    disabled={anulandoGrupoId === grupo.id}
                                    onClick={() => anularPendientes(grupo)}
                                    className='rounded-full border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900/40 dark:hover:bg-red-950/20'
                                  >
                                    <Ban className='h-4 w-4' />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {isAdministrator ? 'Anular directamente' : 'Solicitar anulación'}{' '}
                                  de las pendientes ({grupo.pendientes.length})
                                </TooltipContent>
                              </Tooltip>
                            )}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type='button'
                                  variant='outline'
                                  size='icon'
                                  aria-label='Ver detalle'
                                  onClick={() => setGrupoDetalleId(grupo.id)}
                                  className='rounded-full'
                                >
                                  <Eye className='h-4 w-4' />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Ver detalle</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {/* Desktop table view */}
            <div className='hidden lg:block'>
              <Table className='w-full min-w-[820px] text-sm'>
                <TableHeader className='bg-muted/50 text-muted-foreground'>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Entradas</TableHead>
                    <TableHead>Monto entrada</TableHead>
                    <TableHead>Método de pago</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Registró</TableHead>
                    <TableHead>Hora</TableHead>
                    <TableHead className='text-right'>Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {gruposEntradas.map(grupo => {
                    const primero = grupo.registros[0];
                    return (
                      <TableRow key={grupo.id} className='align-top'>
                        <TableCell className='font-medium'>
                          {primero.cliente_nombre || 'Sin nombre'}
                        </TableCell>
                        <TableCell className='tabular-nums'>{grupo.registros.length}</TableCell>
                        <TableCell className='tabular-nums'>
                          {formatCurrencyCLP(grupo.monto_entrada)}
                        </TableCell>
                        <TableCell className='capitalize'>{primero.metodo_pago}</TableCell>
                        <TableCell>
                          <div className='space-y-1'>
                            <Badge variant={varianteGrupo(grupo)} className='px-2 py-0 text-[11px]'>
                              {estadoGrupo(grupo)}
                            </Badge>
                            {grupo.entregadas.map(entrega => (
                              <p key={entrega.id} className='text-xs text-muted-foreground'>
                                {formatoEntrega(entrega.cover_entregada_at)}
                                {entrega.cover_entregada_por_nombre
                                  ? ` · ${entrega.cover_entregada_por_nombre}`
                                  : ''}
                              </p>
                            ))}
                            {grupo.venta_id && (
                              <p className='text-xs text-muted-foreground'>
                                Adicional {formatCurrencyCLP(grupo.monto_bebida_adicional)}
                              </p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{primero.registrado_por_nombre}</TableCell>
                        <TableCell className='tabular-nums'>{primero.hora}</TableCell>
                        <TableCell className='text-right'>
                          <div className='flex flex-wrap justify-end gap-2'>
                            <TooltipProvider delayDuration={0}>
                              {canDeliver && grupo.pendientes.length > 0 && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type='button'
                                      size='icon'
                                      aria-label='Entregar cover'
                                      disabled={anulandoGrupoId === grupo.id}
                                      onClick={() => abrirEntregaMultiple(grupo)}
                                      className='rounded-full'
                                    >
                                      <TicketCheck className='h-4 w-4' />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>Entregar cover</TooltipContent>
                                </Tooltip>
                              )}
                              {canDeliver && grupo.pendientes.length > 0 && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type='button'
                                      variant='outline'
                                      size='icon'
                                      aria-label={
                                        isAdministrator
                                          ? `Anular directamente las pendientes (${grupo.pendientes.length})`
                                          : `Solicitar anulación de las pendientes (${grupo.pendientes.length})`
                                      }
                                      disabled={anulandoGrupoId === grupo.id}
                                      onClick={() => anularPendientes(grupo)}
                                      className='rounded-full border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900/40 dark:hover:bg-red-950/20'
                                    >
                                      <Ban className='h-4 w-4' />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {isAdministrator
                                      ? 'Anular directamente'
                                      : 'Solicitar anulación'}
                                    de las pendientes ({grupo.pendientes.length})
                                  </TooltipContent>
                                </Tooltip>
                              )}
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type='button'
                                    variant='outline'
                                    size='icon'
                                    aria-label='Ver detalle'
                                    onClick={() => setGrupoDetalleId(grupo.id)}
                                    className='rounded-full'
                                  >
                                    <Eye className='h-4 w-4' />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>Ver detalle</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </section>
      <Dialog open={Boolean(grupoDetalle)} onOpenChange={open => !open && setGrupoDetalleId(null)}>
        <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-2xl'>
          <DialogHeader>
            <div className='flex flex-wrap items-center gap-2'>
              <DialogTitle>Detalle de entradas</DialogTitle>
              {grupoDetalle && (
                <Badge variant={varianteGrupo(grupoDetalle)}>{estadoGrupo(grupoDetalle)}</Badge>
              )}
            </div>
            <DialogDescription>
              {grupoDetalle &&
                `${grupoDetalle.registros[0].cliente_nombre || 'Cliente sin nombre'} · ${
                  grupoDetalle.registros.length
                } entrada(s) · ${formatoFechaHora({
                  fecha: grupoDetalle.registros[0].fecha,
                  hora: grupoDetalle.registros[0].hora
                })}`}
            </DialogDescription>
          </DialogHeader>
          {grupoDetalle && (
            <div className='space-y-4'>
              <div className='grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2'>
                <div>
                  <p className='text-muted-foreground'>Cliente</p>
                  <p className='font-semibold'>
                    {grupoDetalle.registros[0].cliente_nombre || 'Sin nombre'}
                  </p>
                </div>
                <div>
                  <p className='text-muted-foreground'>Método de pago</p>
                  <p className='font-semibold capitalize'>
                    {grupoDetalle.registros[0].metodo_pago}
                  </p>
                </div>
                <div>
                  <p className='text-muted-foreground'>Registró</p>
                  <p className='font-semibold'>{grupoDetalle.registros[0].registrado_por_nombre}</p>
                </div>
                <div>
                  <p className='text-muted-foreground'>Total de entradas</p>
                  <p className='font-semibold'>{grupoDetalle.registros.length}</p>
                </div>
              </div>

              <div className='grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-3'>
                <div>
                  <p className='text-muted-foreground'>Cobrado en la puerta</p>
                  <p className='font-semibold'>{formatCurrencyCLP(cobradoPuertaDetalle)}</p>
                  {devueltoDetalle > 0 && (
                    <p className='text-xs font-medium text-destructive'>
                      Devuelto {formatCurrencyCLP(devueltoDetalle)}
                    </p>
                  )}
                </div>
                <div>
                  <p className='text-muted-foreground'>Adicional en barra</p>
                  <p className='font-semibold'>
                    {formatCurrencyCLP(Number(grupoDetalle.monto_bebida_adicional))}
                  </p>
                </div>
                <div>
                  <p className='text-muted-foreground'>Total del grupo</p>
                  <p className='font-semibold'>
                    {formatCurrencyCLP(
                      cobradoPuertaDetalle + Number(grupoDetalle.monto_bebida_adicional)
                    )}
                  </p>
                </div>
              </div>

              {baucherDetalle && (
                <BaucherFoto
                  src={`/api/tickets/${baucherDetalle.id}/baucher`}
                  descripcion={baucherDescripcion}
                />
              )}
              <div className='space-y-2'>
                <h3 className='text-sm font-semibold'>Detalle por entrada</h3>
                {grupoDetalle.registros.map((registro, indice) => {
                  const bebida = registro.bebida_cover || registro.productos_cover;
                  const adicional = Number(registro.monto_bebida_adicional || 0);
                  return (
                    <div
                      key={registro.id}
                      className='space-y-1 rounded-lg border px-4 py-3 text-sm'
                    >
                      <div className='flex flex-wrap items-center justify-between gap-2'>
                        <div className='flex items-center gap-2'>
                          <span className='font-medium'>Entrada {indice + 1}</span>
                          <Badge variant={varianteEstado(registro)}>
                            {estadoEtiqueta(registro)}
                          </Badge>
                        </div>
                        <span className='font-semibold'>
                          {formatCurrencyCLP(Number(registro.monto_entrada))}
                        </span>
                      </div>
                      {bebida && <p className='text-sm'>{bebida}</p>}
                      {registro.acompanamiento_bebida && (
                        <p className='text-xs text-muted-foreground'>
                          + {registro.acompanamiento_bebida}
                        </p>
                      )}
                      {registro.cantidad_productos_cover > 1 && (
                        <p className='text-xs text-muted-foreground'>
                          {registro.cantidad_productos_cover} productos en barra
                        </p>
                      )}
                      {adicional > 0 && (
                        <p className='text-xs text-muted-foreground'>
                          Adicional en barra {formatCurrencyCLP(adicional)}
                        </p>
                      )}
                      <div className='flex flex-wrap items-center justify-between gap-2 pt-1'>
                        <span className='text-xs text-muted-foreground'>
                          {registro.cover_estado === 'entregada' &&
                            `${formatoEntrega(registro.cover_entregada_at)}${
                              registro.cover_entregada_por_nombre
                                ? ` · ${registro.cover_entregada_por_nombre}`
                                : ''
                            }`}
                          {registro.cover_estado === 'anulada' &&
                            (registro.anulacion_origen === 'cierre'
                              ? 'Cobrada al cierre de caja'
                              : `Devuelto ${formatCurrencyCLP(
                                  Number(registro.monto_entrada)
                                )} en la puerta`)}
                          {registro.cover_estado === 'pendiente' && 'Pendiente de entrega'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(grupoAAnular)}
        onOpenChange={open => {
          if (!open && !anulandoGrupoId) {
            setGrupoAAnular(null);
            setMotivoAnulacion('');
          }
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>
              {isAdministrator ? 'Anular entradas directamente' : 'Solicitar anulación de entradas'}
            </DialogTitle>
            <DialogDescription>
              {isAdministrator
                ? 'La anulación se aplicará de inmediato, sin solicitar aprobación por WhatsApp.'
                : 'Se enviará una solicitud al administrador para que apruebe la devolución. La entrada permanece pendiente hasta que sea aprobada.'}
            </DialogDescription>
          </DialogHeader>
          {grupoAAnular && (
            <div className='space-y-3 text-sm'>
              <div className='flex items-center justify-between gap-3'>
                <span className='text-muted-foreground'>Cliente</span>
                <span className='font-medium'>
                  {grupoAAnular.registros[0]?.cliente_nombre || 'Sin nombre'}
                </span>
              </div>
              <div className='flex items-center justify-between gap-3'>
                <span className='text-muted-foreground'>Entradas a anular</span>
                <span className='font-medium'>{grupoAAnular.pendientes.length}</span>
              </div>
              <div className='flex items-center justify-between gap-3'>
                <span className='text-muted-foreground'>Método de pago</span>
                <span className='font-medium capitalize'>
                  {grupoAAnular.pendientes[0]?.metodo_pago}
                </span>
              </div>
              <div className='flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2'>
                <span className='font-medium'>Total a devolver</span>
                <span className='text-lg font-semibold'>
                  {formatCurrencyCLP(
                    grupoAAnular.pendientes.reduce(
                      (suma, fila) => suma + Number(fila.monto_entrada),
                      0
                    )
                  )}
                </span>
              </div>
              <div className='space-y-2'>
                <Label htmlFor='motivo-anulacion'>Motivo de la anulación</Label>
                <Textarea
                  id='motivo-anulacion'
                  placeholder='Ej: El cliente no asistió'
                  value={motivoAnulacion}
                  onChange={e => setMotivoAnulacion(e.target.value)}
                  rows={3}
                  disabled={Boolean(anulandoGrupoId)}
                />
              </div>
            </div>
          )}
          <DialogFooter className='gap-2 sm:justify-end'>
            <Button
              variant='outline'
              onClick={() => {
                setGrupoAAnular(null);
                setMotivoAnulacion('');
              }}
              disabled={Boolean(anulandoGrupoId)}
            >
              Cancelar
            </Button>
            <Button
              variant='destructive'
              onClick={() => void confirmarAnulacion()}
              disabled={Boolean(anulandoGrupoId) || !motivoAnulacion.trim()}
            >
              {anulandoGrupoId ? (
                <>
                  <LoaderCircle className='mr-2 h-4 w-4 animate-spin' />
                  {isAdministrator ? 'Anulando…' : 'Enviando…'}
                </>
              ) : isAdministrator ? (
                'Anular directamente'
              ) : (
                'Solicitar anulación'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EntregaCoversDialog
        grupo={grupoAEntregar}
        tope={topeCover}
        onClose={() => setGrupoAEntregar(null)}
        onEntregado={() => cargar(true)}
      />
    </main>
  );
}
