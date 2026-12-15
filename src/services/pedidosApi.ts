import type { Pedido, EstadoPedidoFrontend } from "../types/pedido";
import { API_URL } from "../config/api";
import { apiFetch, crearApiError } from "./httpClient";

export type EstadoBackend =
  | "PENDIENTE"
  | "PREPARADO"
  | "ENTREGADO"
  | "CANCELADO";

export type TipoVentaBackend = "PARTICULAR" | "PEDIDOS_YA";
export type TipoPagoBackend = "EFECTIVO" | "TRANSFERENCIA" | "COMBINADO";

export type PedidoDetalleRequestDTO = {
  idVariedad: number;
  cantidad: number;
};

export type PedidoRequestDTO = {
  cliente: string;
  tipoVenta: TipoVentaBackend;
  tipoPago: TipoPagoBackend;
  pagado: boolean;
  numeroPedidoPedidosYa: string | null;
  fechaEntrega?: string | null;
  horaEntrega: string | null;
  tiempoEstimadoDeliveryMinutos?: number | null;
  montoEfectivo: number;
  montoTransferencia: number;
  totalPedido: number;
  detalles: PedidoDetalleRequestDTO[];
};

type ItemListado = Pick<PedidoDetalleResponseDTO, "idVariedad" | "nombreVariedad" | "cantidad">;

type PedidoResponseDTO = {
  detalles?: ItemListado[];
  idPedido: number;
  cliente: string;
  tipoVenta: string;
  tipoPago: string;
  pagado: boolean;
  numeroPedidoPedidosYa: string | null;
  horaEntrega: string | null;
  fechaHoraEstimadaDelivery: string | null;
  totalPedido: number;
  estadoPedido: EstadoBackend;
  montoEfectivo?: number | null;
  montoTransferencia?: number | null;
  fechaPedido?: string | null;
  fechaEntrega?: string | null;
  scheduled?: boolean;
  deliveryToday?: boolean;
  stockDiscounted?: boolean;
};

export type ScheduledOrdersSummary = {
  totalPedidosProgramados: number;
  pedidosParaHoy: number;
  pedidosParaManana: number;
  totalUnidadesComprometidas: number;
};

export type CommittedStock = {
  variedadId: number;
  variedad: string;
  stockFisico: number;
  stockComprometido: number;
  stockDisponible: number;
};

type PageResponse<T> = {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
};

export type PaginaPedidos = {
  pedidos: Pedido[];
  totalElements: number;
  totalPages: number;
  page: number;
  size: number;
};

export type PedidoDetalleResponseDTO = {
  cliente: string;
  idVariedad: number;
  nombreVariedad: string;
  cantidad: number;
  subtotal: number;
  tipoVenta: TipoVentaBackend;
  tipoPago: TipoPagoBackend;
  pagado: boolean;
};

export type PedidoNotificacionDTO = {
  idPedido: number;
  cliente: string;
  horaEntrega: string | null;
  total: number;
};

function normalizarEstado(estado: EstadoBackend): EstadoPedidoFrontend {
  if (estado === "PREPARADO") return "Preparado";
  if (estado === "ENTREGADO") return "Entregado";
  if (estado === "CANCELADO") return "Cancelado";

  return "Pendiente";
}

function normalizarTipoVenta(tipoVenta: string): string {
  const value = tipoVenta?.toUpperCase();

  if (value === "PEDIDOS_YA" || value === "PEDIDOSYA" || value === "EMPRESA") {
    return "Pedidos Ya";
  }

  return "Particular";
}

function normalizarTipoPago(tipoPago: string): string {
  const value = tipoPago?.toUpperCase();

  if (value === "COMBINADO") {
    return "Combinado";
  }

  if (value === "TRANSFERENCIA") {
    return "Transferencia";
  }

  return "Efectivo";
}

function formatearHorario(horaEntrega: string | null): string {
  if (!horaEntrega) return "-";

  return horaEntrega.slice(0, 5);
}

function mapPedido(pedido: PedidoResponseDTO): Pedido {
  return {
    id: pedido.idPedido,
    items: pedido.detalles?.map(item => ({
      idVariedad: Number(item.idVariedad),
      nombre: item.nombreVariedad,
      cantidad: Number(item.cantidad),
    })),
    cliente: pedido.cliente,
    tipoVenta: normalizarTipoVenta(pedido.tipoVenta),
    pago: normalizarTipoPago(pedido.tipoPago),
    pagado: pedido.pagado === true,
    horario: formatearHorario(pedido.horaEntrega),
    fechaHoraEstimadaDelivery: pedido.fechaHoraEstimadaDelivery ?? null,
    estado: normalizarEstado(pedido.estadoPedido),
    total: Number(pedido.totalPedido ?? 0),
    numeroPedidoPedidosYa: pedido.numeroPedidoPedidosYa,
    montoEfectivo: Number(pedido.montoEfectivo ?? 0),
    montoTransferencia: Number(pedido.montoTransferencia ?? 0),
    fechaPedido: pedido.fechaPedido ?? null,
    fechaEntrega: pedido.fechaEntrega ?? null,
    scheduled: Boolean(pedido.scheduled),
    deliveryToday: Boolean(pedido.deliveryToday),
    stockDiscounted: Boolean(pedido.stockDiscounted),
  };
}

