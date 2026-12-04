import { Router } from 'express';
import { ApiError } from './errors.js';
import { requireTask } from './task-resource.js';
import { parseFilters } from './validation.js';
import { registerWriteRoutes } from './write-routes.js';

function methodNotAllowed(allow) {
  return (req, res, next) => {
    res.set('Allow', allow);
    next(new ApiError(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.'));
  };
}

export function createRouter(store) {
  const router = Router({ caseSensitive: true });

  router.get('/health', (req, res) => {
    res.json({ data: { status: 'ok' } });
  });

  router.get('/categories', (req, res) => {
    const data = store.listCategories();
    res.json({ data, meta: { total: data.length } });
  });

  router.get('/tasks', (req, res) => {
    const filters = parseFilters(new URL(req.originalUrl, 'http://localhost').searchParams);
    const data = store.listTasks(filters);
    res.json({ data, meta: { total: data.length, filters } });
  });

  router.get('/tasks/:id', requireTask(store), (req, res) => {
    res.json({ data: req.task });
  });

  router.post('/debug/reset', (req, res) => {
    res.json({ data: store.reset() });
  });

  registerWriteRoutes(router, store);

  router.all('/health', methodNotAllowed('GET, HEAD, OPTIONS'));
  router.all('/categories', methodNotAllowed('GET, HEAD, OPTIONS'));
  router.all('/tasks', methodNotAllowed('GET, HEAD, POST, OPTIONS'));
  router.all('/tasks/:id', methodNotAllowed('GET, HEAD, PATCH, DELETE, OPTIONS'));
  router.all('/debug/reset', methodNotAllowed('POST, OPTIONS'));

  return router;
}
