import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";

import {
  actualizarPreciosCatalogoApi,
  obtenerCatalogoApi,
  type ActualizarPreciosCatalogoPayload,
  type CatalogoItem,
} from "../services/catalogoApi";
import { PedidoListeners, useSessionRealtime } from "../hooks/usePedidosRealtime";
import { CatalogoContext } from "./catalogoContextBase";

const CATALOGO_CACHE_KEY = "bien-criollas-catalogo-v1";
const RETRY_DELAYS = [0, 1500, 4000];

type CatalogoCache = {
  catalogo: CatalogoItem[];
  guardadoEn: string;
};

function normalizarCatalogoGuardado(data: unknown): CatalogoItem[] {
  if (!Array.isArray(data)) return [];

  return data
    .map((item) => item as Partial<CatalogoItem>)
    .filter(
      (item) =>
        Number.isFinite(Number(item.id_variedad)) &&
        typeof item.nombre === "string" &&
        Number.isFinite(Number(item.precioUnitario)) &&
        Number.isFinite(Number(item.precioMediaDocena)) &&
        Number.isFinite(Number(item.precioDocena))
    )
    .map((item) => ({
      id_variedad: Number(item.id_variedad),
      nombre: String(item.nombre),
      precioUnitario: Number(item.precioUnitario),
      precioMediaDocena: Number(item.precioMediaDocena),
      precioDocena: Number(item.precioDocena),
      activo: Number(item.activo ?? 1),
    }))
    .filter((item) => item.activo === 1);
}

function leerCatalogoGuardado() {
  try {
    const raw = localStorage.getItem(CATALOGO_CACHE_KEY);
    if (!raw) return [];

    const cache = JSON.parse(raw) as Partial<CatalogoCache>;
    return normalizarCatalogoGuardado(cache.catalogo);
  } catch (error) {
    console.warn("No se pudo leer el catálogo guardado.", error);
    return [];
  }
}

function guardarCatalogo(catalogo: CatalogoItem[]) {
  try {
    const cache: CatalogoCache = {
      catalogo,
      guardadoEn: new Date().toISOString(),
    };
    localStorage.setItem(CATALOGO_CACHE_KEY, JSON.stringify(cache));
  } catch (error) {
    console.warn("No se pudo guardar el catálogo localmente.", error);
  }
}

function esperar(delay: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, delay);
  });
}

export function CatalogoProvider({ children }: PropsWithChildren) {
  const [catalogoInicial] = useState<CatalogoItem[]>(leerCatalogoGuardado);
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>(catalogoInicial);
  const [catalogoLoading, setCatalogoLoading] = useState(
    catalogoInicial.length === 0
  );
  const [catalogoError, setCatalogoError] = useState("");
  const [catalogoUsandoRespaldo, setCatalogoUsandoRespaldo] = useState(
    catalogoInicial.length > 0
  );
  const catalogoRef = useRef(catalogoInicial);
  const mountedRef = useRef(true);
  const requestRef = useRef<Promise<boolean> | null>(null);
  const necesitaReintentoRef = useRef(false);
  const pendingRefresh = useRef(false);
  const refreshTimer = useRef<number | undefined>(undefined);

  const recargarCatalogo = useCallback(async () => {
    if (requestRef.current) return requestRef.current;

    const cargar = async () => {
      if (mountedRef.current) setCatalogoLoading(true);
      let ultimoError: unknown = null;

      for (let index = 0; index < RETRY_DELAYS.length; index += 1) {
        const delay = RETRY_DELAYS[index];
        if (delay > 0) await esperar(delay);

        try {
          if (!mountedRef.current || pendingRefresh.current) return false;
          const data = await obtenerCatalogoApi({ force: true });
          if (!mountedRef.current || pendingRefresh.current) return false;
          if (data.length === 0) {
            throw new Error("El catálogo no contiene variedades activas.");
          }

          catalogoRef.current = data;
          guardarCatalogo(data);
          necesitaReintentoRef.current = false;

          if (mountedRef.current) {
            setCatalogo(data);
            setCatalogoError("");
            setCatalogoUsandoRespaldo(false);
          }

          return true;
        } catch (error) {
          ultimoError = error;
          console.warn(
            `Falló la carga del catálogo. Intento ${index + 1}/${RETRY_DELAYS.length}.`,
            error
          );
        }
      }

      if (!mountedRef.current || pendingRefresh.current) return false;
      necesitaReintentoRef.current = true;
      const tieneRespaldo = catalogoRef.current.length > 0;

      if (mountedRef.current) {
        setCatalogoError(
          tieneRespaldo
            ? "No se pudieron actualizar los precios. Se está usando el último catálogo guardado."
            : "No se pudo cargar el catálogo de precios."
        );
        setCatalogoUsandoRespaldo(tieneRespaldo);
      }

      console.error("No se pudo cargar el catálogo.", ultimoError);
      return false;
    };

    const request = (async () => {
      let loaded: boolean;
      do {
        pendingRefresh.current = false;
        loaded = await cargar();
      } while (mountedRef.current && pendingRefresh.current);
      return loaded;
    })();

    requestRef.current = request;

    try {
      return await request;
    } finally {
      if (requestRef.current === request) requestRef.current = null;
      if (mountedRef.current) setCatalogoLoading(false);
    }
  }, []);

  const sincronizarCatalogo = useCallback(() => {
    if (!mountedRef.current) return;
    window.clearTimeout(refreshTimer.current);
    if (requestRef.current) {
      pendingRefresh.current = true;
      return;
    }
    refreshTimer.current = window.setTimeout(() => void recargarCatalogo(), 80);
  }, [recargarCatalogo]);

  const listeners = useSessionRealtime(sincronizarCatalogo);

  useEffect(() => {
    mountedRef.current = true;
    // Fall back to HTTP if the initial WebSocket handshake is slow or unavailable.
    refreshTimer.current = window.setTimeout(() => void recargarCatalogo(), 400);

    function reintentarAlVolverInternet() {
      if (necesitaReintentoRef.current) void recargarCatalogo();
    }

    const interval = window.setInterval(() => {
      if (necesitaReintentoRef.current && navigator.onLine) {
        void recargarCatalogo();
      }
    }, 30000);

    window.addEventListener("online", reintentarAlVolverInternet);

    return () => {
      mountedRef.current = false;
      window.clearTimeout(refreshTimer.current);
      window.clearInterval(interval);
      window.removeEventListener("online", reintentarAlVolverInternet);
    };
  }, [recargarCatalogo]);

  async function actualizarPreciosCatalogo(
    idVariedad: number,
    precios: ActualizarPreciosCatalogoPayload
  ) {
    await actualizarPreciosCatalogoApi(idVariedad, precios);

    if (!mountedRef.current) return;
    // Reconcile a delayed PUT response with any newer edits from another device.
    sincronizarCatalogo();
    setCatalogo((actual) => {
      const actualizado = actual.map((item) =>
        item.id_variedad === idVariedad ? { ...item, ...precios } : item
      );
      catalogoRef.current = actualizado;
      guardarCatalogo(actualizado);
      return actualizado;
    });
  }

  return (
    <CatalogoContext.Provider
      value={{
        catalogo,
        catalogoLoading,
        catalogoError,
        catalogoUsandoRespaldo,
        recargarCatalogo,
        actualizarPreciosCatalogo,
      }}
    >
      <PedidoListeners.Provider value={listeners}>{children}</PedidoListeners.Provider>
    </CatalogoContext.Provider>
  );
}
