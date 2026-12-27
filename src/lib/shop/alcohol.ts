const alcoholTerms = /\b(alcohol|alcoholic|liquor|beer|lager|ale|cider|wine|champagne|spirits?|vodka|whisky|whiskey|gin|rum|brandy|tequila|cocktails?|liqueurs?|cognac)\b/i;
const nonAlcoholTerms = /\b(glass(?:es)?|goblets?|openers?|corkscrews?|racks?|barware|coasters?|mixers?|decanters?)\b/i;

export function isAlcoholicShopText(value: string) {
  return !nonAlcoholTerms.test(value) && alcoholTerms.test(value);
}
