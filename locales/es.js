// Spanish (Colombia) interface copy. Keys are referenced from app.js through t("section.key").
// Placeholders use {name} and are filled by t(key, { name }).

export default {
  locale: "es-CO",

  common: {
    appName: "Banco de Grado",
    brandSub: "Opciones de grado",
    menu: "Menú",
    logout: "Cerrar sesión",
    close: "Cerrar",
    cancel: "Cancelar",
    retry: "Intentar de nuevo",
    loadError: "No pudimos cargar esta sección",
    unexpectedError: "Ocurrió un error inesperado.",
    checkFields: "Revisa los campos: {fields}",
    sent: "Enviada {date}",
    reviewed: "Revisada {date}",
    commaSeparated: "Separadas por comas",
    optional: "opcional",
    ai: "IA",
  },

  roles: { student: "Estudiante", professor: "Profesor", admin: "Administrador" },

  status: {
    available: "Disponible",
    assigned: "Asignado",
    closed: "Cerrado",
    pending: "Pendiente",
    accepted: "Aceptada",
    rejected: "Rechazada",
    withdrawn: "Retirada",
    submitted: "Entregado",
    approved: "Aprobado",
    needs_changes: "Requiere ajustes",
    overdue: "Vencido",
  },

  closureReasons: {
    accepted_elsewhere: "Retirada automáticamente: fuiste aceptado en otro tema.",
    seats_filled: "Cupos completos: el tema ya fue asignado.",
    topic_closed: "El profesor retiró este tema del banco.",
  },
};
