import { z } from "zod";
import { getPersonnelFieldError } from "../../../../shared/personnelValidation.js";

export function personnelFieldSchema(name, required = false) {
  const schema = z.string().trim().superRefine((value, context) => {
    const message = getPersonnelFieldError(name, value, required);
    if (message) context.addIssue({ code: "custom", message });
  });
  return required ? schema : schema.optional();
}
