import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import Pedidos from "../pages/Pedidos";
import NuevoPedido from "../pages/NuevoPedido";
import Stock from "../pages/Stock";

function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/pedidos" replace />} />
        <Route path="/pedidos" element={<Pedidos />} />
        <Route path="/pedidos/nuevo" element={<NuevoPedido />} />
        <Route path="/stock" element={<Stock />} />
      </Routes>
    </BrowserRouter>
  );
}

export default AppRoutes;
