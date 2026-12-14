import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, CalendarClock, Eye, GripVertical, Pencil, Printer, Trash2 } from "lucide-react";
import type { Pedido } from "../types/pedido";
import PaymentStatusBadge from "./PaymentStatusBadge";
import "../styles/pedidosKanban.css";

type Estado = Pedido["estado"];
const columns: { state: Estado; name: string }[] = [
  { state: "Pendiente", name: "Pendientes" }, { state: "Preparado", name: "Preparados" },
  { state: "Entregado", name: "Entregados" }, { state: "Cancelado", name: "Cancelados" },
];
const nextState: Partial<Record<Estado, Estado>> = { Pendiente: "Preparado", Preparado: "Entregado" };
type Props = {
  pedidos: Pedido[];
  loading: boolean;
  error: string;
  busyOrders: ReadonlySet<number>;
  updatingPaymentId?: number | null;
  printingId: number | null;
  editingId?: number | null;
  onRetry: () => void;
  onLoadDetail: (id: number) => Promise<Pedido["items"]>;
  onOpen: (p: Pedido) => void;
  onPrint: (p: Pedido) => void;
  onEdit: (p: Pedido) => void;
  onAdvance: (p: Pedido) => void;
  onCancel: (id: number) => void;
  onPayment: (p: Pedido) => void;
  onPaid: (p: Pedido) => void;
  renderHorario: (p: Pedido) => ReactNode;
  formatPrice: (value: number) => string;
};

type Gesture = { pedido: Pedido; pointerId: number; x: number; y: number; started: boolean };

