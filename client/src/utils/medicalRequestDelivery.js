export const medicalRequestDeliveryOptions = [
  {
    value: "ONLINE",
    label: "Send it online",
    description: "Download your document here when it is ready.",
    icon: "download",
  },
  {
    value: "HOSPITAL_PICKUP",
    label: "Pick it up at the hospital",
    description: "Get a printed copy from the hospital.",
    icon: "folder",
  },
];

export function medicalRequestDeliveryLabel(value) {
  return medicalRequestDeliveryOptions.find((option) => option.value === value)?.label
    ?? medicalRequestDeliveryOptions[0].label;
}
