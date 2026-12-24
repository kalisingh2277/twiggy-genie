const STATUS = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  RATE_LIMITED: 429,
  NOT_CONFIGURED: 503,
  // Guardrails
  ALLERGEN_BLOCKED: 422,
  DIET_BLOCKED: 422,
  RESTAURANT_CLOSED: 422,
  OUT_OF_DELIVERY_AREA: 422,
  // Cart and orders
  DIFFERENT_RESTAURANT: 409,
  QUANTITY_LIMIT: 422,
  EMPTY_CART: 422,
  OVER_LIMIT: 422,
  CONFIRMATION_INVALID: 403,
  CONFIRMATION_EXPIRED: 403,
  CONFIRMATION_USED: 409,
  CART_CHANGED: 409,
  TOO_LATE_TO_CANCEL: 409,
} as const;

export type ErrorCode = keyof typeof STATUS;

/** An expected failure. `message` is written to be shown to a user or read by a model. */
export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.status = STATUS[code];
  }
}
