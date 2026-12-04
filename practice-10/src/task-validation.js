import { ApiError } from "./errors.js";

const PRIORITIES = new Set(["low", "medium", "high"]);
const ALLOWED = new Set(["title", "priority", "categoryId", "completed"]);
const REQUIRED_POST = ["title", "priority", "categoryId"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateTaskInput(
  value,
  { partial = false, categoryIds } = {},
) {
  if (!isPlainObject(value)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Тело должно быть JSON-объектом.",
      {
        body: "Ожидается объект.",
      },
    );
  }

  const details = Object.create(null);
  const keys = Object.keys(value);

  // Неизвестные поля (включая id)
  for (const key of keys) {
    if (!ALLOWED.has(key) && key !== "id") {
      details[key] = "Неизвестное поле.";
    }
  }
  // id запрещён всегда
  if (Object.hasOwn(value, "id")) {
    details.id = "Поле id назначается сервером.";
  }

  // POST: completed запрещён; обязательные поля
  if (!partial) {
    if (Object.hasOwn(value, "completed")) {
      details.completed = "Поле completed задаётся сервером.";
    }
    for (const name of REQUIRED_POST) {
      if (!Object.hasOwn(value, name)) {
        details[name] = "Поле обязательно.";
      }
    }
  } else if (keys.length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "Пустой объект PATCH.", {
      body: "Нужно хотя бы одно поле.",
    });
  }

  const result = {};

  // title
  if (Object.hasOwn(value, "title")) {
    const title = value.title;
    if (typeof title !== "string") {
      details.title = "Название должно быть строкой.";
    } else {
      const trimmed = title.trim();
      if (trimmed.length < 1 || trimmed.length > 100) {
        details.title = "Название должно содержать от 1 до 100 символов.";
      } else {
        result.title = trimmed;
      }
    }
  }

  // priority
  if (Object.hasOwn(value, "priority")) {
    const priority = value.priority;
    if (typeof priority !== "string" || !PRIORITIES.has(priority)) {
      details.priority = "Приоритет должен быть low, medium или high.";
    } else {
      result.priority = priority;
    }
  }

  // categoryId
  if (Object.hasOwn(value, "categoryId")) {
    const categoryId = value.categoryId;
    if (
      typeof categoryId !== "number" ||
      !Number.isSafeInteger(categoryId) ||
      categoryId <= 0
    ) {
      details.categoryId = "categoryId должен быть положительным целым числом.";
    } else if (!(categoryIds instanceof Set) || !categoryIds.has(categoryId)) {
      details.categoryId = "Неизвестная категория.";
    } else {
      result.categoryId = categoryId;
    }
  }

  // completed
  if (Object.hasOwn(value, "completed")) {
    const completed = value.completed;
    if (typeof completed !== "boolean") {
      details.completed = "completed должен быть boolean.";
    } else {
      result.completed = completed;
    }
  }

  if (Object.keys(details).length > 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Данные не прошли проверку.",
      details,
    );
  }

  return result;
}
