import type {
  SamCellValue,
  SamDatabaseProperty,
  SamPage,
} from "@/types/workspace";
import type { FilterCondition, FilterGroup, SortRule } from "@/types/database";
import {
  extractComparableScalar,
  isCellEmpty,
} from "@/lib/database-engine/rollups/calculator";
import { formatLocalIsoDate } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";

export function createEmptyFilterGroup(): FilterGroup {
  return {
    kind: "GROUP",
    id: "root_filter_group",
    logicalOperator: "AND",
    children: [],
  };
}

export function evaluateFilterGroup(
  group: FilterGroup | undefined | null,
  page: SamPage,
  propertiesMap: Map<string, SamDatabaseProperty>,
  rowValues: Record<string, SamCellValue>,
  resolveComputedText?: (prop: SamDatabaseProperty) => string
): boolean {
  if (!group || !Array.isArray(group.children) || group.children.length === 0) {
    return true;
  }

  const evalNode = (node: FilterCondition | FilterGroup): boolean => {
    if (node.kind === "GROUP") {
      return evaluateFilterGroup(
        node,
        page,
        propertiesMap,
        rowValues,
        resolveComputedText
      );
    }
    return evaluateCondition(
      node,
      page,
      propertiesMap.get(node.propertyId),
      rowValues[node.propertyId],
      resolveComputedText
    );
  };

  if (group.logicalOperator === "OR") {
    return group.children.some(evalNode);
  }
  return group.children.every(evalNode);
}

function evaluateCondition(
  cond: FilterCondition,
  page: SamPage,
  prop?: SamDatabaseProperty,
  cell?: SamCellValue,
  resolveComputedText?: (prop: SamDatabaseProperty) => string
): boolean {
  if (!prop) return true;

  if (cond.operator === "is_empty") {
    return isCellEmpty(page, prop, cell);
  }
  if (cond.operator === "is_not_empty") {
    return !isCellEmpty(page, prop, cell);
  }

  let rawScalar = extractComparableScalar(page, prop, cell);
  if (
    (prop.type === "FORMULA" || prop.type === "ROLLUP") &&
    resolveComputedText
  ) {
    rawScalar = resolveComputedText(prop);
  }

  // Operadores relativos de data (usam data local do usuário para evitar virar "amanhã" após 21h BRT)
  if (cond.operator.startsWith("date_")) {
    if (!rawScalar) return false;
    const rawStr = String(rawScalar).trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(rawStr);
    const d = isDateOnly ? new Date(`${rawStr}T00:00:00`) : new Date(rawStr);
    if (Number.isNaN(d.getTime())) return false;
    const now = new Date();
    const todayStr = formatLocalIsoDate(now);
    const dStr = isDateOnly ? rawStr : formatLocalIsoDate(d);

    if (cond.operator === "date_is_today") {
      return dStr === todayStr;
    }
    const diffDays = (d.getTime() - now.getTime()) / 86400000;
    if (cond.operator === "date_is_past_week") {
      return diffDays >= -7 && diffDays <= 0;
    }
    if (cond.operator === "date_is_next_week") {
      return diffDays >= 0 && diffDays <= 7;
    }
  }

  // Checkbox booleano
  if (prop.type === "CHECKBOX") {
    const boolVal = Boolean(cell?.boolean);
    const targetBool =
      cond.value === true || cond.value === "true" || cond.value === "1";
    return cond.operator === "neq" ? boolVal !== targetBool : boolVal === targetBool;
  }

  // Seleção por ID ou texto
  if (
    (prop.type === "SELECT" || prop.type === "STATUS") &&
    (cond.operator === "eq" || cond.operator === "neq")
  ) {
    const optName = prop.options.find((o) => o.id === cell?.optionId)?.name ?? "";
    const target = String(cond.value ?? "").toLowerCase();
    const match =
      cell?.optionId === cond.value || optName.toLowerCase() === target;
    return cond.operator === "eq" ? match : !match;
  }

  if (prop.type === "MULTI_SELECT") {
    const rawTarget = String(cond.value ?? "").trim();
    if (!rawTarget) return true;
    const target = rawTarget.toLowerCase();
    const ids = cell?.optionIds ?? [];
    const optNames = ids
      .map((id) => prop.options.find((o) => o.id === id)?.name?.toLowerCase() ?? "")
      .filter(Boolean);
    const exactMatch = ids.includes(rawTarget) || optNames.includes(target);
    const partialMatch =
      ids.includes(rawTarget) || optNames.some((n) => n.includes(target));
    if (cond.operator === "eq") return exactMatch;
    if (cond.operator === "neq") return !exactMatch;
    if (cond.operator === "contains") return partialMatch;
    if (cond.operator === "not_contains") return !partialMatch;
  }

  // Comparações numéricas / datas
  if (
    prop.type === "NUMBER" ||
    prop.type === "AUTO_ID" ||
    prop.type === "DATE"
  ) {
    if (
      cond.value === undefined ||
      cond.value === null ||
      String(cond.value).trim() === ""
    ) {
      return true;
    }
    const valNum =
      prop.type === "DATE"
        ? rawScalar
          ? new Date(String(rawScalar)).getTime()
          : NaN
        : rawScalar === null || rawScalar === ""
          ? NaN
          : Number(rawScalar);
    const targetNum =
      prop.type === "DATE"
        ? new Date(String(cond.value)).getTime()
        : Number(cond.value);

    if (Number.isNaN(valNum) || Number.isNaN(targetNum)) return false;

    switch (cond.operator) {
      case "eq":
        return valNum === targetNum;
      case "neq":
        return valNum !== targetNum;
      case "gt":
        return valNum > targetNum;
      case "gte":
        return valNum >= targetNum;
      case "lt":
        return valNum < targetNum;
      case "lte":
        return valNum <= targetNum;
      case "between": {
        const sec =
          prop.type === "DATE"
            ? new Date(String(cond.secondaryValue ?? "")).getTime()
            : Number(cond.secondaryValue);
        if (Number.isNaN(sec)) return valNum >= targetNum;
        return valNum >= Math.min(targetNum, sec) && valNum <= Math.max(targetNum, sec);
      }
    }
  }

  const strVal = String(rawScalar ?? "").toLowerCase();
  const strTarget = String(cond.value ?? "").toLowerCase();

  switch (cond.operator) {
    case "eq":
      return strVal === strTarget;
    case "neq":
      return strVal !== strTarget;
    case "contains":
      return strVal.includes(strTarget);
    case "not_contains":
      return !strVal.includes(strTarget);
    case "starts_with":
      return strVal.startsWith(strTarget);
    case "ends_with":
      return strVal.endsWith(strTarget);
    default:
      return true;
  }
}

