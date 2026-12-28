import { useState } from "react";

import type { FormFailure } from "../../domain/types";
import { ApiError } from "./apiClient";

export function useMutation<Input>(
  run: (input: Input) => Promise<string | null>,
) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FormFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const submit = async (input: Input) => {
    setPending(true);
    setFailure(null);
    setMessage(null);
    try {
      setMessage(await run(input));
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : String(error),
        rows: error instanceof ApiError ? error.rows : [],
      });
    } finally {
      setPending(false);
    }
  };
  return { pending, failure, message, submit };
}
