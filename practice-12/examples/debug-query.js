import { buildListTasksQuery } from "../src/query-builders.js";

const filters = {
  completed: false,
  priority: null,
  categoryId: null,
  q: "",
};

const query = buildListTasksQuery(filters);

console.log("Фильтры", filters);
console.log("SQL:", query.text);
console.log("Параметры:", query.values);
