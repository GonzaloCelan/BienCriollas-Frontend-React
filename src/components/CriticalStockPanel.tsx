import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";

import { obtenerStockActual, type StockItem } from "../services/stockApi";

import "../styles/criticalStockPanel.css";

const CRITICAL_STOCK_LIMIT = 50;

type CriticalStockPanelProps = {
  onNavigateToStock: () => void;
  refreshToken: number;
};

function CriticalStockPanel({ onNavigateToStock, refreshToken }: CriticalStockPanelProps) {
  const [stock, setStock] = useState<StockItem[]>([]);
  const latestRequest = useRef(0);

  const cargarStock = useCallback(async () => {
    const requestId = ++latestRequest.current;
    try {
      const data = await obtenerStockActual();
      if (requestId === latestRequest.current) setStock(data);
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    const refresh = window.setTimeout(() => void cargarStock(), 0);
    return () => window.clearTimeout(refresh);
  }, [cargarStock, refreshToken]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void cargarStock();
    }, 30000);

    return () => {
      window.clearInterval(interval);
    };
  }, [cargarStock]);

  const stockCritico = useMemo(() => {
    return stock
      .filter((item) => item.stock < CRITICAL_STOCK_LIMIT)
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 5);
  }, [stock]);

  if (stockCritico.length === 0) {
    return null;
  }

  return (
    <aside className="stock-notice" aria-labelledby="stock-notice-title">
      <h3 id="stock-notice-title"><AlertTriangle size={16} aria-hidden="true" />Stock crítico</h3>
      <ul aria-label="Variedades con bajo stock">
        {stockCritico.map((item) => (
          <li key={item.id}>{item.nombre} <strong>{item.stock} u.</strong></li>
        ))}
      </ul>
      <button type="button" onClick={onNavigateToStock}>
        Ver stock <ArrowRight size={14} aria-hidden="true" />
      </button>
    </aside>
  );
}

export default CriticalStockPanel;
