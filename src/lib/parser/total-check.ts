import type { ParsedItem, ParsedReceipt, ParsedTotals } from "./types";

/** What `checkTotal` does with an emptied total, for the edit screen. README.md shows the same text with a table. */
export const EMPTY_TOTAL_HELP =
  "합계를 비워 두면 품목 합계에서 할인을 빼고 따로 붙는 소비세(外税)를 더해 채웁니다. 사진에서 읽은 영수증은 이 계산이 고치기 전이나 고친 뒤에 읽은 합계와 같을 때만 채우고, 그 밖에는 합계를 직접 입력해야 합니다. 직접 입력하는 영수증에 소비세를 적었으면 합계도 적어 주세요.";

export const itemSum = (items: ParsedItem[]) => items.reduce((sum, item) => sum + item.price, 0);

/** Item sum with the receipt-level discount and, when the prices exclude it (外税), the tax. */
export function totalFromItems(items: ParsedItem[], { discount = 0, tax = 0, taxIncluded }: ParsedTotals): number {
  return itemSum(items) + discount + (taxIncluded === false ? tax : 0);
}

/** Whether `high` is `low` with an 8 to 10% tax on top. */
export const isApartByTax = (low: number | undefined, high: number | undefined) =>
  low !== undefined && high !== undefined && high >= low * 1.08 - 1 && high <= low * 1.1 + 1;

const near = (a: number, b: number | undefined) => b !== undefined && Math.abs(a - b) <= 1;

type Amounts = Pick<ParsedReceipt, "items" | "totals">;

/** Whether the tax is 8 to 10% of the prices, give or take a yen for every item it was rounded on. */
function isTaxInRange({ items, totals: { tax = 0, taxIncluded, discount = 0 } }: Amounts) {
  const charged = itemSum(items) + discount;
  const slack = Math.max(2, items.length);
  const low = taxIncluded === false ? charged * 0.08 : (charged * 8) / 108;
  const high = taxIncluded ? (charged * 10) / 110 : charged * 0.1;
  return tax >= low - slack && tax <= high + slack;
}

export interface TotalCheck {
  /** Amounts that contradict each other. */
  warnings: string[];
  /** Whether the items lead to the 小計 or the 合計. Undefined when they are apart by as much as a tax that was not read. */
  itemsAddUp: boolean | undefined;
  /** Whether the 小計, or the items without one, and the tax lead to the 合計. */
  agrees: boolean;
  /** Why `totalFromItems` cannot stand in for the 合計, or null when it is exactly the 合計. */
  unconfirmed: string | null;
}

/** The one place that judges whether the items, the 小計, the tax and the 合計 fit together. */
export function checkTotal({ items, totals }: Amounts): TotalCheck {
  const { subtotal, tax, taxByRate, taxIncluded, total, discount = 0 } = totals;
  const sum = itemSum(items);
  const warnings: string[] = [];

  /** Whether `amount` leads to the 合計: as it is, with the tax on top, or with the tax of one rate on top. */
  const reachesTotal = (amount: number) => {
    if (total === undefined) return false;
    if (tax === undefined) return total >= amount + discount - 1 && total <= (amount + discount) * 1.1 + 1;
    const added = taxIncluded === false ? [tax] : [0, tax, ...(taxIncluded ? [] : Object.values(taxByRate ?? {}))];
    return added.some((extra) => near(amount + discount + extra, total));
  };

  let itemsAddUp: boolean | undefined =
    near(sum, subtotal) ||
    near(sum + discount, subtotal) ||
    near(sum + discount, total) ||
    (tax !== undefined && reachesTotal(sum));
  // Without a 小計 only the size of the difference tells that it is a tax.
  if (!itemsAddUp && subtotal === undefined && tax === undefined && taxIncluded === false && isApartByTax(sum + discount, total)) {
    itemsAddUp = undefined;
  }
  if (items.length === 0) {
    warnings.push("품목을 한 줄도 읽지 못했습니다.");
  } else if (itemsAddUp === false) {
    const target = subtotal ?? total;
    warnings.push(
      target === undefined
        ? "소계/합계를 찾지 못해 품목 합계를 검증하지 못했습니다."
        : `품목 합계(${sum + discount}엔)가 영수증의 소계/합계(${target}엔)와 맞지 않습니다.`,
    );
  }

  // Without a 小計 the items stand in for it, unless they were already warned about.
  const agrees =
    total !== undefined &&
    (subtotal === undefined ? !itemsAddUp || tax === undefined || reachesTotal(sum) : reachesTotal(subtotal));
  if (total === undefined) {
    warnings.push("합계 금액을 찾지 못했습니다.");
  } else if (!agrees) {
    warnings.push("소계와 소비세를 더한 값이 합계와 다릅니다.");
  } else if (tax && taxIncluded !== false && itemsAddUp && !isTaxInRange({ items, totals })) {
    warnings.push(`소비세(${tax}엔)가 품목 금액의 8~10%와 맞지 않습니다.`);
  }

  let unconfirmed: string | null = null;
  if (totalFromItems(items, totals) !== total) {
    if (tax && taxIncluded === undefined) unconfirmed = "소비세가 품목 금액에 들어 있는지 알 수 없어";
    else if (total === undefined) unconfirmed = "영수증에서 읽은 합계가 없어";
    else if (tax === undefined && taxIncluded === false) unconfirmed = "따로 붙는 소비세가 비어 있어";
    else unconfirmed = "읽은 금액끼리 맞지 않아";
  }
  return { warnings, itemsAddUp, agrees, unconfirmed };
}