export function sortDatabaseItems(
  items: SamPage[],
  sorts: SortRule[],
  propertiesMap: Map<string, SamDatabaseProperty>,
  cellValues: Record<string, Record<string, SamCellValue>>,
  resolveComputedScalar?: (page: SamPage, prop: SamDatabaseProperty) => string | number | null
): SamPage[] {
  if (!sorts || sorts.length === 0) {
    return [...items].sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
  }

  return [...items].sort((a, b) => {
    for (const rule of sorts) {
      const prop = propertiesMap.get(rule.propertyId);
      if (!prop) continue;

      const valA =
        (prop.type === "FORMULA" || prop.type === "ROLLUP") &&
        resolveComputedScalar
          ? resolveComputedScalar(a, prop)
          : extractComparableScalar(a, prop, cellValues[a.id]?.[prop.id]);

      const valB =
        (prop.type === "FORMULA" || prop.type === "ROLLUP") &&
        resolveComputedScalar
          ? resolveComputedScalar(b, prop)
          : extractComparableScalar(b, prop, cellValues[b.id]?.[prop.id]);

      if (valA === valB) continue;
      if (valA === null || valA === "") return 1;
      if (valB === null || valB === "") return -1;

      let cmp = 0;
      if (typeof valA === "number" && typeof valB === "number") {
        cmp = valA - valB;
      } else {
        cmp = String(valA).localeCompare(String(valB), "pt-BR", {
          numeric: true,
        });
      }
      if (cmp !== 0) {
        return rule.direction === "asc" ? cmp : -cmp;
      }
    }
    return compareSortOrder(a.sortOrder, b.sortOrder);
  });
}
