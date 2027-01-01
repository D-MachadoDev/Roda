import type { OrderSummary } from "@roda/shared";
import { PlateTag } from "../components/PlateTag";
import { StatusBadge } from "../components/StatusBadge";
import {
  formatCop,
  type OrderActionProps,
  OrderPrimaryAction,
  useOrderAction,
} from "./OrderActions";

const columns = [
  "Orden",
  "Placa / Serial",
  "Equipo o vehículo",
  "Cliente",
  "Etapa",
  "Total",
  "Acción",
];

function OrderRow(props: OrderActionProps) {
  const { onOpen } = props;
  const action = useOrderAction(props);
  const { order } = action;
  const open = () => onOpen(order.id);
  return (
    <tr>
      <th scope="row">
        <span className="ot-ident">{order.id}</span>
      </th>
      <td>
        <PlateTag value={order.plateOrSerial} equipmentLabel={order.equipmentLabel} />
      </td>
      <td>
        <span className="ot-table-key" aria-hidden="true">
          Equipo{" "}
        </span>
        <span>{order.equipmentLabel}</span>
      </td>
      <td>
        <span className="ot-table-key" aria-hidden="true">
          Cliente{" "}
        </span>
        {order.customerName}
        <br />
        <small>{order.customerPhone}</small>
      </td>
      <td>
        <StatusBadge status={order.status} />
      </td>
      <td>
        <span className="ot-table-key" aria-hidden="true">
          Total{" "}
        </span>
        {order.budgetVerificationState === "missing_budget"
          ? "Sin presupuesto todavía"
          : order.budgetTotalCop === 0
            ? "Sin costo · $0"
            : formatCop(order.budgetTotalCop)}
      </td>
      <td>
        <div className="ot-row-actions">
          <OrderPrimaryAction action={action} open={open} showDetail={false} />
          <button
            type="button"
            className="inline-flex min-h-11 items-center text-ot-link underline"
            onClick={open}
            data-order-id={order.id}
          >
            Ver detalle<span className="sr-only"> · {order.equipmentLabel}</span>
          </button>
        </div>
      </td>
    </tr>
  );
}

export function OrdersTable({
  orders,
  ...handlers
}: Omit<OrderActionProps, "order"> & { orders?: OrderSummary[] }) {
  return (
    <section
      className="ot-orders-scroll"
      aria-label="Órdenes en tabla"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: El contenedor necesita foco para desplazar la tabla con teclado.
      tabIndex={0}
      onFocus={(event) => {
        if (event.target === event.currentTarget)
          event.currentTarget.scrollIntoView({ block: "start" });
      }}
    >
      <table className="ot-orders-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th scope="col" key={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders
            ? orders.map((order) => <OrderRow key={order.id} order={order} {...handlers} />)
            : ["first", "second", "third"].map((row) => (
                <tr key={row}>
                  {columns.map((column) => (
                    <td key={column}>
                      <span className="ot-table-placeholder" />
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </section>
  );
}
