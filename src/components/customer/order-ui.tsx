import { displayProductName } from "@/lib/product-display";

export function OrderThumb({ name, imageUrl, className }: { name?: string | null; imageUrl?: string | null; className?: string }) {
  return <span className={`cm-oth${className ? ` ${className}` : ""}`} aria-hidden="true">
    {imageUrl
      ? <img src={imageUrl} alt="" />
      : displayProductName(name ?? "F").charAt(0).toUpperCase()}
  </span>;
}

export function OrderPinCard({ pin, collection }: { pin: string; collection: boolean }) {
  return <div className="cm-pincard">
    <small>{collection ? "COLLECTION PIN" : "DROP-OFF PIN"}</small>
    <div className="cm-pin" aria-label={`${collection ? "Collection" : "Drop-off"} PIN ${pin.split("").join(" ")}`}>
      {pin.split("").map((c, i) => <i key={i}>{c}</i>)}
    </div>
    <p>{collection ? "Show this PIN at the counter when you collect." : "Give this PIN to your driver when they arrive. Don’t share it before then."}</p>
  </div>;
}