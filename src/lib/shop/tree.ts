import type { Node } from "./types";

export function browseChildren(nodes: Node[]): Node[] {
  let list = nodes.filter((node) => node.productCount > 0);
  while (list.length === 1 && list[0].children.length > 0) {
    list = list[0].children.filter((node) => node.productCount > 0);
  }
  return list;
}
