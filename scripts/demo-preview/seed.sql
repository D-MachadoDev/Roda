-- Fictitious workshops and customers. This seed is only for the isolated local preview.
INSERT INTO workshops (id, workshop_name, email, password_hash, created_at, city, onboarding_completed_at)
VALUES (
  'roda-demo-workshop', 'Taller Roda Demo', 'demo@roda.example.test', '!demo',
  '2026-12-28T13:00:00.000Z', 'Medellín', '2026-12-28T13:00:00.000Z'
)
ON CONFLICT(id) DO NOTHING;

INSERT INTO orders (
  id, workshop_id, public_token, customer_name, customer_phone, equipment_label, plate_or_serial,
  problem_description, status, created_at, updated_at, version
)
VALUES
  ('OT-DE000001', 'roda-demo-workshop', 'DemoBicicleta0000000000000000001', 'Lina A.', '3000000001',
   'Bicicleta GW Lynx', 'DEMO-BICI-01', 'El freno delantero perdió fuerza después de una salida.',
   'received', '2026-12-29T13:45:00.000Z', '2026-12-29T13:45:00.000Z', 1),
  ('OT-DE000002', 'roda-demo-workshop', 'DemoPortatil00000000000000000002', 'Jorge M.', '3000000002',
   'Portátil Lenovo IdeaPad', 'SN-882104', 'Se apaga cuando se retira el cargador.',
   'diagnosing', '2026-12-29T14:00:00.000Z', '2026-12-29T15:20:00.000Z', 2),
  ('OT-DE000003', 'roda-demo-workshop', 'DemoMotocicleta00000000000000003', 'Camila R.', '3000000003',
   'Moto AKT NKD 125', 'SIM-12A', 'Vibración y ruido al frenar con la rueda delantera.',
   'awaiting_approval', '2026-12-29T14:10:00.000Z', '2026-12-29T16:30:00.000Z', 3)
ON CONFLICT(id) DO NOTHING;

UPDATE orders
SET customer_email = 'camila.demo@roda.example.test', version = version + 1
WHERE id = 'OT-DE000003' AND workshop_id = 'roda-demo-workshop'
  AND customer_email IS NULL AND status != 'delivered';

INSERT INTO budget_items (id, order_id, description, quantity, unit_price_cop, position)
VALUES
  ('roda-demo-item-01', 'OT-DE000001', 'Inspección de seguridad sin costo', 1, 0, 0),
  ('roda-demo-item-03', 'OT-DE000002', 'Diagnóstico de alimentación', 1, 45000, 0),
  ('roda-demo-item-04', 'OT-DE000002', 'Batería de reemplazo', 1, 185000, 1),
  ('roda-demo-item-05', 'OT-DE000003', 'Juego de pastillas delanteras', 1, 42000, 0),
  ('roda-demo-item-06', 'OT-DE000003', 'Inspección y limpieza de disco', 1, 28000, 1),
  ('roda-demo-item-07', 'OT-DE000003', 'Mano de obra', 1, 35000, 2)
ON CONFLICT(id) DO NOTHING;

INSERT INTO order_status_events (id, order_id, status, note, created_at)
VALUES
  ('roda-demo-event-01', 'OT-DE000001', 'received', NULL, '2026-12-29T13:45:00.000Z'),
  ('roda-demo-event-02', 'OT-DE000002', 'received', NULL, '2026-12-29T14:00:00.000Z'),
  ('roda-demo-event-03', 'OT-DE000002', 'diagnosing', 'Se está midiendo la capacidad de la batería.', '2026-12-29T15:20:00.000Z'),
  ('roda-demo-event-04', 'OT-DE000003', 'received', NULL, '2026-12-29T14:10:00.000Z'),
  ('roda-demo-event-05', 'OT-DE000003', 'diagnosing', 'Se detectó desgaste irregular de las pastillas.', '2026-12-29T15:40:00.000Z'),
  ('roda-demo-event-06', 'OT-DE000003', 'awaiting_approval', 'Presupuesto de freno listo para revisar.', '2026-12-29T16:30:00.000Z')
ON CONFLICT(id) DO NOTHING;

INSERT INTO order_photos (id, order_id, filename, mime_type, caption, created_at, visible_to_customer)
VALUES (
  '00000000-0000-4000-8000-000000000003', 'OT-DE000003', 'private/00000000-0000-4000-8000-000000000003',
  'image/png', 'Disco delantero (imagen de demostración)', '2026-12-29T16:05:00.000Z', 1
)
ON CONFLICT(id) DO NOTHING;

-- A historical email-only account to exercise the existing link-login contract.
INSERT INTO workshops (
  id, workshop_name, email, password_hash, created_at, auth_provider, onboarding_completed_at
)
VALUES (
  'roda-demo-email-workshop', 'Taller de enlace Roda', 'enlace@roda.example.test', '!magic',
  '2026-12-28T13:00:00.000Z', 'email', '2026-12-28T13:00:00.000Z'
)
ON CONFLICT DO NOTHING;
