export type GroupKey =
  | "all"
  | "groceries"
  | "butchery"
  | "drinks"
  | "liquor"
  | "hubbly"
  | "livestock"
  | "markets"
  | "motor-care"
  | "electronics";

export interface Node {
  id: string;
  name: string;
  image?: string | null;
  productCount: number;
  children: Node[];
}
