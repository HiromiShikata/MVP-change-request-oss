export type SignUpMailMessage =
  | { kind: "confirmation"; recipientEmail: string; token: string }
  | { kind: "alreadyRegistered"; recipientEmail: string }
  | { kind: "none"; recipientEmail: string };
