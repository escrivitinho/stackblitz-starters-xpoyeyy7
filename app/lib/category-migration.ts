// Classificação automática pelas regras da planilha Excel e migração de dados antigos.
import { type Category } from "../categories-manager";
import { excelRules } from "../classification-preview";
import { type Transaction } from "../transactions";
import { normalizeKey } from "./text";

export function mergeExcelCategories(existing: Category[]): Category[] {
  const merged = existing.map(category => ({ ...category, subcategories: [...category.subcategories] }));
  for (const [, name, sub, type] of excelRules) {
    let category = merged.find(item => item.type === type && normalizeKey(item.name) === normalizeKey(name));
    if (!category) {
      category = { id: "excel-category-" + merged.length + "-" + type, name, type, subcategories: [] };
      merged.push(category);
    }
    if (sub && !category.subcategories.some(item => normalizeKey(item.name) === normalizeKey(sub))) {
      category.subcategories.push({ id: "excel-sub-" + category.id + "-" + category.subcategories.length, name: sub });
    }
  }
  return merged;
}
export function classifyExcelTransaction(transaction: Transaction, categories: Category[]): Transaction {
  if (transaction.type === "transfer" || transaction.internalTransferPairId || transaction.source === "manual") return transaction;
  const isPlaceholder = !transaction.categoryId || normalizeKey(transaction.group) === "outros";
  if (!isPlaceholder) return transaction;
  const matches = excelRules.filter(([keyword,, ,type]) => type === transaction.type && normalizeKey(transaction.description).includes(normalizeKey(keyword)));
  if (!matches.length || new Set(matches.map(([,category,sub]) => normalizeKey(category)+"|"+normalizeKey(sub))).size !== 1) return transaction;
  const [,categoryName,subName] = [...matches].sort((a,b)=>b[0].length-a[0].length)[0];
  const category = categories.find(item => item.type === transaction.type && normalizeKey(item.name) === normalizeKey(categoryName));
  const subcategory = category?.subcategories.find(item => normalizeKey(item.name) === normalizeKey(subName));
  if (!category || !subcategory) return transaction;
  return { ...transaction, categoryId: category.id, subcategoryId: subcategory.id, group: category.name, subcategory: subcategory.name };
}

export function normalizeCategories(value: Category[]): Category[] {
  return value.map((category) => ({
    ...category,
    subcategories: category.subcategories.map((subcategory, index) =>
      typeof subcategory === "string"
        ? { id: `${category.id}-legacy-${index}`, name: subcategory }
        : subcategory
    ),
  }));
}

export function migrateTransactions(items: Transaction[], categories: Category[]): Transaction[] {
  return items.map((transaction) => {
    if (transaction.internalTransferPairId) return { ...transaction, categoryId: undefined, subcategoryId: undefined, group: "Transferências", subcategory: "Transferência entre contas", isReimbursement: false };
    const category = categories.find((item) =>
      item.id === transaction.categoryId ||
      (item.type === transaction.type && item.name === transaction.group)
    );
    const subcategory = category?.subcategories.find((item) =>
      item.id === transaction.subcategoryId || item.name === transaction.subcategory
    );
    return {
      ...transaction,
      categoryId: category?.id ?? transaction.categoryId,
      subcategoryId: subcategory?.id ?? transaction.subcategoryId,
    };
  });
}
