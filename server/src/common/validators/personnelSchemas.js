import { z } from "zod";
import { getPersonnelFieldError } from "../../../../shared/personnelValidation.js";

export function personnelFieldSchema(name, required = false) {
  const schema = z.string().trim().superRefine((value, context) => {
    const message = getPersonnelFieldError(name, value, required);
    if (message) context.addIssue({ code: "custom", message });
  });
  return required ? schema : schema.optional();
}

export const personnelProfileFields = {
  firstName: personnelFieldSchema("firstName", true),
  middleName: personnelFieldSchema("middleName"),
  lastName: personnelFieldSchema("lastName", true),
  suffix: personnelFieldSchema("suffix"),
  email: personnelFieldSchema("email", true).transform((value) => value.toLowerCase()),
  contactNumber: personnelFieldSchema("contactNumber", true),
};
