import type {
  SamCellValue,
  SamDatabaseProperty,
  SamPage,
} from "@/types/workspace";
import type {
  RollupAggregation,
  TableColumnCalculation,
} from "@/types/database";
import { formatLocalIsoDate } from "@/lib/utils/cn";

export function extractComparableScalar(
  page: SamPage,
  prop: SamDatabaseProperty,
  cell?: SamCellValue
): string | number | boolean | null {
  switch (prop.type) {
    case "TITLE":
      return page.title || "";
    case "AUTO_ID":
      return page.autoIdNumber ?? null;
    case "CREATED_TIME":
      return page.createdAt;
    case "LAST_EDITED_TIME":
      return page.updatedAt;
    case "CREATED_BY":
      return page.createdById;
    case "LAST_EDITED_BY":
      return page.lastEditedById;
    case "NUMBER":
      return typeof cell?.number === "number" ? cell.number : null;
    case "CHECKBOX":
      return Boolean(cell?.boolean);
    case "DATE":
      return cell?.dateStart ?? null;
    case "SELECT":
    case "STATUS": {
      if (!cell?.optionId) return null;
      const opt = prop.options.find((o) => o.id === cell.optionId);
      return opt?.name ?? null;
    }
    case "MULTI_SELECT": {
      if (!cell?.optionIds?.length) return null;
      return cell.optionIds
        .map((id) => prop.options.find((o) => o.id === id)?.name)
        .filter(Boolean)
        .join(", ");
    }
    case "PERSON":
      return cell?.userIds?.length ? cell.userIds.join(", ") : null;
    case "FILES":
      return cell?.files?.length ? cell.files.map((f) => f.name).join(", ") : null;
    case "RELATION":
      return cell?.relationPageIds?.length
        ? cell.relationPageIds.join(", ")
        : null;
    default:
      return cell?.text?.trim() ? cell.text : null;
  }
}

export function isCellEmpty(
  page: SamPage,
  prop: SamDatabaseProperty,
  cell?: SamCellValue
): boolean {
  if (prop.type === "CHECKBOX") return false;
  if (prop.type === "TITLE") return !page.title?.trim();
  const scalar = extractComparableScalar(page, prop, cell);
  return scalar === null || scalar === undefined || String(scalar).trim() === "";
}

export function computeAggregation(
  aggregation: RollupAggregation | TableColumnCalculation,
  items: Array<{ page: SamPage; cell?: SamCellValue }>,
  targetProp: SamDatabaseProperty
): { numeric?: number; display: string } {
  if (aggregation === "NONE") return { display: "" };
  const total = items.length;

  if (aggregation === "COUNT_ALL") {
    return { numeric: total, display: `${total}` };
  }

  const nonEmptyItems = items.filter(
    ({ page, cell }) => !isCellEmpty(page, targetProp, cell)
  );
  const emptyCount = total - nonEmptyItems.length;

  switch (aggregation) {
    case "COUNT_EMPTY":
      return { numeric: emptyCount, display: `${emptyCount}` };
    case "COUNT_NOT_EMPTY":
    case "COUNT_VALUES":
      return {
        numeric: nonEmptyItems.length,
        display: `${nonEmptyItems.length}`,
      };
    case "PERCENT_EMPTY": {
      const pct = total === 0 ? 0 : Math.round((emptyCount / total) * 100);
      return { numeric: pct, display: `${pct}%` };
    }
    case "PERCENT_NOT_EMPTY": {
      const pct =
        total === 0 ? 0 : Math.round((nonEmptyItems.length / total) * 100);
      return { numeric: pct, display: `${pct}%` };
    }
    case "PERCENT_CHECKED": {
      const checkedCount = items.filter(({ page, cell }) => {
        if (targetProp.type === "CHECKBOX") return Boolean(cell?.boolean);
        if (targetProp.type === "STATUS") {
          const opt = targetProp.options.find((o) => o.id === cell?.optionId);
          return opt?.statusGroup === "COMPLETE";
        }
        return !isCellEmpty(page, targetProp, cell);
      }).length;
      const pct = total === 0 ? 0 : Math.round((checkedCount / total) * 100);
      return { numeric: pct, display: `${pct}%` };
    }
    case "PERCENT_UNCHECKED": {
      const res = computeAggregation("PERCENT_CHECKED", items, targetProp);
      const inv = total === 0 ? 0 : 100 - (res.numeric ?? 0);
      return { numeric: inv, display: `${inv}%` };
    }
    case "COUNT_UNIQUE": {
      const set = new Set(
        nonEmptyItems.map(({ page, cell }) =>
          String(extractComparableScalar(page, targetProp, cell))
        )
      );
      return { numeric: set.size, display: `${set.size}` };
    }
    case "SHOW_ORIGINAL": {
      const vals = nonEmptyItems.map(({ page, cell }) =>
        String(extractComparableScalar(page, targetProp, cell))
      );
      return { display: vals.join(", ") };
    }
    case "SHOW_UNIQUE": {
      const vals = Array.from(
        new Set(
          nonEmptyItems.map(({ page, cell }) =>
            String(extractComparableScalar(page, targetProp, cell))
          )
        )
      );
      return { display: vals.join(", ") };
    }
    case "EARLIEST_DATE":
    case "LATEST_DATE":
    case "DATE_RANGE_DAYS": {
      const timestamps = nonEmptyItems
        .map(({ page, cell }) => {
          const scalar = extractComparableScalar(page, targetProp, cell);
          return scalar ? new Date(String(scalar)).getTime() : NaN;
        })
        .filter((n) => !Number.isNaN(n))
        .sort((a, b) => a - b);
      if (!timestamps.length) return { display: "—" };
      const earliest = timestamps[0];
      const latest = timestamps[timestamps.length - 1];
      const formatRollupDate = (ts: number) =>
        targetProp.type === "DATE"
          ? new Date(ts).toISOString().slice(0, 10)
          : formatLocalIsoDate(new Date(ts));
      if (aggregation === "EARLIEST_DATE") {
        return { display: formatRollupDate(earliest) };
      }
      if (aggregation === "LATEST_DATE") {
        return { display: formatRollupDate(latest) };
      }
      const days = Math.round((latest - earliest) / 86400000);
      return { numeric: days, display: `${days} dias` };
    }
    default: {
      const nums = nonEmptyItems
        .map(({ page, cell }) => {
          const v = extractComparableScalar(page, targetProp, cell);
          return typeof v === "number" ? v : parseFloat(String(v));
        })
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);

      if (!nums.length) return { numeric: 0, display: "0" };
      const sum = nums.reduce((acc, n) => acc + n, 0);

      if (aggregation === "SUM") {
        return { numeric: sum, display: formatNum(sum) };
      }
      if (aggregation === "AVERAGE") {
        const avg = sum / nums.length;
        return { numeric: avg, display: formatNum(avg) };
      }
      if (aggregation === "MEDIAN") {
        const mid = Math.floor(nums.length / 2);
        const med =
          nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
        return { numeric: med, display: formatNum(med) };
      }
      if (aggregation === "MIN") {
        return { numeric: nums[0], display: formatNum(nums[0]) };
      }
      if (aggregation === "MAX") {
        const m = nums[nums.length - 1];
        return { numeric: m, display: formatNum(m) };
      }
      if (aggregation === "RANGE") {
        const r = nums[nums.length - 1] - nums[0];
        return { numeric: r, display: formatNum(r) };
      }
      return { display: "" };
    }
  }
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
