import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../../src/app.js';
import { createFakeStore } from '../support/fake-store.js';
import { request, startServer } from '../support/http.js';

async function withApi(options, run) {
  const running = await startServer(createApp(options));
  try {
    await run(running.origin);
  } finally {
    await running.close();
  }
}

function json(value, method = 'POST') {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  };
}

test('health подтверждает БД и не раскрывает Express', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    const { response, body } = await request(origin, '/api/health');
    assert.equal(response.status, 200);
    assert.deepEqual(body, { data: { status: 'ok', database: 'connected' } });
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

test('GET списка применяет четыре фильтра', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    const answer = await request(
      origin,
      '/api/tasks?completed=false&priority=high&categoryId=2&q=%D0%BC%D0%BE%D0%B4%D0%B5%D0%BB%D1%8C',
    );
    assert.equal(answer.response.status, 200);
    assert.deepEqual(
      answer.body.data.map((task) => task.id),
      [4],
    );
    assert.equal(answer.body.meta.total, 1);
  });
});

test('GET по id различает неверный, отсутствующий и существующий id', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    assert.equal((await request(origin, '/api/tasks/0')).response.status, 400);
    assert.equal((await request(origin, '/api/tasks/999')).response.status, 404);
    const found = await request(origin, '/api/tasks/4');
    assert.equal(found.response.status, 200);
    assert.equal(found.body.data.title, 'Подготовить модель задач');
  });
});

test('POST → PATCH → DELETE сохраняет контракт', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    const created = await request(
      origin,
      '/api/tasks',
      json({ title: '  Проверить тесты  ', priority: 'high', categoryId: 2 }),
    );
    assert.equal(created.response.status, 201);
    assert.equal(created.body.data.title, 'Проверить тесты');
    assert.equal(created.response.headers.get('location'), `/api/tasks/${created.body.data.id}`);

    const updated = await request(
      origin,
      `/api/tasks/${created.body.data.id}`,
      json({ completed: true }, 'PATCH'),
    );
    assert.equal(updated.response.status, 200);
    assert.equal(updated.body.data.completed, true);
    assert.equal(updated.body.data.title, 'Проверить тесты');

    const deleted = await request(origin, `/api/tasks/${created.body.data.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleted.response.status, 204);
    assert.equal(deleted.body, null);
  });
});

test('debug reset доступен только при явном включении', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    assert.equal(
      (await request(origin, '/api/debug/reset', { method: 'POST' })).response.status,
      404,
    );
  });
  await withApi({ store: createFakeStore(), enableDebugReset: true }, async (origin) => {
    const answer = await request(origin, '/api/debug/reset', { method: 'POST' });
    assert.equal(answer.response.status, 200);
    assert.deepEqual(answer.body, { data: { reset: true, total: 3 } });
  });
});

test('POST отклоняет неверный media type, пустой и сломанный JSON', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    const wrongType = await request(origin, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '{"title":"X"}',
    });
    assert.equal(wrongType.response.status, 415);
    assert.equal(wrongType.body.error.code, 'UNSUPPORTED_MEDIA_TYPE');

    const empty = await request(origin, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '',
    });
    assert.equal(empty.response.status, 400);
    assert.equal(empty.body.error.code, 'INVALID_JSON');

    const broken = await request(origin, '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title": ',
    });
    assert.equal(broken.response.status, 400);
    assert.equal(broken.body.error.code, 'INVALID_JSON');
  });
});

test('валидация отклоняет неизвестное поле и несуществующую категорию без изменения данных', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    const before = await request(origin, '/api/tasks');
    const count = before.body.data.length;

    const unknownField = await request(
      origin,
      '/api/tasks',
      json({ title: 'X', priority: 'low', categoryId: 1, extra: true }),
    );
    assert.equal(unknownField.response.status, 400);
    assert.equal(unknownField.body.error.code, 'VALIDATION_ERROR');
    assert.equal(unknownField.body.error.details.extra, 'Неизвестное или запрещённое поле.');

    const missingCategory = await request(
      origin,
      '/api/tasks',
      json({ title: 'X', priority: 'low', categoryId: 99 }),
    );
    assert.equal(missingCategory.response.status, 400);
    assert.equal(missingCategory.body.error.code, 'VALIDATION_ERROR');
    assert.equal(missingCategory.body.error.details.categoryId, 'Категория не найдена.');

    const after = await request(origin, '/api/tasks');
    assert.equal(after.body.data.length, count);
  });
});

test('405 содержит Allow, а OPTIONS возвращает CORS-заголовки', async () => {
  await withApi({ store: createFakeStore() }, async (origin) => {
    const notAllowed = await request(origin, '/api/tasks', { method: 'PUT' });
    assert.equal(notAllowed.response.status, 405);
    assert.equal(notAllowed.body.error.code, 'METHOD_NOT_ALLOWED');
    assert.equal(notAllowed.response.headers.get('allow'), 'GET, HEAD, POST, OPTIONS');

    const options = await request(origin, '/api/tasks', {
      method: 'OPTIONS',
      headers: { 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(options.response.status, 204);
    assert.equal(options.response.headers.get('access-control-allow-origin'), '*');
    assert.equal(
      options.response.headers.get('access-control-allow-methods'),
      'GET, HEAD, POST, PATCH, DELETE, OPTIONS',
    );
    assert.equal(options.body, null);
  });
});

test('SQLSTATE внешнего ключа и соединения переводятся в безопасные ошибки API', async () => {
  const store = createFakeStore();
  store.createTask = async () => {
    throw Object.assign(new Error('database detail'), { code: '23503' });
  };
  await withApi({ store }, async (origin) => {
    const fkViolation = await request(
      origin,
      '/api/tasks',
      json({ title: 'X', priority: 'low', categoryId: 1 }),
    );
    assert.equal(fkViolation.response.status, 400);
    assert.equal(fkViolation.body.error.code, 'VALIDATION_ERROR');
    assert.ok(!JSON.stringify(fkViolation.body).includes('database detail'));
    assert.ok(!JSON.stringify(fkViolation.body).includes('23503'));
  });

  const brokenStore = createFakeStore();
  brokenStore.listTasks = async () => {
    throw Object.assign(new Error('connection refused'), { code: '08006' });
  };
  await withApi({ store: brokenStore }, async (origin) => {
    const unavailable = await request(origin, '/api/tasks');
    assert.equal(unavailable.response.status, 503);
    assert.equal(unavailable.body.error.code, 'DATABASE_UNAVAILABLE');
    assert.ok(!JSON.stringify(unavailable.body).includes('connection refused'));
    assert.ok(!JSON.stringify(unavailable.body).includes('08006'));
  });
});

test('гонка удаления между requireTask и PATCH возвращает 404', async () => {
  const store = createFakeStore();
  store.updateTask = async () => null;
  await withApi({ store }, async (origin) => {
    const answer = await request(origin, '/api/tasks/4', json({ title: 'Новое' }, 'PATCH'));
    assert.equal(answer.response.status, 404);
    assert.equal(answer.body.error.code, 'TASK_NOT_FOUND');
  });
});
test('PATCH возврщает 404, если задачу удалили между requireTask и UPDATE', async () => {
  const base = createFakeStore();
  const store = {
    ...base,
    async updateTask() {
      return null;
    },
  };

  await withApi({ store }, async (origin) => {
    const { response, body } = await request(
      origin,
      '/api/tasks/4',
      json({ completed: true }, 'PATCH'),
    );

    assert.equal(response.status, 404);
    assert.equal(body.error.code, 'TASK_NOT_FOUND');
    assert.deepEqual(body.error.details, { id: 4 });
  });
});
