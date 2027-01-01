function Lines({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <div key={String.fromCharCode(65 + index)} className="ot-ghost-pair">
      <span />
      <span />
    </div>
  ));
}

function ReceiptRows() {
  return (
    <div className="ot-ghost-items">
      {["a", "b", "c"].map((key) => (
        <div key={key} className="ot-receipt-item">
          <div className="ot-ghost-pair">
            <span />
            <span />
          </div>
          <i />
        </div>
      ))}
    </div>
  );
}
export function OrderPlaceholder({ tracking = false }: { tracking?: boolean }) {
  return (
    <div className="ot-detail-grid" aria-hidden="true">
      {tracking ? (
        <div className="ot-detail-main space-y-4">
          <div className="ot-total-band ot-ghost-total">
            <strong>Total estimado</strong>
            <span />
            <span />
          </div>
          <div className="ot-sheet ot-ghost-section">
            <strong className="ot-section-title">Desglose del presupuesto</strong>
            <ReceiptRows />
          </div>
          <div className="ot-sheet ot-ghost-section">
            <strong className="ot-section-title">Respuesta al presupuesto</strong>
            <Lines count={1} />
            <div className="ot-ghost-cta" />
            <div className="ot-ghost-cta" />
          </div>
        </div>
      ) : (
        <>
          <div className="ot-sheet ot-detail-main ot-ghost-section">
            <strong className="ot-section-title">Datos del equipo</strong>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <Lines count={4} />
            </div>
            <div className="ot-ghost-identity">
              <span />
              <span />
            </div>
            <div className="ot-ghost-cta" />
          </div>
          <div className="ot-sheet ot-detail-main ot-ghost-section">
            <strong className="ot-section-title">Presupuesto</strong>
            <div className="ot-total-band ot-ghost-total">
              <span />
              <span />
            </div>
            <ReceiptRows />
            <div className="ot-ghost-cta" />
          </div>
        </>
      )}
      <div className="ot-detail-aside space-y-4">
        <div className="ot-sheet ot-ghost-section">
          <strong className="ot-section-title">
            {tracking ? "Motivo y etapas" : "Compartir y actualizar"}
          </strong>
          <Lines count={1} />
          <div className="ot-ghost-nav">
            <span />
            <span />
          </div>
          <div className="ot-ghost-cta" />
        </div>
        <div className="ot-sheet ot-ghost-section">
          <strong className="ot-section-title">Historial de novedades</strong>
          <Lines count={2} />
          <div className="ot-ghost-cta" />
        </div>
      </div>
    </div>
  );
}
