export const connectionMessages = {
  configuration: "Falta configurar esta integración en DropFlex.",
  expired: "La autorización venció. Vuelve a conectar.",
  denied: "La autorización quedó pendiente. Vuelve a intentarlo.",
  permissions: "Faltan permisos. Vuelve a conectar y acepta los permisos solicitados.",
  busy: "Ya hay una conexión en curso. Espera un momento y vuelve a intentarlo.",
  shop_taken: "Esta tienda ya está vinculada a otra cuenta de DropFlex.",
  unavailable: "No pudimos completar la conexión. Vuelve a intentarlo.",
} as const;

export type ConnectionErrorCode = keyof typeof connectionMessages;

export class ConnectionError extends Error {
  constructor(public readonly code: ConnectionErrorCode) {
    super(connectionMessages[code]);
  }
}

export function connectionMessage(code: string | string[] | undefined) {
  return typeof code === "string" && Object.hasOwn(connectionMessages, code)
    ? connectionMessages[code as ConnectionErrorCode]
    : undefined;
}
