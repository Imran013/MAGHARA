/** One gift box in the index list. M4 owns the box data; until then the list is always empty. */
export interface BoxListItem {
  id: string;
  name: string;
  href: string;
  /** Number of products inside the box. */
  itemCount: number;
  /** Formatted price, ready to show. */
  price: string;
}
