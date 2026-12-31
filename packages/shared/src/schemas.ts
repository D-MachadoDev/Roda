// Zod valida datos con estos esquemas y TypeScript deriva los tipos de las
// mismas reglas, así cambiar un campo no exige mantener dos definiciones.
import { z } from "zod";
import { BUDGET_DECISIONS, ORDER_STATUSES } from "./statuses.js";
import { normalizeMobilePhone } from "./utils.js";

/**
 * Convierte textos vacíos (o solo espacios) a `undefined` para que formularios y
 * filtros de URL (`?status=&q=&page=`) traten igual un campo omitido y uno borrado.
 */
function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
}

const emailSchema = z
  .string({ error: "Ingresa un correo electrónico." })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Ingresa un correo electrónico válido." }));

const customerEmailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(
    z.email({
      error: "Ingresa un correo electrónico válido.",
    }),
  );

export const updateCustomerEmailSchema = z.object({
  expectedVersion: z.number().int().positive(),
  customerEmail: customerEmailSchema.nullable(),
});

const optionalNoteSchema = z.preprocess(
  emptyStringToUndefined,
  z
    .string({ error: "La nota debe ser texto." })
    .trim()
    .max(500, { error: "La nota no puede superar los 500 caracteres." })
    .optional(),
);

export const orderStatusSchema = z.enum(ORDER_STATUSES, {
  error: "Selecciona un estado de orden válido.",
});

export const registerSchema = z.object({
  workshopName: z
    .string({ error: "Ingresa el nombre del taller." })
    .trim()
    .min(2, { error: "El nombre del taller debe tener al menos 2 caracteres." })
    .max(100, {
      error: "El nombre del taller no puede superar los 100 caracteres.",
    }),
  email: emailSchema,
  password: z
    .string({ error: "Ingresa una contraseña." })
    .min(8, { error: "La contraseña debe tener al menos 8 caracteres." })
    .max(128, { error: "La contraseña no puede superar los 128 caracteres." }),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: "Ingresa tu contraseña." })
    .min(1, { error: "Ingresa tu contraseña." }),
});

export const budgetItemSchema = z.object({
  description: z
    .string({ error: "Describe el concepto del presupuesto." })
    .trim()
    .min(2, {
      error: "La descripción del concepto debe tener al menos 2 caracteres.",
    })
    .max(200, {
      error: "La descripción del concepto no puede superar los 200 caracteres.",
    }),
  quantity: z
    .number({ error: "La cantidad debe ser un número." })
    .int({ error: "La cantidad debe ser un número entero." })
    .positive({ error: "La cantidad debe ser mayor que cero." }),
  // Permite valor 0 para registrar revisiones o garantías sin costo ("Gratis").
  unitPriceCop: z
    .number({ error: "El precio unitario debe ser un número." })
    .int({ error: "El precio unitario debe ser un número entero en COP." })
    .min(0, { error: "El precio unitario no puede ser negativo." }),
});