async function procesar<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) throw await crearApiError(response, fallback);
  return (await response.json()) as T;
}

export async function obtenerPaginaPedidosPorEstado(
  estado: EstadoBackend,
  page = 0,
  size = 20,
  incluirDetalles = true
): Promise<PaginaPedidos> {
  const response = await apiFetch(
    `${API_URL}/api/v2/pedido/pedido-estado/${estado}?page=${page}&size=${size}&incluirDetalles=${incluirDetalles}`
  );

  if (!response.ok) {
    throw new Error(
      `Error al obtener pedidos ${estado}. Status: ${response.status}`
    );
  }

  const data: PageResponse<PedidoResponseDTO> = await response.json();

  return {
    pedidos: data.content.map(mapPedido),
    totalElements: data.totalElements,
    totalPages: data.totalPages,
    page: data.number,
    size: data.size,
  };
}

export async function obtenerPedidosPorEstado(
  estado: EstadoBackend,
  page = 0,
  size = 20
): Promise<Pedido[]> {
  const pagina = await obtenerPaginaPedidosPorEstado(estado, page, size);
  return pagina.pedidos;
}

export async function obtenerTodosLosPedidosPorEstado(
  estado: EstadoBackend,
  size = 50,
  incluirDetalles = true
): Promise<{ pedidos: Pedido[]; totalElements: number }> {
  const primeraPagina = await obtenerPaginaPedidosPorEstado(estado, 0, size, incluirDetalles);

  if (primeraPagina.totalPages <= 1) {
    return {
      pedidos: primeraPagina.pedidos,
      totalElements: primeraPagina.totalElements,
    };
  }

  const paginasRestantes = await Promise.all(
    Array.from({ length: primeraPagina.totalPages - 1 }, (_, index) =>
      obtenerPaginaPedidosPorEstado(estado, index + 1, size, incluirDetalles)
    )
  );

  return {
    pedidos: [
      ...primeraPagina.pedidos,
      ...paginasRestantes.flatMap((pagina) => pagina.pedidos),
    ],
    totalElements: primeraPagina.totalElements,
  };
}

export async function obtenerPedidosDelDia(): Promise<Pedido[]> {
  const [pendientes, preparados, entregados, cancelados] = await Promise.all([
    obtenerTodosLosPedidosPorEstado("PENDIENTE"),
    obtenerTodosLosPedidosPorEstado("PREPARADO"),
    obtenerTodosLosPedidosPorEstado("ENTREGADO"),
    obtenerTodosLosPedidosPorEstado("CANCELADO"),
  ]);

  return [
    ...pendientes.pedidos,
    ...preparados.pedidos,
    ...entregados.pedidos,
    ...cancelados.pedidos,
  ];
}

export type AgendaQuery = { page: number; size: number; cliente: string };
export type AgendaTotals = Record<string, { orders: number; units: number }>;

export async function obtenerPedidosProgramadosApi(
  fecha: string,
  { page, size, cliente }: AgendaQuery
) {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (fecha) params.set("fecha", fecha);
  if (cliente) params.set("cliente", cliente);
  type AgendaPage = PageResponse<PedidoResponseDTO> & { totalsByDate: AgendaTotals };
  const data = await procesar<AgendaPage | PedidoResponseDTO[]>(
    await apiFetch(`${API_URL}/api/v2/pedido/programados?${params}`),
    "No se pudieron cargar los pedidos programados."
  );
  // Durante la actualización, el backend anterior todavía responde con una lista.
  if (Array.isArray(data)) {
    const matches = data.filter(p => p.cliente.toLowerCase().includes(cliente.toLowerCase()));
    const totalsByDate: AgendaTotals = {};
    for (const p of matches) {
      const date = p.fechaEntrega ?? "Sin fecha";
      const day = totalsByDate[date] ??= { orders: 0, units: 0 };
      day.orders++;
      day.units += p.detalles?.reduce((n, item) => n + item.cantidad, 0) ?? 0;
    }
    return {
      pedidos: matches.slice(page * size, (page + 1) * size).map(mapPedido),
      totalElements: matches.length, totalPages: Math.ceil(matches.length / size), totalsByDate,
    };
  }
  return {
    pedidos: data.content.map(mapPedido), totalElements: data.totalElements,
    totalPages: data.totalPages, totalsByDate: data.totalsByDate,
  };
}

