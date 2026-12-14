import { Clock3, Pause, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { gooeyToast } from "goey-toast";
import { TOAST_RAPIDO_TIMING } from "../config/toast";

import PedidosKanban from "./PedidosKanban";
import OrderDetailDialog from "./OrderDetailDialog";
import DeliveryEtaCountdown from "./DeliveryEtaCountdown";
import DeliveryEtaDialog from "./DeliveryEtaDialog";
import type { Pedido } from "../types/pedido";
import "../styles/horarioPedido.css";
import { imprimirComandaPedido } from "../utils/printComanda";

import { getDeliveryEtaClock, getDeliveryEtaPresentation, toggleDeliveryEtaPlayback, type DeliveryEtaPlayback } from "../utils/deliveryEta";

type TableroPedidosProps = {
  pedidos: Pedido[];
  loading?: boolean;
  busyOrders: ReadonlySet<number>;
  boardError: string;
  onRetry: () => void;
  onNextStatus: (pedido: Pedido) => void;
  onDeletePedido: (idPedido: number) => void;
  onLoadDetail: (idPedido: number) => Promise<Pedido["items"]>;
  onChangePayment: (pedido: Pedido) => void;
  onChangePaymentStatus: (pedido: Pedido) => void;
  onChangeDeliveryEta: (pedido: Pedido, minutes: number | null) => Promise<void>;
  updatingPaymentId?: number | null;
  onEditPedido: (pedido: Pedido) => void | Promise<void>;
  editingId?: number | null;
};

function formatPrice(value: number) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(value);
}

function getHorarioPedido(horario: string) {
  const value = horario?.trim();

  if (!value || value === "-" || value === "--:--") return "Sin horario";

  return value.slice(0, 5);
}

function isPedidosYa(pedido: Pedido) {
  return pedido.tipoVenta.toLowerCase().includes("pedidos");
}

function canEditDeliveryEta(pedido: Pedido) {
  return isPedidosYa(pedido) && pedido.estado !== "Entregado" && pedido.estado !== "Cancelado";
}

