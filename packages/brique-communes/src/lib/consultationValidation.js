// Shared Survey validation: browser feedback and authoritative server validation.
// Preserve historical optional sections, checkbox booleans and numeric HTML inputs.
export function validateResponses(responses, schema) {
  const errors = [];
  if (
    !responses ||
    typeof responses !== "object" ||
    Array.isArray(responses) ||
    !Array.isArray(schema?.sections)
  ) {
    return { valid: false, errors: [{ field: "", message: "Questionnaire ou réponse invalide" }] };
  }
  for (const section of schema.sections) {
    for (const q of section.questions ?? []) {
      const value = Object.hasOwn(responses, q.id) ? responses[q.id] : undefined;
      const empty = value == null || value === "" || (Array.isArray(value) && !value.length);
      const invalid = (message) => errors.push({ field: q.id, section: section.id, message });
      if (q.conditionalOn && !responses[q.conditionalOn]) {
        if (!empty && value !== false) invalid("Ce champ est conditionnel");
        continue;
      }
      if (empty) {
        if ((q.required ?? !section.optional) && q.type !== "checkbox")
          invalid("Ce champ est requis");
        continue;
      }
      switch (q.type) {
        case "email":
          if (typeof value !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
            invalid("Adresse email invalide");
          break;
        case "scale": {
          const n =
            typeof value === "number"
              ? value
              : typeof value === "string" && /^-?\d+$/.test(value)
                ? Number(value)
                : NaN;
          if (!Number.isInteger(n) || n < (q.min ?? 1) || n > (q.max ?? 5))
            invalid("Valeur hors échelle");
          break;
        }
        case "radio":
        case "select":
          if (typeof value !== "string" || !q.options?.includes(value))
            invalid("Valeur non valide");
          break;
        case "checkbox":
          if (Array.isArray(q.options)) {
            if (!Array.isArray(value) || value.some((v) => !q.options.includes(v)))
              invalid("Options non valides");
          } else if (typeof value !== "boolean") invalid("Valeur non valide");
          break;
        case "text":
        case "textarea":
          if (typeof value !== "string" || (q.maxLength && value.length > q.maxLength))
            invalid("Texte non valide");
          break;
        default:
          invalid("Type de question non pris en charge");
      }
    }
  }
  return { valid: !errors.length, errors };
}
