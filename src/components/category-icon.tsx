import Image from "next/image";

type CategoryIconProps = {
  name?: string | null;
  className?: string;
};

function marketIconKind(name: string | null | undefined) {
  const category = name?.toLowerCase() ?? "";
  if (category.includes("motor") || category.includes("automotive")) return "motor";
  if (category.includes("kota")) return "kotas";
  if (category.includes("braai") || category.includes("shisanyama")) return "braai";
  if (category.includes("burger")) return "burgers";
  if (category.includes("pizza")) return "pizza";
  if (category.includes("vetkoek")) return "vetkoek";
  if (category.includes("breakfast")) return "breakfast";
  if (category.includes("seafood")) return "seafood";
  if (category.includes("sandwich")) return "sandwiches";
  if (category.includes("ice") || category.includes("frozen")) return "icecream";
  if (category.includes("sweet") || category.includes("dessert")) return "sweets";
  if (category.includes("bake") || category.includes("bread")) return "bakes";
  if (category.includes("garden") || category.includes("produce") || category.includes("fruit")) return "garden";
  if (category.includes("drink") || category.includes("alcohol") || category.includes("liquor")) return "drinks";
  if (category.includes("chicken") || category.includes("livestock") || category.includes("offal") || category.includes("meat")) return "chicken";
  return "hot";
}