function TableroPedidos({
  pedidos,
  loading = false,
  busyOrders, boardError, onRetry,
  onNextStatus,
  onDeletePedido,
  onLoadDetail,
  onChangePayment,
  onChangePaymentStatus,
  onChangeDeliveryEta,
  updatingPaymentId = null,
  onEditPedido,
  editingId = null,
}: TableroPedidosProps) {
  const [selectedPedido, setSelectedPedido] = useState<Pedido | null>(null);
  const [printingId, setPrintingId] = useState<number | null>(null);
  const [etaPedido, setEtaPedido] = useState<Pedido | null>(null);
  const [etaPlayback, setEtaPlayback] = useState<Record<number, DeliveryEtaPlayback>>({});
  const [now, setNow] = useState(() => Date.now());
  const hasRunningEta = pedidos.some((pedido) => {
    const target = pedido.fechaHoraEstimadaDelivery;
    if (!canEditDeliveryEta(pedido) || !target) return false;
    const clock = getDeliveryEtaClock(target, now, etaPlayback[pedido.id]);
    const presentation = getDeliveryEtaPresentation(target, clock.now);
    return !clock.paused && presentation !== null && presentation.tone !== "finished";
  });

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), hasRunningEta ? 1000 : 30000);
    const updateOnFocus = () => setNow(Date.now());
    window.addEventListener("focus", updateOnFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", updateOnFocus);
    };
  }, [hasRunningEta]);

  function handleEtaPauseClick(pedido: Pedido, clickedAt: number) {
    const target = pedido.fechaHoraEstimadaDelivery;
    if (!target) return;
    setEtaPlayback((current) => ({
      ...current,
      [pedido.id]: toggleDeliveryEtaPlayback(target, clickedAt, current[pedido.id]),
    }));
    setNow(clickedAt);
  }

  async function imprimirComanda(pedido: Pedido) {
    if (printingId === pedido.id) return;

    try {
      setPrintingId(pedido.id);

      const detalle = pedido.items ?? await onLoadDetail(pedido.id);

      if (!detalle || detalle.length === 0) {
        gooeyToast.warning("Pedido sin variedades", {
          description: `El pedido #${pedido.id} no tiene un detalle para imprimir.`,
          timing: TOAST_RAPIDO_TIMING,
          showTimestamp: false,
        });
        return;
      }

      await imprimirComandaPedido(pedido, detalle);
    } catch (error) {
      console.error(error);
      gooeyToast.error("No se pudo imprimir la comanda", {
        description: `Ocurrió un problema con el pedido #${pedido.id}.`,
        timing: TOAST_RAPIDO_TIMING,
        showTimestamp: false,
      });
    } finally {
      setPrintingId(null);
    }
  }

  function renderHorario(pedido: Pedido) {
    const esPedidosYa = isPedidosYa(pedido);
    const horarioPedido = getHorarioPedido(pedido.horario);
    const editableEta = canEditDeliveryEta(pedido);
    const etaClock = getDeliveryEtaClock(pedido.fechaHoraEstimadaDelivery ?? "", now, etaPlayback[pedido.id]);
    const etaPresentation = getDeliveryEtaPresentation(pedido.fechaHoraEstimadaDelivery, etaClock.now);
    const hasEta = etaPresentation !== null;

    return editableEta ? (
      <span className="orders-eta-controls">
        {hasEta && etaPresentation.tone === "finished" ? (
          <DeliveryEtaCountdown fechaHoraEstimadaDelivery={pedido.fechaHoraEstimadaDelivery} now={etaClock.now} />
        ) : hasEta ? (
          <button
            type="button"
            className="orders-eta-trigger"
            onClick={() => handleEtaPauseClick(pedido, Date.now())}
            aria-pressed={etaClock.paused}
            title={etaClock.paused ? "Reanudar cronómetro" : "Pausar cronómetro"}
            aria-label={`${etaPresentation.description}. ${etaClock.paused ? "Reanudar" : "Pausar"} cronómetro del pedido #${pedido.id}`}
          >
            <DeliveryEtaCountdown fechaHoraEstimadaDelivery={pedido.fechaHoraEstimadaDelivery} now={etaClock.now} />
            {etaClock.paused && <Pause size={11} aria-hidden="true" />}
          </button>
        ) : (
          <span className="orders-delivery-eta--empty">Sin ETA</span>
        )}
        <button type="button" className="orders-eta-edit" onClick={() => setEtaPedido(pedido)} title="Editar tiempo estimado del delivery" aria-label={`Editar tiempo estimado del delivery del pedido #${pedido.id}`}>
          <Pencil size={12} aria-hidden="true" />
        </button>
      </span>
    ) : (
      <span>
        <Clock3 size={15} />
        {esPedidosYa && !hasEta ? "Sin ETA" : horarioPedido}
      </span>
    );
  }

  return (
    <>
      <PedidosKanban
        pedidos={pedidos} loading={loading} error={boardError} onRetry={onRetry}
        busyOrders={busyOrders} printingId={printingId} editingId={editingId}
        updatingPaymentId={updatingPaymentId} onLoadDetail={onLoadDetail}
        onOpen={setSelectedPedido} onPrint={imprimirComanda} onEdit={onEditPedido}
        onAdvance={onNextStatus} onCancel={onDeletePedido} onPayment={onChangePayment}
        onPaid={onChangePaymentStatus} renderHorario={renderHorario} formatPrice={formatPrice}
      />
      {selectedPedido && <OrderDetailDialog
        key={selectedPedido.id}
        pedido={selectedPedido}
        onLoadDetail={onLoadDetail}
        onClose={() => setSelectedPedido(null)}
      />}
      {etaPedido && (
        <DeliveryEtaDialog
          key={etaPedido.id}
          pedido={etaPedido}
          onClose={() => setEtaPedido(null)}
          onSave={(minutes) => onChangeDeliveryEta(etaPedido, minutes)}
        />
      )}
    </>
  );
}

export default TableroPedidos;
