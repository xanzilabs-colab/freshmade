export const ELECTRONICS_ACCESSORY_GROUPS = [
  {
    slug: "charging-power",
    name: "Charging & Power",
    productTypes: [
      "Wall Adapter", "USB-C Cable", "Lightning Cable", "Micro-USB Cable",
      "Multi-Connector USB Cable", "Power Bank", "Car Charger", "Extension Cord", "Multi-Plug",
    ],
  },
  {
    slug: "audio-speakers",
    name: "Audio & Speakers",
    productTypes: [
      "Bluetooth Speaker", "Wired Earphones", "Wireless Earbuds",
      "Over-Ear Headphones", "AUX Cable", "AUX Adapter",
    ],
  },
  {
    slug: "phone-protection-mounts",
    name: "Phone Protection & Mounts",
    productTypes: [
      "Phone Case", "Screen Protector", "Ring Light", "Tripod", "Car Phone Holder",
    ],
  },
  {
    slug: "storage-gaming-pc",
    name: "Storage, Gaming & PC",
    productTypes: [
      "Memory Card (SD)", "Flash Drive", "OTG Adapter", "Gaming Controller",
      "Computer Mouse", "Keyboard",
    ],
  },
  {
    slug: "small-appliances-lighting",
    name: "Small Appliances & Lighting",
    productTypes: [
      "Rechargeable LED Bulb", "Emergency Lantern", "Hair Clipper / Trimmer",
      "Electric Kettle", "Iron",
    ],
  },
] as const;

export type ElectronicsGroup = typeof ELECTRONICS_ACCESSORY_GROUPS[number];
export type ElectronicsGroupSlug = ElectronicsGroup["slug"];

export function normalizeElectronicsBrand(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function electronicsProductTitle(brand: string, model: string, productType: string) {
  return [normalizeElectronicsBrand(brand), model.trim(), productType]
    .filter(Boolean)
    .join(" ");
}

export function electronicsTypesForGroup(groupSlug?: string | null) {
  if (groupSlug) {
    return ELECTRONICS_ACCESSORY_GROUPS.find((group) => group.slug === groupSlug)?.productTypes ?? [];
  }
  return ELECTRONICS_ACCESSORY_GROUPS.flatMap((group) => group.productTypes);
}