export default function PedidosKanban(props: Props) {
  const { pedidos, loading, error, busyOrders, onLoadDetail } = props;
  const board = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const [dragged, setDragged] = useState<Pedido | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [details, setDetails] = useState(new Map<number, Pedido["items"] | null>());

  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return;
    const main = el.closest("#app-main");
    const viewport = window.visualViewport;
    const compactDesktop = window.matchMedia(
      "(min-width: 1400px) and (max-width: 1600px) and (min-height: 780px) and (max-height: 900px)"
    );
    function onScroll() {
      if (!compactDesktop.matches) measure();
    }
    function measure() {
      if (!el) return;
      const bottom = Math.min(
        (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight),
        main?.getBoundingClientRect().bottom ?? Infinity
      );
      let room = bottom - el.getBoundingClientRect().top - 16;
      if (compactDesktop.matches && main) {
        // Medir desde el inicio del contenido evita que el tablero crezca al hacer scroll.
        room += main.clientHeight * 0.11 - main.scrollTop;
      }
      el.style.setProperty("--kanban-room", room + "px");
    }
    const observer = new ResizeObserver(measure);
    // Changes above the board (wrapped buttons, scheduled alerts) move its top edge.
    for (let node: Element | null = el; node && node !== main; node = node.parentElement) {
      for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) observer.observe(prev);
    }
    if (main) observer.observe(main);
    measure();
    viewport?.addEventListener("resize", measure);
    window.addEventListener("resize", measure);
    main?.addEventListener("scroll", onScroll);
    window.addEventListener("scroll", onScroll);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", measure);
      window.removeEventListener("resize", measure);
      main?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, [loading, error]);

  useEffect(() => {
    if (loading || error) return;
    let current = true;
    async function load() {
      for (let i = 0; i < pedidos.length && current; i += 6) {
        const batch = await Promise.all(pedidos.slice(i, i + 6).map(async p => {
          try { return [p.id, p.items ?? await onLoadDetail(p.id) ?? []] as const; }
          catch { return [p.id, null] as const; }
        }));
        if (current) setDetails(prev => {
          const copy = new Map(prev);
          for (const [id, items] of batch) copy.set(id, items);
          return copy;
        });
      }
    }
    void load();
    return () => { current = false; };
  }, [pedidos, loading, error, onLoadDetail, attempt]);

  useEffect(() => {
    if (!dragged) return;
    let frame: number;
    function draw() {
      const { x, y } = pointer.current;
      if (ghost.current) ghost.current.style.transform = `translate(${x + 12}px, ${y + 10}px)`;
      const el = board.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (y >= rect.top && y <= rect.bottom && x >= rect.left && x <= rect.right) {
          const lane = document.elementFromPoint(x, y)?.closest("[data-kanban-state]");
          const cards = lane?.querySelector<HTMLElement>(".kanban-cards");
          if (cards && el.contains(cards)) {
            const bounds = cards.getBoundingClientRect();
            const edge = Math.min(44, bounds.height / 4);
            if (y < bounds.top + edge) cards.scrollTop -= 8;
            else if (y > bounds.bottom - edge) cards.scrollTop += 8;
          }
          if (x < rect.left + 42) el.scrollLeft -= 9;
          if (x > rect.right - 42) el.scrollLeft += 9;
        }
      }
      frame = requestAnimationFrame(draw);
    }
    function cancel() { gesture.current = null; setDragged(null); }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") cancel();
    }
    draw();
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    window.addEventListener("pointerup", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("pointerup", cancel);
    };
  }, [dragged]);

  function start(event: PointerEvent<HTMLElement>, pedido: Pedido) {
    const target = event.target as HTMLElement;
    if (!event.isPrimary || event.button !== 0 || gesture.current || !nextState[pedido.estado] || busyOrders.has(pedido.id)) return;
    if (target.closest("button") || (event.pointerType !== "mouse" && !target.closest(".kanban-grip"))) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pedido, pointerId: event.pointerId, x: event.clientX, y: event.clientY, started: false };
  }
  function move(event: PointerEvent) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (!drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 5) {
      drag.started = true;
      setDragged(drag.pedido);
    }
  }
  function end(event: PointerEvent, drop: boolean) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    gesture.current = null;
    setDragged(null);
    if (!drop || !drag.started || busyOrders.has(drag.pedido.id)) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-kanban-state]");
    const current = pedidos.find(p => p.id === drag.pedido.id);
    if (target && board.current?.contains(target) && current?.estado === drag.pedido.estado && nextState[current.estado] === target.dataset.kanbanState) {
      props.onAdvance(current);
    }
  }

  if (loading) return <p role="status" className="kanban-message">Cargando tablero…</p>;
  if (error) return <p role="alert" className="kanban-message">{error} <button type="button" onClick={props.onRetry}>Reintentar</button></p>;
  return (
    <div className="orders-kanban" ref={board} aria-label="Tablero de pedidos"
      onPointerMove={move} onPointerUp={e => end(e, true)} onPointerCancel={e => end(e, false)}
      onLostPointerCapture={e => end(e, false)}>
      {columns.map(({ state, name }) => {
        const orders = pedidos.filter(p => p.estado === state);
        const drop = dragged ? nextState[dragged.estado] === state ? "valid" : "invalid" : undefined;
        return <section key={state} className="kanban-lane" data-kanban-state={state} data-drop={drop} aria-label={name}>
          <header className="kanban-heading"><h3>{name}</h3><span>{orders.length}</span></header>
          <div className="kanban-cards">
          {orders.length === 0 && <p className="kanban-empty">Sin pedidos {name.toLowerCase()}.</p>}
          {orders.map(p => {
            const next = nextState[p.estado];
            const items = details.get(p.id);
            const busy = busyOrders.has(p.id);
            return <article key={p.id} className="kanban-card" aria-label={`Pedido ${p.id}`}
              data-dragging={dragged?.id === p.id || undefined} onPointerDown={e => start(e, p)}>
              <header><span className="kanban-id">Pedido #{p.id}</span>
                {p.deliveryToday && <CalendarClock size={14} aria-label="Programado para hoy" />}
                {next && <span className="kanban-grip" title="Arrastrar al siguiente estado"><GripVertical size={17} /></span>}
              </header>
              <h4>{p.cliente || "Sin cliente"}</h4>
              <div className="kanban-meta"><span>{p.tipoVenta}{p.numeroPedidoPedidosYa && ` #${p.numeroPedidoPedidosYa}`}</span>{props.renderHorario(p)}</div>
              <div className="kanban-items">
                {items === null ? <button type="button" onClick={() => setAttempt(n => n + 1)}>Reintentar variedades</button>
                  : !items ? "Cargando variedades…" : !items.length ? "Sin variedades" :
                  items.map((item, i) => <span key={item.idVariedad ?? i}>{item.nombre} <b>×{item.cantidad}</b></span>)}
              </div>
              <div className="kanban-bill"><button type="button" disabled={state === "Cancelado"} onClick={() => props.onPayment(p)} title="Cambiar medio de pago">{p.pago}</button>
                <PaymentStatusBadge pagado={p.pagado} busy={props.updatingPaymentId === p.id} onClick={next ? () => props.onPaid(p) : undefined} />
                <strong>{props.formatPrice(p.total)}</strong></div>
              <div className="kanban-actions">
                <button type="button" title="Ver detalle" aria-label="Ver detalle" onClick={() => props.onOpen(p)}><Eye size={15} /></button>
                <button type="button" title="Imprimir comanda" aria-label="Imprimir comanda" disabled={props.printingId === p.id} onClick={() => props.onPrint(p)}><Printer size={15} /></button>
                {next && <>
                  <button type="button" title="Editar pedido" aria-label="Editar pedido" disabled={busy || props.editingId === p.id} onClick={() => props.onEdit(p)}><Pencil size={15} /></button>
                  <button type="button" title="Cancelar pedido" aria-label="Cancelar pedido" disabled={busy} onClick={() => props.onCancel(p.id)}><Trash2 size={15} /></button>
                  <button type="button" className="kanban-advance" disabled={busy} onClick={() => props.onAdvance(p)}>
                    {busy ? "Actualizando…" : `Marcar ${next.toLowerCase()}`} <ArrowRight size={13} />
                  </button>
                </>}
              </div>
            </article>;
          })}
          </div>
        </section>;
      })}
      {dragged && createPortal(<div ref={ghost} className="kanban-ghost" aria-hidden="true">
        <small>Pedido #{dragged.id}</small><strong>{dragged.cliente || "Sin cliente"}</strong>
        <span>{dragged.tipoVenta} · {props.formatPrice(dragged.total)}</span>
      </div>, document.body)}
    </div>
  );
}