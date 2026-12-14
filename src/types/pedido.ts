export type EstadoPedidoFrontend =
  | "Pendiente"
  | "Preparado"
  | "Entregado"
  | "Cancelado";

export type Pedido = {
  id: number;
  cliente: string;
  tipoVenta: string;
  pago: string;
  pagado: boolean;
  horario: string;
  fechaHoraEstimadaDelivery: string | null;
  estado: EstadoPedidoFrontend;
  total: number;

  numeroPedido?: string | number | null;
  numeroPedidoPedidosYa?: string | number | null;
  numeroPedidoYa?: string | number | null;
  nroPedido?: string | number | null;
  montoEfectivo?: number;
  montoTransferencia?: number;
  fechaPedido?: string | null;
  fechaEntrega?: string | null;
  scheduled?: boolean;
  deliveryToday?: boolean;
  stockDiscounted?: boolean;

  items?: {
    idVariedad?: number;
    nombre: string;
    cantidad: number;
    subtotal?: number;
  }[];
};
