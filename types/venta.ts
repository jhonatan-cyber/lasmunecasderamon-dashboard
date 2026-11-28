export interface Venta {
  id: string | number;
  codigo: string;
  caja_id?: string | null;
  cliente_id: string | number | null;
  pedido_id?: string | number | null;
  servicio_id?: string | number | null;
  entrada_id?: string | null;
  origen?: 'entrada' | 'servicio' | 'habitacion' | 'pedido' | 'barra' | null;
  habitacion_id: string | number;
  metodo_pago: 'efectivo' | 'tarjeta' | 'transferencia' | 'prepago' | 'mixto';
  propina: number;
  sub_total: number;
  total: number;
  fecha_crea: string;
  fecha_mod?: string;
  estado: number;
  tiempo?: number;
  anfitrionas_nicks?: string | null;
  baucher_foto?: string | null;
}

export interface AcompanamientoBotellaItem {
  presentacion_id: string;
  unidades: number;
  nombre?: string;
  foto?: string | null;
  /** Precio unitario del acompañamiento al momento de la venta. */
  precio?: number;
}

export type AcompanamientoBotella = AcompanamientoBotellaItem | AcompanamientoBotellaItem[];
export type AcompanamientoVenta =
  | AcompanamientoBotella
  | {
      presentacion_id: string;
      unidades?: number;
      ml_por_corto?: number;
      nombre?: string;
      /** Precio unitario del acompañamiento al momento de la venta. */
      precio?: number;
    }
  | null;

export interface VentaDetalle {
  acompanamiento?: AcompanamientoVenta;
  anfitrionas?: string[];
  presentacion_id?: string | null;
  id?: string | number;
  venta_id: string | number;
  producto_id: string | number;
  precio: number;
  comision: number;
  cantidad: number;
  sub_total: number;
  recargo_acompanamiento?: number;
  producto_nombre?: string;
  categoria_nombre?: string | null;
  presentacion_nombre?: string | null;
  producto_foto?: string | null;
  producto_etiqueta?: string;
  producto_precio?: number;
  tipo_venta?: 'botella' | 'shot' | null;
  shot_anfitriona?: boolean | null;
}

export interface VentaUsuario {
  id?: string | number;
  usuario_id: string | number;
  venta_id: string | number;
  nick?: string;
  usuario_nombre?: string;
}

export interface VentaWithDetails extends Venta {
  consumos_inventario?: {
    nombre: string;
    foto?: string | null;
    unidades: number;
    ml: number;
    capacidad_ml?: number | null;
  }[];
  comisiones_detalle?: DistribucionVenta[];
  propinas_detalle?: DistribucionVenta[];
  detalles: VentaDetalle[];
  usuarios: VentaUsuario[];
  has_anulacion_solicitada?: boolean;
  cliente_nombre?: string;
  habitacion_numero?: string;
  habitacion_nombre?: string;
  usuarios_nombres?: string[];
  cajero_nombre?: string | null;
  cajero_apellido?: string | null;
  cajero_nick?: string | null;
  garzon_nombre?: string | null;
  garzon_nick?: string | null;
}

export interface DistribucionVenta {
  usuario_id?: string | null;
  nick?: string | null;
  nombre?: string | null;
  apellido?: string | null;
  rol?: string | null;
  monto: number;
}

export interface VentaCreate {
  servicio_id?: string;
  servicio_anfitrionas?: string[];
  cliente_id?: string | number | null;
  pedido_id?: string | number | null;
  habitacion_id?: string | number;
  metodo_pago: 'efectivo' | 'tarjeta' | 'transferencia' | 'prepago' | 'mixto';
  propina: number;
  sub_total: number;
  total: number;
  detalles: VentaDetalleCreate[];
  usuarios?: Array<string | number>;
  tiempo?: number;
  baucher_foto?: string | null;
}

export interface VentaDetalleCreate {
  acompanamiento_botella?: AcompanamientoBotella;
  producto_id: string | number;
  presentacion_id?: string | null;
  precio: number;
  comision: number;
  cantidad: number;
  sub_total: number;
  hostess_id?: string | number | null;
  hostesses?: Array<string | number>;
  isChampagne?: boolean;
  tipo_venta?: 'botella' | 'shot';
  shot_anfitriona?: boolean;
  /** Exceso por unidad del producto cuando el acompañamiento supera el tope. */
  recargo_acompanamiento?: number;
}

export interface VentaUpdate {
  estado?: string;
  fecha_mod?: string;
}

export interface VentaResumen {
  total_ventas: number;
  total_efectivo: number;
  total_tarjeta: number;
  total_transferencia: number;
  total_propinas: number;
  total_comisiones: number;
  ventas_hoy: number;
  ventas_mes: number;
  promedio_venta: number;
  caja_abierta_desde?: string | null;
}

export interface VentaFiltros {
  fecha_inicio?: string;
  fecha_fin?: string;
  estado?: string;
  metodo_pago?: string;
  usuario_id?: string;
  cliente_id?: string;
  caja_id?: string;
}
