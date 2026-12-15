import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  Eye,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";

import type { Pedido } from "../types/pedido";
import OrderDetailDialog from "./OrderDetailDialog";
import PaymentStatusBadge from "./PaymentStatusBadge";
import type { AgendaQuery, AgendaTotals, ScheduledOrdersSummary } from "../services/pedidosApi";

import "../styles/scheduledOrders.css";

type ScheduledOrdersViewProps = {
  pedidos: Pedido[];
  summary: ScheduledOrdersSummary;
  loading: boolean;
  error: string;
  selectedDate: string;
  onDateChange: (date: string) => void;
  query: AgendaQuery;
  pagination: { totalElements: number; totalPages: number; totalsByDate: AgendaTotals };
  setQuery: (next: AgendaQuery) => void;
  search: string;
  onSearch: (value: string) => void;
  onEdit: (pedido: Pedido) => void | Promise<void>;
  onCancel: (idPedido: number) => void;
  onChangePaymentStatus: (pedido: Pedido) => void;
  updatingPaymentId?: number | null;
  onLoadDetail: (idPedido: number) => Promise<Pedido["items"]>;
};

function parseDateOnly(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function localDateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function groupLabel(value: string) {
  const date = parseDateOnly(value);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const prefix = localDateValue(tomorrow) === value ? "Mañana · " : "";
  const formatted = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return `${prefix}${formatted}`;
}

function money(value: number) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(value);
}

function unitsLabel(count: number) {
  return `${count.toLocaleString("es-AR")} ${count === 1 ? "empanada" : "empanadas"}`;
}

function totalUnits(pedido: Pedido) {
  return (pedido.items ?? []).reduce((total, item) => total + item.cantidad, 0);
}