export const createOrderSchema = z.object({
  customerName: z
    .string({ error: "Ingresa el nombre del cliente." })
    .trim()
    .min(2, { error: "El nombre del cliente debe tener al menos 2 caracteres." })
    .max(120, {
      error: "El nombre del cliente no puede superar los 120 caracteres.",
    }),
  customerPhone: z
    .string({ error: "Ingresa el celular del cliente." })
    .trim()
    .min(7, { error: "El celular debe tener al menos 7 caracteres." })
    .max(25, { error: "El celular no puede superar los 25 caracteres." })
    .regex(/^[0-9+\-\s()]+$/, {
      error: "El celular solo puede contener números, espacios y los símbolos + - ( ).",
    })
    .refine((value) => normalizeMobilePhone(value) !== null, {
      error: "Ingresa un número de celular válido (ej. 300 000 0000 o +57 300 000 0000).",
    }),
  customerEmail: z.preprocess(emptyStringToUndefined, customerEmailSchema.optional()),
  equipmentLabel: z
    .string({ error: "Indica el equipo o vehículo que ingresa." })
    .trim()
    .min(2, {
      error: "La descripción del equipo debe tener al menos 2 caracteres.",
    })
    .max(120, {
      error: "La descripción del equipo no puede superar los 120 caracteres.",
    }),
  plateOrSerial: z.preprocess(
    emptyStringToUndefined,
    z
      .string({ error: "La placa o serial debe ser texto." })
      .trim()
      .max(60, {
        error: "La placa o serial no puede superar los 60 caracteres.",
      })
      .optional(),
  ),
  problemDescription: z
    .string({ error: "Describe el problema reportado." })
    .trim()
    .min(5, {
      error: "La descripción del problema debe tener al menos 5 caracteres.",
    })
    .max(1000, {
      error: "La descripción del problema no puede superar los 1000 caracteres.",
    }),
  // Exige al menos un concepto para que toda orden nazca con presupuesto definido (aunque sea $0).
  budgetItems: z
    .array(budgetItemSchema, {
      error: "Los conceptos del presupuesto deben enviarse en una lista.",
    })
    .min(1, {
      error: "Agrega al menos un concepto al presupuesto (usa 0 si el servicio es Gratis).",
    }),
});

export const updateOrderStatusSchema = z.object({
  status: orderStatusSchema,
  note: optionalNoteSchema,
  // Evita pisar cambios ajenos si alguien más actualizó la orden mientras estaba abierta.
  expectedVersion: z
    .number({ error: "La versión esperada debe ser un número." })
    .int({ error: "La versión esperada debe ser un número entero." })
    .min(1, { error: "La versión esperada debe ser mayor o igual a 1." })
    .optional(),
  // Reutiliza la misma clave al reenviar el cambio para evitar que se aplique dos veces.
  clientRequestId: z
    .string({ error: "El identificador de solicitud debe ser texto." })
    .uuid({
      version: "v4",
      error: "El identificador de solicitud no es válido.",
    })
    .optional(),
});

export const editBudgetSchema = z.object({
  expectedVersion: z.number().int().positive(),
  items: z
    .array(budgetItemSchema)
    .min(1)
    .max(50)
    .refine(
      (items) =>
        Number.isSafeInteger(
          items.reduce((sum, item) => sum + item.quantity * item.unitPriceCop, 0),
        ),
      "El total del presupuesto supera el máximo permitido.",
    ),
});

export const createBudgetRevisionSchema = editBudgetSchema.extend({
  reason: z.string().trim().min(3).max(500),
});

export const budgetDecisionSchema = z.object({
  decision: z.enum(BUDGET_DECISIONS, {
    error: "Debes elegir aprobar o rechazar el presupuesto.",
  }),
  customerNote: optionalNoteSchema,
});

export const budgetOtpRequestSchema = z.object({
  revisionId: z.uuid({ version: "v4" }).optional(),
  decision: z.enum(BUDGET_DECISIONS, {
    error: "Debes elegir aprobar o rechazar el presupuesto.",
  }),
});

export const budgetOtpVerifySchema = z.object({
  revisionId: z.uuid({ version: "v4" }).optional(),
  challengeId: z
    .string({ error: "Falta el identificador de la verificación." })
    .trim()
    .min(1, { error: "Falta el identificador de la verificación." }),
  decision: z.enum(BUDGET_DECISIONS, {
    error: "Debes elegir aprobar o rechazar el presupuesto.",
  }),
  code: z
    .string({ error: "Ingresa el código de 6 dígitos." })
    .trim()
    .regex(/^\d{6}$/, {
      error: "El código debe tener exactamente 6 dígitos.",
    }),
  customerNote: optionalNoteSchema,
});

