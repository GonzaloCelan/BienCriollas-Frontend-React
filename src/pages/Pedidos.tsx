import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalendarClock } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { gooeyToast } from "goey-toast";
import { TOAST_RAPIDO_TIMING } from "../config/toast";

import ProduccionPendiente from "../components/ProduccionPendiente";
import TableroPedidos from "../components/TableroPedidos";
import NewOrderDrawer from "../components/NewOrderDrawer";
import ScheduledOrdersView from "../components/ScheduledOrdersView";
import AppButton from "../components/AppButton";
import AppConfirmDialog from "../components/AppConfirmDialog";

import type { Pedido } from "../types/pedido";

import {
  actualizarEstadoPedidoApi,
  actualizarEstadoPagoPedidoApi,
  actualizarEtaDeliveryApi,
  actualizarTipoPagoPedidoApi,
  obtenerPedidosProgramadosApi,
  obtenerResumenPedidosProgramadosApi,
  obtenerTodosLosPedidosPorEstado,
  obtenerDetallePedidoApi,
  type EstadoBackend,
  type TipoPagoBackend,
  type ScheduledOrdersSummary,
  type AgendaQuery,
  type AgendaTotals,
} from "../services/pedidosApi";
import { ApiError } from "../services/httpClient";
import {
  usePedidosRealtime,
  type PedidoEvento,
} from "../hooks/usePedidosRealtime";

import "../styles/pedidos.css";
import "../styles/newOrderDrawer.css";
import "../styles/appButton.css";

type OrdersView = "TODAY" | "SCHEDULED";

const EMPTY_SCHEDULED_SUMMARY: ScheduledOrdersSummary = {
  totalPedidosProgramados: 0,
  pedidosParaHoy: 0,
  pedidosParaManana: 0,
  totalUnidadesComprometidas: 0,
};

function getFechaPedidosDelDia() {
  const fecha = new Date();

  const diaSemana = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
  }).format(fecha);

  const dia = new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
  }).format(fecha);

  const mes = new Intl.DateTimeFormat("es-AR", {
    month: "long",
  }).format(fecha);

  const año = new Intl.DateTimeFormat("es-AR", {
    year: "numeric",
  }).format(fecha);

  return `${diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1)} ${dia} de ${
      mes.charAt(0).toUpperCase() + mes.slice(1)
  } de ${año}`;
}

function getEstadoBackendSiguiente(estado: Pedido["estado"]): EstadoBackend {
  if (estado === "Pendiente") return "PREPARADO";
  if (estado === "Preparado") return "ENTREGADO";
  return "ENTREGADO";
}

function getEstadoFrontendSiguiente(estado: Pedido["estado"]): Pedido["estado"] {
  if (estado === "Pendiente") return "Preparado";
  if (estado === "Preparado") return "Entregado";
  return "Entregado";
}

function getNuevoPagoBackend(pagoActual: string): TipoPagoBackend {
  const value = pagoActual.toLowerCase();

  if (value.includes("transfer")) {
    return "EFECTIVO";
  }

  return "TRANSFERENCIA";
}

function getPagoFrontend(pagoBackend: TipoPagoBackend) {
  if (pagoBackend === "TRANSFERENCIA") return "Transferencia";
  if (pagoBackend === "COMBINADO") return "Combinado";
  return "Efectivo";
}

function formatScheduledDelivery(dateValue: string, timeValue: string) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const label = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return `${label.charAt(0).toUpperCase() + label.slice(1)} · ${timeValue.slice(0, 5)}`;
}

const dailyStates: EstadoBackend[] = ["PENDIENTE", "PREPARADO", "ENTREGADO", "CANCELADO"];
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