export default function ScheduledOrdersView({
  pedidos,
  summary,
  loading,
  error,
  selectedDate,
  onDateChange,
  query, pagination, setQuery, search, onSearch,
  onEdit,
  onCancel,
  onChangePaymentStatus,
  updatingPaymentId = null,
  onLoadDetail,
}: ScheduledOrdersViewProps) {
  const toolbar = useRef<HTMLElement>(null);
  const { page, size } = query;
  const { totalElements, totalPages, totalsByDate } = pagination;
  const firstPage = Math.max(0, Math.min(page - 2, totalPages - 5));
  function goToPage(next: number) {
    if (next === page) return;
    toolbar.current?.scrollIntoView({ block: "start" });
    setQuery({ ...query, page: next });
  }
  const [selectedPedido, setSelectedPedido] = useState<Pedido | null>(null);

  const groups = useMemo(() => {
    return pedidos.reduce<Record<string, Pedido[]>>((result, pedido) => {
      const date = pedido.fechaEntrega ?? "Sin fecha";
      (result[date] ??= []).push(pedido);
      return result;
    }, {});
  }, [pedidos]);


  return (
    <div className="scheduled-view">
      <section className="scheduled-summary">
        <header>
          <span><CalendarClock size={20} /></span>
          <div>
            <small>Pedidos programados</small>
            <h3>{summary.totalPedidosProgramados} próximos pedidos</h3>
            <p>Encargos registrados para los próximos días.</p>
          </div>
        </header>
        <div>
          <article><small>Para hoy</small><strong>{summary.pedidosParaHoy}</strong></article>
          <article><small>Para mañana</small><strong>{summary.pedidosParaManana}</strong></article>
          <article><small>Empanadas comprometidas</small><strong>{summary.totalUnidadesComprometidas}</strong></article>
        </div>
      </section>

      <section className="scheduled-toolbar" ref={toolbar}>
        <label>
          <Search size={16} />
          <input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Buscar por cliente..."
          />
        </label>
        <div>
          <CalendarDays size={16} />
          <input
            type="date"
            value={selectedDate}
            onChange={(event) => onDateChange(event.target.value)}
            aria-label="Filtrar programados por fecha"
          />
          {selectedDate && <button type="button" onClick={() => onDateChange("")}>Limpiar</button>}
        </div>
      </section>

      <div className="agenda-range">
        <label>Por página
          <select value={size} onChange={event => setQuery({ ...query, page: 0, size: Number(event.target.value) })}>
            {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <span aria-live="polite">
          {!loading && !error && totalElements > 0 &&
            `Mostrando ${page * size + 1}–${page * size + pedidos.length} de ${totalElements} pedidos`}
        </span>
      </div>

      {error && <div className="scheduled-error"><AlertTriangle size={17} />{error}</div>}

      {loading ? (
        <div className="scheduled-loading">Cargando pedidos programados…</div>
      ) : Object.keys(groups).length ? (
        <div className="scheduled-groups">
          {Object.entries(groups).map(([date, dateOrders], groupIndex) => (
            <section className="scheduled-group" key={date} style={{ animationDelay: `${groupIndex * 0.05}s` }}>
              <div className="scheduled-group__head">
                <header>
                  <span>{date === "Sin fecha" ? date : groupLabel(date)}</span>
                  <strong>
                    {totalsByDate[date] && <>
                      {totalsByDate[date].orders} {totalsByDate[date].orders === 1 ? "pedido" : "pedidos"}
                      {" · "}{unitsLabel(totalsByDate[date].units)}
                    </>}
                  </strong>
                </header>
                <div className="scheduled-columns" aria-hidden="true">
                  <span>Horario</span><span>Cliente</span><span>Pedido</span>
                  <span>Variedades</span><span>Unidades</span><span>Total</span>
                  <span>Pago</span><span>Estado</span><span>Acciones</span>
                </div>
              </div>
              <div className="scheduled-list">
                {dateOrders.map((pedido, index) => {
                  const hourChange = index > 0 &&
                    pedido.horario.slice(0, 2) !== dateOrders[index - 1].horario.slice(0, 2);
                  const varieties = pedido.items?.map(item => `${item.nombre} ×${item.cantidad}`).join(" · ");
                  const units = totalUnits(pedido);
                  return (
                    <article className={`scheduled-order${hourChange ? " scheduled-order--hour" : ""}`} key={pedido.id}>
                      <strong className="scheduled-order__time">
                        {pedido.horario === "-" ? "Sin hora" : pedido.horario.slice(0, 5)}
                      </strong>
                      <div className="scheduled-order__client">
                        <strong title={pedido.cliente}>{pedido.cliente || "Sin cliente"}</strong>
                        <small>{pedido.tipoVenta}</small>
                      </div>
                      <span className="scheduled-order__number">#{pedido.id}</span>
                      <span className="scheduled-order__varieties" title={varieties}>
                        {varieties || "Ver detalle"}
                      </span>
                      <strong className="scheduled-order__units" title={varieties ? unitsLabel(units) : undefined}>
                        {varieties ? units : "—"}<span> unid.</span>
                      </strong>
                      <strong className="scheduled-order__total">{money(pedido.total)}</strong>
                      <div className="scheduled-order__payment">
                        <PaymentStatusBadge
                          pagado={pedido.pagado}
                          onClick={pedido.estado === "Entregado" || pedido.estado === "Cancelado" ? undefined : () => onChangePaymentStatus(pedido)}
                          busy={updatingPaymentId === pedido.id}
                        />
                      </div>
                      <div className="scheduled-order__status">
                        <span>{pedido.estado}</span>
                        <small>{pedido.stockDiscounted ? "Stock descontado" : "Stock reservado"}</small>
                      </div>
                      <div className="scheduled-order__actions">
                        <button type="button" onClick={() => setSelectedPedido(pedido)} aria-label={`Ver pedido ${pedido.id}`}><Eye size={15} /></button>
                        <button type="button" onClick={() => void onEdit(pedido)} aria-label={`Editar pedido ${pedido.id}`}><Pencil size={15} /></button>
                        <button type="button" className="danger" onClick={() => onCancel(pedido.id)} aria-label={`Cancelar pedido ${pedido.id}`}><Trash2 size={15} /></button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="scheduled-empty" hidden={!!error}>
          <span><CalendarClock size={28} /></span>
          <h3>{query.cliente || selectedDate ? "No hay coincidencias." : "No hay pedidos programados."}</h3>
          <p>{query.cliente || selectedDate ? "Probá con otro cliente o fecha." : "Los pedidos para fechas futuras aparecerán acá."}</p>
        </section>
      )}

      {!loading && totalPages > 1 && pedidos.length > 0 && (
        <nav className="agenda-pagination" aria-label="Páginas de pedidos programados">
          <button type="button" disabled={page === 0} onClick={() => goToPage(page - 1)} aria-label="Página anterior">‹</button>
          {Array.from({ length: Math.min(5, totalPages) }, (_, i) => firstPage + i).map(n => (
            <button type="button" key={n} aria-current={page === n ? "page" : undefined}
              onClick={() => goToPage(n)}>{n + 1}</button>
          ))}
          <button type="button" disabled={page + 1 >= totalPages} onClick={() => goToPage(page + 1)} aria-label="Página siguiente">›</button>
        </nav>
      )}

      {selectedPedido && <OrderDetailDialog
        key={selectedPedido.id}
        pedido={selectedPedido}
        onLoadDetail={onLoadDetail}
        onClose={() => setSelectedPedido(null)}
      />}
    </div>
  );
}
