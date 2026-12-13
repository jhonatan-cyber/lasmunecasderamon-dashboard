-- Indices para la ocupacion de habitaciones.
--
-- La condicion de ocupacion (servicio en uso, venta con tiempo o cuenta
-- abierta) se evalua una vez por habitacion, y no habia ningun indice sobre
-- habitacion_id: en la base local solo existia el de la clave foranea de
-- detalle_pedidos. Cada habitacion recorria entera la tabla de servicios, la
-- de ventas y la de cuentas.
--
-- Son indices parciales: solo se indexan las filas que la condicion consulta.
-- Los retiros y los saldos prepago no cambian esta condicion, asi que no
-- hacen falta indices adicionales.

CREATE INDEX IF NOT EXISTS idx_servicios_habitacion_ocupacion
  ON servicios (habitacion_id)
  WHERE estado IN (2, 3);

CREATE INDEX IF NOT EXISTS idx_ventas_habitacion_ocupacion
  ON ventas (habitacion_id)
  WHERE estado IN (2, 3);

CREATE INDEX IF NOT EXISTS idx_cuentas_habitacion_ocupacion
  ON cuentas (habitacion_id)
  WHERE estado = 1;
