import { useEffect, useMemo, useState } from "react";
import { ChefHat } from "lucide-react";
import type { Pedido } from "../types/pedido";

type Props = {
  pedidos: Pedido[];
  cargando: boolean;
  error: boolean;
  cargarDetalle: (id: number) => Promise<Pedido["items"]>;
  reintentar: () => void;
};

const fechaOperativa = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric", month: "2-digit", day: "2-digit",
});

export default function ProduccionPendiente({
  pedidos, cargando, error, cargarDetalle, reintentar,
}: Props) {
  const hoy = fechaOperativa.format(new Date());
  const pendientes = useMemo(() => {
    const unicos = new Map<number, Pedido>();
    for (const pedido of pedidos) {
      if (pedido.estado !== "Pendiente") continue;
      if (pedido.fechaEntrega ? pedido.fechaEntrega !== hoy : pedido.scheduled && !pedido.deliveryToday) continue;
      unicos.set(pedido.id, pedido);
    }
    return [...unicos.values()];
  }, [pedidos, hoy]);

  const [resultado, setResultado] = useState<{
    origen: Pedido[];
    cantidades: Map<string, number> | null;
  } | null>(null);

  useEffect(() => {
    if (cargando || error) return;
    let activo = true;
    async function sumar() {
      const cantidades = new Map<string, number>();
      try {
        for (let inicio = 0; inicio < pendientes.length && activo; inicio += 6) {
          const lote = pendientes.slice(inicio, inicio + 6);
          const detalles = await Promise.all(lote.map(p => p.items ?? cargarDetalle(p.id)));
          for (const items of detalles) {
            if (!items?.length) throw new Error("Detalle vacío");
            for (const { nombre, cantidad } of items) {
              if (!nombre?.trim() || !Number.isSafeInteger(cantidad) || cantidad < 0) {
                throw new Error("Detalle incompleto");
              }
              const variedad = nombre.trim();
              if (cantidad) cantidades.set(variedad, (cantidades.get(variedad) ?? 0) + cantidad);
            }
          }
        }
        if (activo) setResultado({ origen: pendientes, cantidades });
      } catch {
        if (activo) setResultado({ origen: pendientes, cantidades: null });
      }
    }
    void sumar();
    return () => { activo = false; };
  }, [pendientes, cargando, error, cargarDetalle]);

  const actual = resultado?.origen === pendientes ? resultado : null;
  const fallo = error || (!cargando && actual?.cantidades === null);
  // Keep the last complete batch visible while its replacement is being calculated.
  const listo = !fallo && !cargando && resultado?.cantidades;
  const actualizando = Boolean(listo && !actual);
  const filas = listo ? [...listo].sort(([a, x], [b, y]) => y - x || a.localeCompare(b, "es")) : [];
  const total = filas.reduce((suma, [, cantidad]) => suma + cantidad, 0);
  return (
    <section className="production-summary" aria-labelledby="production-title">
      <header>
        <ChefHat className="production-summary__icon" size={20} aria-hidden="true" />
        <div>
          <h3 id="production-title">Cantidades a preparar</h3>
          {actualizando ? <p role="status">Actualizando…</p> : listo && total > 0 && (
            <p className="production-summary__total">
              <strong>{total}</strong> {total === 1 ? "empanada" : "empanadas"} en total
            </p>
          )}
        </div>
      </header>
      <div className="production-summary__details" aria-busy={actualizando || (!listo && !fallo)}>
      {fallo ? <p role="status">No se pudo calcular la producción completa. <button type="button" onClick={reintentar}>Reintentar</button></p>
        : !listo ? <p role="status">Calculando producción pendiente…</p>
        : !total ? <p>No hay empanadas pendientes de preparar.</p>
        : <dl>{filas.map(([nombre, cantidad]) =>
            <div key={nombre}><dt>{nombre}</dt><dd><span key={cantidad}>{cantidad}</span></dd></div>
          )}</dl>}
      </div>
    </section>
  );
}