export const listOrdersQuerySchema = z.object({
  status: z.preprocess(emptyStringToUndefined, orderStatusSchema.optional()),
  q: z.preprocess(
    emptyStringToUndefined,
    z
      .string({ error: "El texto de búsqueda debe ser válido." })
      .trim()
      .max(120, { error: "La búsqueda no puede superar los 120 caracteres." })
      .optional(),
  ),
  page: z.preprocess(
    emptyStringToUndefined,
    z.coerce
      .number({ error: "La página debe ser un número." })
      .int({ error: "La página debe ser un número entero." })
      .min(1, { error: "La página debe ser mayor o igual a 1." })
      .default(1),
  ),
  // Máximo 50 por página para evitar consultas demasiado pesadas en el listado.
  pageSize: z.preprocess(
    emptyStringToUndefined,
    z.coerce
      .number({ error: "El tamaño de página debe ser un número." })
      .int({ error: "El tamaño de página debe ser un número entero." })
      .min(1, { error: "El tamaño de página debe estar entre 1 y 50." })
      .max(50, { error: "El tamaño de página debe estar entre 1 y 50." })
      .default(10),
  ),
});

export const passwordForgotSchema = z.object({ email: emailSchema });

export const passwordResetSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "El enlace no es válido."),
    newPassword: z.string().min(8, "Usa al menos 8 caracteres.").max(128),
    confirmPassword: z.string(),
  })
  .refine(({ newPassword, confirmPassword }) => newPassword === confirmPassword, {
    path: ["confirmPassword"],
    message: "Las contraseñas no coinciden.",
  });

export const emailLinkStartSchema = z.object({
  email: emailSchema,
  workshopName: z.preprocess(
    emptyStringToUndefined,
    z
      .string({ error: "Ingresa un nombre de taller válido." })
      .trim()
      .min(2, { error: "El nombre del taller debe tener al menos 2 caracteres." })
      .max(100, {
        error: "El nombre del taller no puede superar los 100 caracteres.",
      })
      .optional(),
  ),
});

export const updateProfileSchema = z.object({
  workshopName: z
    .string({ error: "Ingresa el nombre del taller." })
    .trim()
    .min(2, { error: "El nombre del taller debe tener al menos 2 caracteres." })
    .max(100, {
      error: "El nombre del taller no puede superar los 100 caracteres.",
    }),
  phone: z.preprocess(
    emptyStringToUndefined,
    z
      .string({ error: "Ingresa un teléfono válido." })
      .trim()
      .min(7, { error: "El teléfono debe tener al menos 7 caracteres." })
      .max(25, { error: "El teléfono no puede superar los 25 caracteres." })
      .regex(/^[0-9+\-\s()]+$/, {
        error: "El teléfono solo puede contener números, espacios y los símbolos + - ( ).",
      })
      .optional(),
  ),
  city: z.preprocess(
    emptyStringToUndefined,
    z
      .string({ error: "La ciudad debe ser texto." })
      .trim()
      .max(80, { error: "La ciudad no puede superar los 80 caracteres." })
      .optional(),
  ),
  workshopType: z.preprocess(
    emptyStringToUndefined,
    z
      .string({ error: "El rubro debe ser texto." })
      .trim()
      .max(60, { error: "El rubro no puede superar los 60 caracteres." })
      .optional(),
  ),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type EmailLinkStartInput = z.input<typeof emailLinkStartSchema>;
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
export type UpdateProfileParsed = z.output<typeof updateProfileSchema>;
export type BudgetItemInput = z.infer<typeof budgetItemSchema>;
export type CreateOrderInput = z.input<typeof createOrderSchema>;
export type CreateOrderParsed = z.output<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type BudgetDecisionInput = z.infer<typeof budgetDecisionSchema>;
export type BudgetOtpRequestInput = z.infer<typeof budgetOtpRequestSchema>;
export type BudgetOtpVerifyInput = z.infer<typeof budgetOtpVerifySchema>;
export type ListOrdersQueryInput = z.input<typeof listOrdersQuerySchema>;
export type ListOrdersQueryParsed = z.output<typeof listOrdersQuerySchema>;

// Reutiliza la misma clave al reenviar la creación para evitar órdenes duplicadas.
export const orderAttemptKeySchema = z.string().uuid({ version: "v4" });
