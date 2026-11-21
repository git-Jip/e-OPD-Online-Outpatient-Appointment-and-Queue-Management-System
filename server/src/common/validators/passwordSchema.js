import { z } from "zod";
import { getPasswordValidationError } from "../../../../shared/passwordPolicy.js";

export const passwordSchema = z.string().superRefine((password, context) => {
  const message = getPasswordValidationError(password);
  if (message) context.addIssue({ code: "custom", message });
});
