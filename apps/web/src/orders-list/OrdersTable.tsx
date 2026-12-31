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
      <td>{order.equipmentLabel}</td>
      <td>
        {order.customerName}
        <br />
        <small>{order.customerPhone}</small>
      </td>
      <td>
        <StatusBadge status={order.status} />
      </td>
      <td className="whitespace-nowrap">{formatCop(order.budgetTotalCop)}</td>
      <td>
        <OrderPrimaryAction action={action} open={open} showDetail={false} />
        <button
          type="button"
          className="inline-flex min-h-11 items-center text-ot-link underline"
          onClick={open}
          data-order-id={order.id}
        >
          Ver detalle<span className="sr-only"> · {order.equipmentLabel}</span>
        </button>
      </td>
    </tr>
  );
}

export function OrdersTable({
  orders,
  ...handlers
}: Omit<OrderActionProps, "order"> & { orders?: OrderSummary[] }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: El contenedor necesita foco para desplazar la tabla con teclado.
    <section className="ot-orders-scroll" aria-label="Órdenes en tabla" tabIndex={0}>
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
