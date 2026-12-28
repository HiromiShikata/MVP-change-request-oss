import type { SignUpMailMessage } from "../signUpMailMessage";

export interface SignUpMailer {
  enqueue(message: SignUpMailMessage): Promise<void>;
}