export async function obtenerResumenPedidosProgramadosApi(): Promise<ScheduledOrdersSummary> {
  return procesar<ScheduledOrdersSummary>(
    await apiFetch(`${API_URL}/api/v2/pedido/programados/resumen`),
    "No se pudo cargar el resumen de pedidos programados."
  );
}

export async function obtenerStockComprometidoApi(): Promise<CommittedStock[]> {
  return procesar<CommittedStock[]>(
    await apiFetch(`${API_URL}/api/v2/pedido/programados/stock-comprometido`),
    "No se pudo cargar el stock comprometido."
  );
}

export async function actualizarEstadoPedidoApi(
  idPedido: number,
  nuevoEstado: EstadoBackend
): Promise<boolean> {
  const response = await apiFetch(
    `${API_URL}/api/v2/pedido/actualizar-estado/${idPedido}/${nuevoEstado}`,
    {
      method: "PUT",
    }
  );

  if (!response.ok) {
    throw await crearApiError(response, "No se pudo actualizar el estado del pedido.");
  }

  return await response.json();
}

export async function crearPedidoApi(
  pedido: PedidoRequestDTO
): Promise<Pedido> {
  const response = await apiFetch(`${API_URL}/api/v2/pedido/crear`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(pedido),
  });

  if (!response.ok) {
    throw await crearApiError(response, "No se pudo crear el pedido.");
  }

  const data: PedidoResponseDTO = await response.json();

  return mapPedido(data);
}

export async function actualizarPedidoApi(
  idPedido: number,
  pedido: PedidoRequestDTO
): Promise<void> {
  const response = await apiFetch(
    `${API_URL}/api/v2/pedido/actualizar/${idPedido}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(pedido),
    }
  );

  if (!response.ok) {
    throw await crearApiError(response, "No se pudo actualizar el pedido.");
  }
}

export async function actualizarEstadoPagoPedidoApi(
  idPedido: number,
  pagado: boolean
): Promise<void> {
  const response = await apiFetch(`${API_URL}/api/v2/pedido/${idPedido}/pago`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pagado }),
  });

  if (!response.ok) {
    throw await crearApiError(response, "No se pudo actualizar el estado de pago.");
  }
}

export async function actualizarEtaDeliveryApi(
  idPedido: number,
  minutos: number | null
): Promise<void> {
  const response = await apiFetch(`${API_URL}/api/v2/pedido/${idPedido}/eta-delivery`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ minutos }),
  });

  if (!response.ok) {
    throw await crearApiError(response, "No se pudo actualizar el tiempo estimado del delivery.");
  }
}

export async function obtenerDetallePedidoApi(
  idPedido: number
): Promise<Pedido["items"]> {
  const response = await apiFetch(`${API_URL}/api/v2/pedido/detalle/${idPedido}`);

  if (!response.ok) {
    throw new Error(
      `Error al obtener detalle del pedido. Status: ${response.status}`
    );
  }

  const data: PedidoDetalleResponseDTO[] = await response.json();

  return data.map((item) => ({
    idVariedad: Number(item.idVariedad),
    nombre: item.nombreVariedad,
    cantidad: Number(item.cantidad ?? 0),
    subtotal: Number(item.subtotal ?? 0),
  }));
}

export async function obtenerPedidosPendientesNotificacion(): Promise<
  PedidoNotificacionDTO[]
> {
  const data = await obtenerTodosLosPedidosPorEstado("PENDIENTE", 50, false);

  return data.pedidos.map((pedido) => ({
	    idPedido: pedido.id,
	    cliente: pedido.cliente,
	    horaEntrega: pedido.horario,
	    total: Number(pedido.total ?? 0),
  }));
}

export async function actualizarTipoPagoPedidoApi(
  idPedido: number,
  nuevoPago: TipoPagoBackend,
  montos?: { montoEfectivo: number; montoTransferencia: number }
): Promise<boolean> {
  const response = await apiFetch(
    `${API_URL}/api/v2/pedido/actualizar-pago/${idPedido}/${nuevoPago}`,
    {
      method: "PUT",
      headers: montos ? { "Content-Type": "application/json" } : undefined,
      body: montos ? JSON.stringify(montos) : undefined,
    }
  );

  if (!response.ok) {
    throw new Error(
      `Error al actualizar el pago del pedido. Status: ${response.status}`
    );
  }

  return await response.json();
}
