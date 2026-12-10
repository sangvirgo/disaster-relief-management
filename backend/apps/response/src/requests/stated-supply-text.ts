import { statedSupplyCategories } from '@c48/technical/text/stated-supply-categories';

/** Keep the detailed SOS private. Only conventional supply terms may be inferred from its description. */
export function statedSupplyText(items: string | null | undefined, description: string | null | undefined): string | null {
  return items?.trim() || statedSupplyCategories(description)
    .map(category => category === 'WATER' ? 'nước uống' : 'thực phẩm').join(', ') || null;
}