export function MarketCategoryIllustration({ name, className }: CategoryIconProps) {
  const category = name?.toLowerCase() ?? "";
  const categoryImages: Record<string, string> = {
    desserts: "/assets/categories/Desserts-2.webp",
    kotas: "/assets/categories/Kotas-2.webp",
    drinks: "/assets/categories/Drinks.webp",
    frozen: "/assets/categories/Frozen-Treats.webp",
    "frozen treats": "/assets/categories/Frozen-Treats.webp",
    alcohol: "/assets/categories/Liquor.webp",
    liquor: "/assets/categories/Liquor.webp",
    "liquor stores": "/assets/categories/Liquor.webp",
    chips: "/assets/categories/Chips.webp",
    wings: "/assets/categories/Wings.webp",
    livestock: "/assets/categories/Livestock.webp",
    "live chickens": "/assets/categories/Live-Chickens.webp",
    hubbly: "/assets/categories/Hubbly.webp",
    shisha: "/assets/categories/Hubbly.webp",
    parcel: "/assets/categories/parcel.webp",
    shisanyama: "/assets/categories/Shisanyama.webp",
    plates: "/assets/categories/Plates.webp",
    baked: "/assets/categories/Baked.webp",
    burgers: "/assets/categories/Burgers.webp",
    grocery: "/assets/categories/Grocery.webp",
    groceries: "/assets/categories/Grocery.webp",
    spaza: "/assets/categories/Grocery.webp",
    "spaza shops": "/assets/categories/Grocery.webp",
    "groceries & fresh produce": "/assets/categories/Grocery.webp",
    garden: "/assets/categories/Garden.webp",
  };
  const image = categoryImages[category] ?? null;
  if (image) {
    const imageClass = `${className ?? ""} cm-category-image--${category.replaceAll(" ", "-")}`.trim();
    return <Image className={imageClass} src={image} alt="" width={64} height={64} unoptimized />;
  }
  const kind = marketIconKind(name);
  return <svg className={className} viewBox="0 0 64 64" fill="none" stroke="#4a2f1d" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "kotas" && <>
      <g fill="#ffd24a"><rect x="19" y="8" width="5" height="22" rx="2" transform="rotate(-8 21 19)" /><rect x="29" y="6" width="5" height="24" rx="2" /><rect x="39" y="9" width="5" height="21" rx="2" transform="rotate(9 41 19)" /></g>
      <path d="M9 32Q9 26 15 26H49Q55 26 55 32V46Q55 55 46 55H18Q9 55 9 46Z" fill="#e8b068" /><path d="M15 40H49" stroke="#c98a45" /><path d="M8 30q4-8 8-2t8-2 8 2 8-2 8 2 8-2v8H8Z" fill="#006060" /><path d="M12 38H52V42L46 42L43 47L40 42H12Z" fill="#ffc93c" />
    </>}
    {kind === "hot" && <>
      <path d="M24 24q-5-5 0-9t0-9M33 22q-5-5 0-9t0-9M42 24q-5-5 0-9t0-9" stroke="#9aa5ad" strokeWidth="2.4" /><ellipse cx="32" cy="43" rx="27" ry="13" fill="#fff" /><ellipse cx="32" cy="42" rx="19" ry="8.5" fill="#eef2f4" /><ellipse cx="25" cy="39" rx="9" ry="6" fill="#fff3cf" /><ellipse cx="39" cy="40" rx="8.5" ry="5.5" fill="#b9532b" /><path d="M35 38q3-2 6 0" stroke="#e58b5c" strokeWidth="1.8" /><circle cx="30" cy="46" r="3.2" fill="#006060" /><circle cx="36" cy="47" r="2.6" fill="#004F50" />
    </>}
    {kind === "motor" && <>
      <path d="M11 35h5l4-9h16l6 9h6a6 6 0 0 1 6 6v5H7v-5a6 6 0 0 1 4-6Z" fill="#dbe8e6" />
      <path d="m23 29-3 6h17l-4-6z" fill="#fff" />
      <circle cx="17" cy="45" r="5" fill="#384b49" /><circle cx="43" cy="45" r="5" fill="#384b49" />
      <path d="M9 35h8m28 0h8M27 8l-6 10h7l-4 9 12-14h-7l4-5z" fill="#f3c45d" stroke="#94702b" />
    </>}
    {kind === "bakes" && <>
      <path d="M5 45Q5 19 32 16Q59 19 59 45Q51 53 45 45Q39 55 32 47Q25 55 19 45Q13 53 5 45Z" fill="#f2a93b" /><path d="M20 24L22 44M32 18V46M44 24L42 44" stroke="#b96f1c" /><path d="M14 30q3-6 9-8" stroke="#ffd98a" strokeWidth="2.4" />
    </>}
    {kind === "garden" && <>
      <path d="M44 16L56 22L38 54Q36 56 35 52Z" fill="#ff8a2a" /><path d="m47 27 4 2m-8 6 4 2m-7 6 4 2" stroke="#c75d10" strokeWidth="1.8" /><path d="M44 16q-3-8 2-10M44 16q2-8 9-8M44 16q8-1 10 4" fill="#006060" /><circle cx="24" cy="41" r="16" fill="#ef4b3f" /><path d="m24 26-7 3 5 0 2-5 2 5 5 0-7-3Z" fill="#004F50" /><path d="M15 38q2-6 7-7" stroke="#ff9a90" strokeWidth="2.4" />
    </>}
    {kind === "drinks" && <>
      <path d="M35 18L39 6H47" stroke="#3aa0ff" strokeWidth="3" /><path d="M19 23H45L42 54Q42 57 39 57H25Q22 57 22 54Z" fill="#fff" /><path d="M20.5 33H43.5L42 54Q42 57 39 57H25Q22 57 22 54Z" fill="#ff9a3c" /><rect x="28" y="38" width="6" height="6" rx="1.5" fill="#fff" transform="rotate(12 31 41)" /><rect x="17" y="17" width="30" height="7" rx="3.5" fill="#e63946" />
    </>}
    {kind === "burgers" && <>
      <path d="M11 28q2-17 21-17t21 17z" fill="#eeab52" /><path d="M10 33q6 6 11 0t11 0t11 0t11 0" fill="#006060" /><rect x="11" y="38" width="42" height="8" rx="4" fill="#8a4b2a" /><path d="M12 50h40q-1 6-9 6H21q-8 0-9-6z" fill="#eeab52" />
    </>}
    {kind === "chicken" && <>
      <path d="M25 39Q15 29 24 17q10-12 23-3q10 11 0 23q-9 10-19 6l-8 8z" fill="#d9822b" /><circle cx="17" cy="50" r="5" fill="#fff7e8" /><circle cx="23" cy="55" r="4" fill="#fff7e8" />
    </>}
    {kind === "braai" && <>
      <path d="M13 31h38q-3 17-19 17T13 31z" fill="#5b5350" /><path d="m22 47-6 11m26-11 6 11M10 31h44" /><path d="M24 24q-6-7 1-14M33 25q-7-8 1-18M42 24q-5-6 1-13" stroke="#e8622a" />
    </>}
    {kind === "pizza" && <>
      <path d="M10 17q22-12 44 0L32 57z" fill="#ffd45c" /><path d="M10 17q22-12 44 0l-4 7q-18-9-36 0z" fill="#e0a054" /><g fill="#d6452f"><circle cx="25" cy="29" r="4" /><circle cx="40" cy="30" r="4" /><circle cx="32" cy="43" r="4" /></g>
    </>}
    {kind === "vetkoek" && <>
      <path d="M9 34q0-18 23-18t23 18H9z" fill="#d99245" /><path d="M11 34q10 9 21 3t21-3" fill="#b5522f" /><path d="M9 38q8 7 23 5t23-5q-2 15-23 15T9 38z" fill="#e7a85a" />
    </>}
    {kind === "breakfast" && <>
      <path d="M12 30q2-18 22-15q20 1 20 19q-2 19-23 17q-22-2-19-21z" fill="#fff" /><circle cx="33" cy="33" r="10" fill="#ffb81f" /><path d="M29 30q2-3 5-2" stroke="#fff" />
    </>}
    {kind === "seafood" && <>
      <path d="M8 33q16-22 38-5l11-9v28l-11-9q-22 17-38-5z" fill="#67a9d6" /><circle cx="19" cy="30" r="2.5" fill="#4a2f1d" /><path d="M30 24q6 9 0 19" />
    </>}
    {kind === "sandwiches" && <>
      <path d="M8 47 32 12l24 35z" fill="#f0c67e" /><path d="M8 47q6 6 12 1t12 0t12 0t12-1" fill="#006060" /><path d="M11 52h42v5H11z" fill="#e8a65a" /><circle cx="31" cy="33" r="5" fill="#d6452f" />
    </>}
    {kind === "sweets" && <>
      <path d="M18 36h28l-4 21H22z" fill="#8ec5c0" /><path d="M13 36q0-9 9-10q1-11 11-11t10 11q9 1 8 10z" fill="#f48fb1" /><circle cx="33" cy="12" r="5" fill="#d6452f" />
    </>}
    {kind === "icecream" && <>
      <path d="M20 31h24L32 58z" fill="#e0a054" /><path d="M17 31q-3-11 7-13q2-11 13-9t9 11q8 3 3 11z" fill="#ffc1d3" /><path d="m26 38 10 9m2-9-9 9" />
    </>}
  </svg>;
}

