import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Client } from "@stomp/stompjs";
import SockJS from "sockjs-client";

import { BACKEND_URL } from "../config/api";
import type { EstadoBackend } from "../services/pedidosApi";
import { obtenerAccessToken } from "../services/httpClient";

export type PedidoEventoTipo = "CREADO" | "ACTUALIZADO" | "CANCELADO" | "PAGO_ACTUALIZADO" | "ETA_DELIVERY_ACTUALIZADO";

export type PedidoEvento = {
  tipo: PedidoEventoTipo;
  idPedido: number;
  estado: EstadoBackend;
};

function esPedidoEvento(value: unknown): value is PedidoEvento {
  if (!value || typeof value !== "object") return false;

  const evento = value as Partial<PedidoEvento>;
  const tiposValidos: PedidoEventoTipo[] = [
    "CREADO",
    "ACTUALIZADO",
    "CANCELADO",
    "PAGO_ACTUALIZADO",
    "ETA_DELIVERY_ACTUALIZADO",
  ];
  const estadosValidos: EstadoBackend[] = [
    "PENDIENTE",
    "PREPARADO",
    "ENTREGADO",
    "CANCELADO",
  ];

  return (
    typeof evento.idPedido === "number" &&
    tiposValidos.includes(evento.tipo as PedidoEventoTipo) &&
    estadosValidos.includes(evento.estado as EstadoBackend)
  );
}

type PedidoListener = (evento: PedidoEvento) => void;
export const PedidoListeners = createContext<Set<PedidoListener> | null>(null);

export function usePedidosRealtime(onEvento: PedidoListener) {
  const listeners = useContext(PedidoListeners);
  const onEventoRef = useRef(onEvento);
  useEffect(() => {
    onEventoRef.current = onEvento;
  }, [onEvento]);

  useEffect(() => {
    if (!listeners) return;
    const listener: PedidoListener = evento => onEventoRef.current(evento);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, [listeners]);
}

// One connection for the authenticated session, even outside the orders screen.
export function useSessionRealtime(onCatalogChange: () => void) {
  const [listeners] = useState(() => new Set<PedidoListener>());

  useEffect(() => {
    const token = obtenerAccessToken();

    if (!BACKEND_URL || !token) {
      console.error("No se puede conectar el WebSocket sin URL y sesión activa.");
      return;
    }

    const client = new Client({
      webSocketFactory: () => new SockJS(`${BACKEND_URL}/ws`),
      connectHeaders: {
        Authorization: `Bearer ${token}`,
      },
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
    });

    client.onConnect = () => {
      client.subscribe("/topic/catalogo", message => {
        if (message.body === "PRECIOS_ACTUALIZADOS") onCatalogChange();
      });
      // Reconcile changes missed while disconnected, after subscribing.
      onCatalogChange();

      client.subscribe("/topic/pedidos", (mensaje) => {
        try {
          const evento: unknown = JSON.parse(mensaje.body);

          if (!esPedidoEvento(evento)) {
            console.error("Evento de pedido inválido", evento);
            return;
          }

          listeners.forEach(listener => listener(evento));
        } catch (error) {
          console.error("Evento de pedido inválido", error);
        }
      });
    };

    client.onStompError = (frame) => {
      console.error("Error STOMP", frame.headers.message);
    };

    client.onWebSocketError = (error) => {
      console.error("Error de conexión WebSocket", error);
    };

    client.activate();

    return () => {
      void client.deactivate();
    };
  }, [listeners, onCatalogChange]);
  return listeners;
}
