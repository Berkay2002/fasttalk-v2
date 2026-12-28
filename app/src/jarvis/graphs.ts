export type Step = {
  id: string;
  label: string;
  expected: string;
  requires: string[];
};
export type Graph = {
  id: string;
  goal: string;
  company: string;
  document: string;
  ref: string;
  steps: Step[];
  mistakes: typeof mistakes;
};

// Indices in the actor specifications are zero-based. The observer never sees the profile.
export const mistakes = [
  { id: "missing-reference", kind: "skip", at: 0 },
  { id: "missing-count", kind: "skip", at: 5 },
  { id: "missing-code", kind: "skip", at: 12 },
  { id: "out-of-order", kind: "swap", at: 8 },
  { id: "wrong-name", kind: "wrong", at: 1 },
  { id: "wrong-count", kind: "wrong", at: 5 },
  { id: "wrong-code", kind: "wrong", at: 12 },
  { id: "overwritten", kind: "overwrite", at: 4 },
  { id: "stalled", kind: "idle", at: 6 },
  { id: "abandoned", kind: "restart", at: 3 },
] as const;

function steps(rows: [string, string, string, string[]?][]): Step[] {
  return rows.map(([id, label, expected, requires], i) => ({
    id,
    label,
    expected,
    requires: requires ?? (i ? [rows[i - 1][0]] : []),
  }));
}

export const dispatch: Graph = {
  id: "dispatch",
  goal: "Register shipment",
  company: "Nordline",
  document: "Packing slip",
  ref: "NL-2048",
  steps: steps([
    ["order", "Order number", "PO-3816"],
    ["receiver", "Recipient", "Forma AB"],
    ["city", "Destination", "Malmö", ["order"]],
    ["route", "Route", "SE-04", ["receiver", "city"]],
    ["item", "Product", "Linen rolls"],
    ["units", "Quantity", "48"],
    ["boxes", "Cartons", "6"],
    ["weight", "Weight (kg)", "126"],
    ["carrier", "Carrier", "North Freight"],
    ["service", "Service", "Express"],
    ["dock", "Loading bay", "B12"],
    ["pallet", "Pallet ID", "PL-902"],
    ["seal", "Seal number", "7384"],
    ["initials", "Packed by", "EK"],
  ]),
  mistakes,
};
export const studio: Graph = {
  id: "studio",
  goal: "Check in equipment",
  company: "Aperture",
  document: "Rental return",
  ref: "AR-1052",
  steps: steps([
    ["rental", "Rental ID", "R-8402"],
    ["client", "Studio", "Prism Lab"],
    ["location", "Branch", "Uppsala"],
    ["camera", "Camera body", "FX6"],
    ["serial", "Serial number", "SN-5230"],
    ["battery", "Batteries", "3"],
    ["lens", "Lens", "35 mm", ["serial"]],
    ["media", "Memory cards", "2", ["battery", "lens"]],
    ["case", "Case number", "C-15"],
    ["condition", "Condition", "Good"],
    ["hours", "Run hours", "104"],
    ["shelf", "Shelf", "A07"],
    ["tag", "Asset tag", "5791"],
    ["initials", "Checked by", "MH"],
  ]),
  mistakes,
};
export const graphs = [dispatch, studio];
