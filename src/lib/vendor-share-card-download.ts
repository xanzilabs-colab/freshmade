export function vendorShareCardDownloadMode(selectedCardCount: number): "individual" | "zip" {
  return selectedCardCount > 4 ? "zip" : "individual";
}