function iconKind(name: string | null | undefined) {
  const category = name?.toLowerCase() ?? "";
  if (category.includes("kota")) return "kotas";
  if (category.includes("hot") || category.includes("fast food") || category.includes("burger") || category.includes("pizza") || category.includes("grill") || category.includes("restaurant") || category.includes("takeaway")) return "hot";
  if (category.includes("bake") || category.includes("bread") || category.includes("cake") || category.includes("dessert") || category.includes("ice cream")) return "bakes";
  if (category.includes("livestock") || category.includes("meat")) return "livestock";
  if (category.includes("chicken") || category.includes("seafood") || category.includes("butcher")) return "livestock";
  if (category.includes("garden") || category.includes("fresh") || category.includes("produce") || category.includes("fruit") || category.includes("salad")) return "produce";
  if (category.includes("drink") || category.includes("snack") || category.includes("coffee") || category.includes("liquor")) return "drinks";
  if (category === "all") return "all";
  return "food";
}

export function CategoryIcon({ name, className = "h-5 w-5" }: CategoryIconProps) {
  const kind = iconKind(name);
  return <svg className={className} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "kotas" && <><path d="M4 10a8 5.5 0 0 1 16 0z" /><path d="M3 13h18M5 13l1.5 3 2-3 2 3 2-3 2 3 2-3M5 19h14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" /></>}
    {kind === "hot" && <><path d="M3 12h18a9 9 0 0 1-18 0Z" /><path d="M8 8c0-1.5 1.5-1.5 1.5-3M13 8c0-1.5 1.5-1.5 1.5-3" /></>}
    {kind === "bakes" && <><path d="M4 13c0-4.2 3.6-7.5 8-7.5s8 3.3 8 7.5v5H4z" /><path d="M8 11c.5-1.2 1.2-2 2.2-2.6M12 10c.5-1.2 1.2-2 2.2-2.6M7 15h.01M12 15h.01M17 15h.01" /></>}
    {kind === "produce" && <><path d="M20 4C11 4 5 7.3 5 13c0 3.3 2.5 5.5 5.5 5.5C16.2 18.5 20 12.5 20 4Z" /><path d="M4 21c2.5-5.5 6-8.5 11-11" /><path d="M12.5 8.5c.2-2-1.1-3.4-3-4" /></>}
    {kind === "livestock" && <><path d="M5 10 3 7l4 1 2-2h6l2 2 4-1-2 3v6a2 2 0 0 1-2 2h-1v2h-2v-2h-4v2H8v-2H7a2 2 0 0 1-2-2z" /><path d="M9 11h.01M15 11h.01M10 15c1.2.8 2.8.8 4 0" /></>}
    {kind === "drinks" && <><path d="M5 4h14l-1.3 15H6.3L5 4Z" /><path d="M7 8h10M9 4V2m6 2V2M9 12h6" /></>}
    {kind === "all" && <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>}
    {kind === "food" && <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4.5" /><path d="M4 4v5m-2-5v3m4-3v3M20 4v6m0 0c-1.5 0-2.5-1-2.5-2.5V4" /></>}
  </svg>;
}
