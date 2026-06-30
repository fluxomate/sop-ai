// Shared SOP category taxonomy. The agency codes every SOP "SOP-<CAT>-<NNN>";
// these maps turn the 3-letter code into a human shelf name and back. Used by
// both the server (filename/code allocation) and the client (shelves, the
// authoring category picker), so there's a single source of truth.

export const CAT_NAMES: Record<string, string> = {
  ONB: "Onboarding",
  SAL: "Sales",
  SET: "Appointment Setting",
  ADS: "Advertising",
  CRE: "Creative",
  CSM: "Client Success",
  OPS: "Operations",
  FIN: "Finance",
};

// Reading order of the shelves.
export const CAT_ORDER = ["ONB", "SAL", "SET", "ADS", "CRE", "CSM", "OPS", "FIN"];

// Anything without a recognized code lands on the "General" shelf and is saved
// without a call number.
export const GENERAL_CAT = "GEN";

// Options offered in the authoring category picker (coded categories + General).
export const CATEGORY_OPTIONS = [
  ...CAT_ORDER.map((code) => ({ code, name: CAT_NAMES[code] })),
  { code: GENERAL_CAT, name: "General" },
];

// Codes that carry a call number (i.e. everything except General).
export const CODED_CATS = new Set(CAT_ORDER);