function Pedidos() {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [view, setView] = useState<OrdersView>("TODAY");
  const moving = useRef(new Set<number>());
  const [busyOrders, setBusyOrders] = useState<ReadonlySet<number>>(new Set());
  const [scheduledOrders, setScheduledOrders] = useState<Pedido[]>([]);
  const [scheduledSummary, setScheduledSummary] = useState<ScheduledOrdersSummary>(EMPTY_SCHEDULED_SUMMARY);
  const [query, setQuery] = useState<AgendaQuery>({ page: 0, size: 20, cliente: "" });
  const [search, setSearch] = useState("");
  useEffect(() => {
    const cliente = search.trim();
    if (cliente === query.cliente) return;
    const timer = window.setTimeout(() => {
      setQuery(prev => ({ ...prev, cliente, page: 0 }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, query.cliente]);
  const [pagination, setPagination] = useState({
    totalElements: 0, totalPages: 0, totalsByDate: {} as AgendaTotals,
  });
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledLoading, setScheduledLoading] = useState(true);
  const [scheduledError, setScheduledError] = useState("");
  const [updatingPaymentId, setUpdatingPaymentId] = useState<number | null>(null);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newOrderMode, setNewOrderMode] = useState<"IMMEDIATE" | "SCHEDULED">("IMMEDIATE");
  const [pedidoEditando, setPedidoEditando] = useState<Pedido | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [pedidoACancelar, setPedidoACancelar] = useState<Pedido | null>(null);
  const [cancelandoPedido, setCancelandoPedido] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const detalles = useRef(new Map<number, ReturnType<typeof obtenerDetallePedidoApi>>());
  const versionLista = useRef(0);

  const cargarDetallePedido = useCallback((idPedido: number) => {
    const cache = detalles.current;
    const previo = cache.get(idPedido);
    if (previo) return previo;
    const carga = obtenerDetallePedidoApi(idPedido).catch((error: unknown) => {
      if (cache.get(idPedido) === carga) cache.delete(idPedido);
      throw error;
    });
    cache.set(idPedido, carga);
    return carga;
  }, []);

  const agenda = useRef({ view, scheduledDate, query });
  const versionAgenda = useRef(0);
  useLayoutEffect(() => {
    if (view !== agenda.current.view) versionLista.current++;
    agenda.current = { view, scheduledDate, query };
    versionAgenda.current++;
  }, [view, scheduledDate, query]);

  const cargarPedidosProgramados = useCallback(async (silencioso = false) => {
    const version = ++versionAgenda.current;
    const { view: vista, scheduledDate: fecha } = agenda.current;
    const mostrarAgenda = vista === "SCHEDULED";
    try {
      if (mostrarAgenda && !silencioso) setScheduledLoading(true);
      setScheduledError("");
      // Las alertas del día solo necesitan el resumen.
      const [summary, orders] = await Promise.all([
        obtenerResumenPedidosProgramadosApi(),
        mostrarAgenda ? obtenerPedidosProgramadosApi(fecha, agenda.current.query) : null,
      ]);
      if (version !== versionAgenda.current) return;
      setScheduledSummary(summary);
      if (orders) {
        const { pedidos: rows, ...meta } = orders;
        const lastPage = Math.max(0, meta.totalPages - 1);
        if (agenda.current.query.page > lastPage) {
          setQuery(prev => ({ ...prev, page: lastPage }));
          return;
        }
        setScheduledOrders(rows);
        setPagination(meta);
      }

    } catch (scheduledLoadError) {
      if (version !== versionAgenda.current) return;
      if (!silencioso) setScheduledOrders([]);
      console.error(scheduledLoadError);
      setScheduledError(
        scheduledLoadError instanceof Error
          ? scheduledLoadError.message
          : "No se pudieron cargar los pedidos programados."
      );
    } finally {
      if (version === versionAgenda.current) setScheduledLoading(false);
    }
  }, []);

  const cargarTablero = useCallback(async (silencioso = false) => {
    if (agenda.current.view !== "TODAY") return;
    const version = ++versionLista.current;
    try {
      if (!silencioso) setLoading(true);
      setError("");

      const pages = await Promise.all(
        dailyStates.map(state => obtenerTodosLosPedidosPorEstado(state, 50))
      );
      if (version !== versionLista.current) return;
      const unique = new Map<number, Pedido>();
      const today = dayFormat.format(new Date());
      for (const page of pages) {
        for (const pedido of page.pedidos) {
          if (pedido.fechaEntrega && pedido.fechaEntrega > today) continue;
          unique.set(pedido.id, pedido);
        }
      }
      setPedidos([...unique.values()]);
    } catch (error) {
      console.error(error);
      if (version === versionLista.current) setError("No se pudieron cargar los pedidos.");
    } finally {
      if (version === versionLista.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (view !== "TODAY") return;
    const task = window.setTimeout(() => void cargarTablero(), 0);
    return () => window.clearTimeout(task);
  }, [view, cargarTablero]);

  useEffect(() => {
    const task = window.setTimeout(
      () => void cargarPedidosProgramados(),
      0
    );
    return () => window.clearTimeout(task);
  }, [scheduledDate, query, view, cargarPedidosProgramados]);

  useEffect(() => {
    function refreshOnFocus() {
      detalles.current.clear();
      void Promise.all([
        cargarTablero(true),
        cargarPedidosProgramados(true),
      ]);
    }
    window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
  }, [cargarTablero, cargarPedidosProgramados]);

  async function avanzarEstadoPedido(pedido: Pedido) {
    if (pedido.estado === "Entregado" || pedido.estado === "Cancelado") return;

    if (moving.current.has(pedido.id)) return;
    moving.current.add(pedido.id);
    setBusyOrders(new Set(moving.current));
    const nuevoEstadoBackend = getEstadoBackendSiguiente(pedido.estado);
    const nuevoEstadoFrontend = getEstadoFrontendSiguiente(pedido.estado);

    try {
      const updated = await actualizarEstadoPedidoApi(pedido.id, nuevoEstadoBackend);
      if (!updated) throw new Error("El servidor no confirmó el cambio de estado.");

      setPedidos(prev => prev.map(item => item.id === pedido.id && item.estado === pedido.estado
        ? { ...item, estado: nuevoEstadoFrontend } : item));

      gooeyToast.success("Estado actualizado", {
        description: `Pedido #${pedido.id} pasó a ${nuevoEstadoFrontend}.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
      await Promise.all([
        cargarTablero(true),
        cargarPedidosProgramados(true),
      ]);
    } catch (error) {
      console.error(error);
      gooeyToast.error("No se pudo cambiar el estado", {
        description:
            error instanceof Error
                ? error.message
                : `El pedido #${pedido.id} no fue modificado.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } finally {
      moving.current.delete(pedido.id);
      setBusyOrders(new Set(moving.current));
    }
  }

  async function cambiarTipoPagoPedido(pedido: Pedido) {
    if (pedido.estado === "Cancelado") return;

    const nuevoPagoBackend = getNuevoPagoBackend(pedido.pago);
    const nuevoPagoFrontend = getPagoFrontend(nuevoPagoBackend);

    try {
      await actualizarTipoPagoPedidoApi(pedido.id, nuevoPagoBackend);

      setPedidos((prev) =>
          prev.map((item) =>
              item.id === pedido.id
                  ? {
                    ...item,
                    pago: nuevoPagoFrontend,
                  }
                  : item
          )
      );

      gooeyToast.success("Medio de pago actualizado", {
        description: `Pedido #${pedido.id}: ${nuevoPagoFrontend}.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } catch (error) {
      console.error(error);
      gooeyToast.error("No se pudo cambiar el pago", {
        description: `El pedido #${pedido.id} mantiene su medio de pago anterior.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    }
  }

  async function cambiarEstadoPagoPedido(pedido: Pedido) {
    if (updatingPaymentId !== null || pedido.estado === "Cancelado" || pedido.estado === "Entregado") return;

    try {
      setUpdatingPaymentId(pedido.id);
      await actualizarEstadoPagoPedidoApi(pedido.id, !pedido.pagado);
      await Promise.all([
        cargarTablero(true),
        cargarPedidosProgramados(true),
      ]);
      gooeyToast.success("Estado de pago actualizado", {
        description: `Pedido #${pedido.id}: ${pedido.pagado ? "por cobrar" : "pagado"}.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } catch (error) {
      console.error(error);
      if (error instanceof ApiError && error.status === 409) {
        await Promise.all([
          cargarTablero(true),
          cargarPedidosProgramados(true),
        ]);
      }
      gooeyToast.error("No se pudo actualizar el estado de pago", {
        description: error instanceof Error ? error.message : "El pedido mantiene su estado de pago anterior.",
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } finally {
      setUpdatingPaymentId(null);
    }
  }

  async function cambiarEtaPedido(pedido: Pedido, minutes: number | null) {
    await actualizarEtaDeliveryApi(pedido.id, minutes);
    await Promise.all([
      cargarTablero(true),
      cargarPedidosProgramados(true),
    ]);
    gooeyToast.success(minutes === null ? "ETA quitado" : "ETA actualizado", {
      description: minutes === null
          ? `El pedido #${pedido.id} quedó sin tiempo estimado.`
          : `El pedido #${pedido.id} tiene un nuevo tiempo estimado de ${minutes} min.`,
      timing: TOAST_RAPIDO_TIMING,
      showTimestamp: false,
    });
  }

  function abrirConfirmacionCancelacion(idPedido: number) {
    const pedido = [...pedidos, ...scheduledOrders].find(
        (item) => item.id === idPedido
    );

    if (!pedido) {
      gooeyToast.error("Pedido no encontrado", {
        description: "Actualizá la lista e intentá nuevamente.",
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
      return;
    }

    setPedidoACancelar(pedido);
  }

  async function confirmarCancelacionPedido() {
    if (!pedidoACancelar) return;

    try {
      setCancelandoPedido(true);

      await actualizarEstadoPedidoApi(pedidoACancelar.id, "CANCELADO");

      setPedidos((prev) =>
          prev.filter((pedido) => pedido.id !== pedidoACancelar.id)
      );
      setScheduledOrders((prev) =>
          prev.filter((pedido) => pedido.id !== pedidoACancelar.id)
      );

      const pedidoCanceladoId = pedidoACancelar.id;
      setPedidoACancelar(null);
      await Promise.all([
        cargarTablero(true),
        cargarPedidosProgramados(true),
      ]);

      gooeyToast.success("Pedido cancelado", {
        description: `El pedido #${pedidoCanceladoId} fue cancelado correctamente.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } catch (error) {
      console.error(error);
      gooeyToast.error("No se pudo cancelar el pedido", {
        description:
            error instanceof Error
                ? error.message
                : `El pedido #${pedidoACancelar.id} continúa en su estado anterior.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } finally {
      setCancelandoPedido(false);
    }
  }

  function cerrarNuevoPedido() {
    setNewOrderOpen(false);
    setPedidoEditando(null);
  }

  function abrirNuevoPedidoManual() {
    setPedidoEditando(null);
    setNewOrderMode("IMMEDIATE");
    setNewOrderOpen(true);
  }

  function abrirProgramarPedido() {
    setPedidoEditando(null);
    setNewOrderMode("SCHEDULED");
    setNewOrderOpen(true);
  }

  async function abrirEditorPedido(pedido: Pedido) {
    if (editingId !== null) return;

    try {
      setEditingId(pedido.id);
      const detalles = await obtenerDetallePedidoApi(pedido.id);

      setPedidoEditando({
        ...pedido,
        items: detalles ?? [],
      });
      setNewOrderMode(pedido.fechaEntrega ? "SCHEDULED" : "IMMEDIATE");
      setNewOrderOpen(true);
    } catch (error) {
      console.error(error);
      gooeyToast.error("No se pudo abrir el pedido", {
        description: `No se pudieron cargar los datos del pedido #${pedido.id}.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } finally {
      setEditingId(null);
    }
  }

  usePedidosRealtime((evento: PedidoEvento) => {
    if (evento.tipo === "ACTUALIZADO" || evento.tipo === "CANCELADO" || evento.tipo === "CREADO") {
      detalles.current.delete(evento.idPedido);

    }
    console.info("Pedido actualizado en tiempo real:", evento);

    void Promise.all([
      cargarTablero(true),
      cargarPedidosProgramados(true),
    ]);
  });

  async function handlePedidoCreado(pedido: Pedido, totalUnidades: number) {
    const programado = Boolean(pedido.fechaEntrega || pedido.scheduled);
    const cambiaAgenda = programado ? view !== "SCHEDULED" || scheduledDate !== "" || query.page !== 0 || !!query.cliente : view !== "TODAY";
    if (programado) {
      setView("SCHEDULED");
      setScheduledDate("");
      setSearch("");
      setQuery(prev => prev.page || prev.cliente ? { ...prev, cliente: "", page: 0 } : prev);
    } else {
      setView("TODAY");
    }

    await Promise.all([
      cargarTablero(true),
      // Al cambiar de pestaña o fecha ya se actualiza desde el efecto.
      cambiaAgenda ? undefined : cargarPedidosProgramados(true),
    ]);

    gooeyToast.success(programado ? "Pedido programado correctamente" : "Pedido creado", {
      description:
          programado && pedido.fechaEntrega
              ? `${formatScheduledDelivery(pedido.fechaEntrega, pedido.horario)} · ${pedido.cliente} · ${totalUnidades} empanadas`
              : "El pedido fue registrado correctamente.",
      timing: TOAST_RAPIDO_TIMING,
      showProgress: true,
      showTimestamp: false,
      preset: "bouncy",
    });
  }

  async function handlePedidoActualizado() {
    if (pedidoEditando) detalles.current.delete(pedidoEditando.id);
    await Promise.all([
      cargarTablero(true),
      cargarPedidosProgramados(true),
    ]);

    gooeyToast.success("Pedido actualizado", {
      description: "Los cambios se guardaron correctamente.",
      timing: TOAST_RAPIDO_TIMING,
      showTimestamp: false,
    });
  }

  const fechaPedidos = getFechaPedidosDelDia();
  const orderActions = (
      <div className="orders-hero__actions">
        <AppButton
            className="orders-new-button"
            variant="primary"
            size="md"
            onClick={abrirNuevoPedidoManual}
        >
          Nuevo pedido
        </AppButton>
        <AppButton
            className="orders-schedule-button"
            variant="secondary"
            size="md"
            icon={<CalendarClock size={17} />}
            onClick={abrirProgramarPedido}
        >
          Programar pedido
        </AppButton>
      </div>
  );
  const scheduledOrderAction = (
      <div className="orders-hero__actions">
        <AppButton
            className="orders-schedule-button"
            variant="secondary"
            size="md"
            icon={<CalendarClock size={17} />}
            onClick={abrirProgramarPedido}
        >
          Programar pedido
        </AppButton>
      </div>
  );

  return (
      <section className="orders-page">
        <div className="orders-mobile-heading">
          <div>
            <span>Bien Criollas</span>
            <h1>{view === "TODAY" ? "Pedidos de hoy" : "Programados"}</h1>
          </div>
        </div>

        <div className="orders-hero">
          <div className="orders-hero-text">
            <p className="orders-eyebrow">
              {view === "TODAY" ? "Pedidos del día" : "Agenda de pedidos"}
            </p>
            <h2>{view === "TODAY" ? fechaPedidos : "Próximas entregas"}</h2>
            <span>
            {view === "TODAY"
                ? "Estás registrando pedidos para esta fecha."
                : "Todo lo que fue encargado para los próximos días."}
          </span>
          </div>
        </div>

        <div className="orders-navigation-row">
          <nav className="orders-view-tabs" aria-label="Vista de pedidos">
            <button type="button" aria-current={view === "TODAY" ? "page" : undefined} className={view === "TODAY" ? "is-active" : ""} onClick={() => setView("TODAY")}>Pedidos de hoy</button>
            <button type="button" aria-current={view === "SCHEDULED" ? "page" : undefined} className={view === "SCHEDULED" ? "is-active" : ""} onClick={() => setView("SCHEDULED")}>
              Programados
              {scheduledSummary.totalPedidosProgramados > 0 && <strong>{scheduledSummary.totalPedidosProgramados}</strong>}
            </button>
          </nav>
          {view === "SCHEDULED" && scheduledOrderAction}
        </div>

        <div className="orders-scheduled-alerts">
          <AnimatePresence initial={false}>
            {scheduledSummary.pedidosParaHoy > 0 && (
                <motion.section
                    layout
                    key="scheduled-today"
                    className="orders-scheduled-alert orders-scheduled-alert--today"
                    initial={{ opacity: 0, y: -10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.97 }}
                    transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                >
                  <CalendarClock size={20} />
                  <div><strong>Tenés {scheduledSummary.pedidosParaHoy} {scheduledSummary.pedidosParaHoy === 1 ? "pedido programado" : "pedidos programados"} para hoy</strong><span>Ya están incluidos en la operación del día.</span></div>
                </motion.section>
            )}

            {scheduledSummary.pedidosParaManana > 0 && (
                <motion.section
                    layout
                    key="scheduled-tomorrow"
                    className="orders-scheduled-alert orders-scheduled-alert--tomorrow"
                    initial={{ opacity: 0, y: -10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.97 }}
                    transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                >
                  <CalendarClock size={18} />
                  <div><strong>Mañana hay {scheduledSummary.pedidosParaManana} {scheduledSummary.pedidosParaManana === 1 ? "pedido programado" : "pedidos programados"}.</strong><span>Revisá la agenda y el stock comprometido con anticipación.</span></div>
                </motion.section>
            )}
          </AnimatePresence>
        </div>

        {view === "TODAY" ? <>
          <div className="orders-actions-row orders-daily-toolbar">
            {orderActions}
            <ProduccionPendiente
              pedidos={pedidos}
              cargando={loading}
              error={Boolean(error)}
              cargarDetalle={cargarDetallePedido}
              reintentar={() => {
                detalles.current.clear();
                void cargarTablero();
              }}
            />
          </div>

          <div className="orders-content-grid">
            <div className="orders-panel">
              <TableroPedidos
                  pedidos={pedidos}
                  busyOrders={busyOrders}
                  boardError={error}
                  onRetry={() => void cargarTablero()}
                  loading={loading}
                  onNextStatus={avanzarEstadoPedido}
                  onDeletePedido={abrirConfirmacionCancelacion}
                  onLoadDetail={cargarDetallePedido}
                  onChangePayment={cambiarTipoPagoPedido}
                  onChangePaymentStatus={cambiarEstadoPagoPedido}
                  onChangeDeliveryEta={cambiarEtaPedido}
                  updatingPaymentId={updatingPaymentId}
                  onEditPedido={abrirEditorPedido}
                  editingId={editingId}
              />
            </div>
          </div>
        </> : (
            <>
              <ScheduledOrdersView
                  pedidos={scheduledOrders}
                  summary={scheduledSummary}
                  loading={scheduledLoading}
                  error={scheduledError}
                  selectedDate={scheduledDate}
                  query={query}
                  search={search}
                  onSearch={setSearch}
                  pagination={pagination}
                  setQuery={setQuery}
                  onDateChange={(date) => {
                    setScheduledDate(date);
                    setQuery(prev => ({ ...prev, page: 0 }));
                  }}
                  onEdit={abrirEditorPedido}
                  onCancel={abrirConfirmacionCancelacion}
                  onChangePaymentStatus={cambiarEstadoPagoPedido}
                  updatingPaymentId={updatingPaymentId}
                  onLoadDetail={cargarDetallePedido}
              />
            </>
        )}

        <NewOrderDrawer
            open={newOrderOpen}
            onClose={cerrarNuevoPedido}
            mode={newOrderMode}
            pedidoEditando={pedidoEditando}
            onCreated={handlePedidoCreado}
            onUpdated={handlePedidoActualizado}
        />

        <AppConfirmDialog
            open={pedidoACancelar !== null}
            title={pedidoACancelar?.fechaEntrega ? "¿Cancelar pedido programado?" : "Cancelar pedido"}
            description={
              pedidoACancelar
                  ? pedidoACancelar.fechaEntrega
                      ? `${pedidoACancelar.cliente || "Sin cliente"} · ${formatScheduledDelivery(pedidoACancelar.fechaEntrega, pedidoACancelar.horario)}. El backend actualizará automáticamente el stock comprometido.`
                      : `Vas a cancelar el pedido de ${pedidoACancelar.cliente || "sin cliente"}. Esta acción lo moverá al estado Cancelado.`
                  : "Vas a cancelar este pedido."
            }
            confirmText="Cancelar pedido"
            cancelText="Volver"
            loading={cancelandoPedido}
            variant="danger"
            onConfirm={confirmarCancelacionPedido}
            onCancel={() => setPedidoACancelar(null)}
        />

      </section>
  );
}

export default Pedidos;

