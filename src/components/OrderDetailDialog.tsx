import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Pedido } from "../types/pedido";
import PaymentStatusBadge from "./PaymentStatusBadge";
import "../styles/orderDetailDialog.css";

type Props = {
  pedido: Pedido;
  onLoadDetail: (id: number) => Promise<Pedido["items"]>;
  onClose: () => void;
};

function formatPrice(value: number) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDeliveryDate(value?: string | null) {
  if (!value) return "-";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(year, month - 1, day));
}

export default function OrderDetailDialog({ pedido, onLoadDetail, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Pedido["items"]>(pedido.items);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (pedido.items) return;
    let active = true;
    onLoadDetail(pedido.id).then((detail) => {
      if (active) setItems(detail ?? []);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [pedido, onLoadDetail, attempt]);

  const units = items?.reduce((sum, item) => sum + item.cantidad, 0);

  return (
    <dialog ref={dialog} className="order-detail-dialog" aria-labelledby="order-detail-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <header className="od-heading">
        <div>
          <h2 id="order-detail-title">Pedido #{pedido.id}</h2>
          <p>{pedido.cliente || "Sin cliente"}</p>
        </div>
        <span className="od-status">{pedido.estado}</span>
        <button type="button" className="od-close" autoFocus onClick={onClose} aria-label="Cerrar detalle"><X size={18} /></button>
      </header>
      <div className="od-body">
        <section aria-labelledby="od-varieties">
          <div className="od-section-heading">
            <h3 id="od-varieties">Variedades</h3>
            {units !== undefined && <span>{units} {units === 1 ? "empanada" : "empanadas"}</span>}
          </div>
          {error ? <p role="alert">No se pudieron cargar las variedades. <button type="button" onClick={() => { setError(false); setAttempt(n => n + 1); }}>Reintentar</button></p>
            : !items ? <p role="status">Cargando variedades…</p>
            : !items.length ? <p>Sin variedades cargadas.</p>
            : <dl className="od-varieties">{items.map((item, index) => (
                <div key={item.idVariedad ?? index}><dt>{item.nombre}</dt><dd>{item.cantidad} <small>u.</small></dd></div>
              ))}</dl>}
        </section>
        <dl className="od-facts">
          <div><dt>Canal de venta</dt><dd>{pedido.tipoVenta}</dd></div>
          <div><dt>Horario</dt><dd>{pedido.horario && pedido.horario !== "-" ? pedido.horario : "Sin horario"}</dd></div>
          {pedido.fechaEntrega && <>
            <div><dt>Fecha de entrega</dt><dd>{formatDeliveryDate(pedido.fechaEntrega)}</dd></div>
            <div><dt>Stock</dt><dd>{pedido.stockDiscounted ? "Descontado" : "Reservado"}</dd></div>
          </>}
          <div><dt>Medio de pago</dt><dd>{pedido.pago}</dd></div>
          <div><dt>Estado de pago</dt><dd><PaymentStatusBadge pagado={pedido.pagado} /></dd></div>
        </dl>
      </div>
      <footer className="od-total"><span>Total del pedido</span><strong>{formatPrice(pedido.total)}</strong></footer>
    </dialog>
  );
}