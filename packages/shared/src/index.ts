// API común de @roda/shared para que futuros consumidores de formulario y
// servidor usen las mismas reglas y mensajes de validación. El commit base no
// incluye esos consumidores. La lista explícita evita exponer por accidente
// funciones internas que otros paquetes no deberían usar.
export {
  type BudgetDecisionInput,
  type BudgetItemInput,
  type BudgetOtpRequestInput,
  type BudgetOtpVerifyInput,
  budgetDecisionSchema,
  budgetItemSchema,
  budgetOtpRequestSchema,
  budgetOtpVerifySchema,
  type CreateOrderInput,
  type CreateOrderParsed,
  createOrderSchema,
  type EmailLinkStartInput,
  emailLinkStartSchema,
  type ListOrdersQueryInput,
  type ListOrdersQueryParsed,
  type LoginInput,
  listOrdersQuerySchema,
  loginSchema,
  orderAttemptKeySchema,
  orderStatusSchema,
  type RegisterInput,
  registerSchema,
  type UpdateOrderStatusInput,
  type UpdateProfileInput,
  type UpdateProfileParsed,
  updateOrderStatusSchema,
  updateProfileSchema,
} from "./schemas.js";

export {
  BUDGET_DECISIONS,
  BUDGET_GATED_STATUSES,
  type BudgetDecision,
  isBudgetGatedStatus,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_META,
  ORDER_STATUSES,
  type OrderStatus,
  type OrderStatusMeta,
  type OrderStatusTone,
} from "./statuses.js";

export type {
  ApiValidationErrorResponse,
  AuthProvidersDTO,
  BudgetApprovalDTO,
  BudgetItemDTO,
  BudgetOtpChallengeResponse,
  BudgetVerificationState,
  OrderDetail,
  OrderPhotoDTO,
  OrderStatusEventDTO,
  OrderSummary,
  PaginatedOrdersResponse,
  PublicOrderView,
  WorkshopAuthProvider,
  WorkshopPublicDTO,
} from "./types.js";

export {
  calculateBudgetTotalCop,
  canonicalBudgetPayload,
  type FormattedValidationError,
  formatValidationErrors,
  maskPhone,
  normalizeMobilePhone,
} from "./utils.js";
