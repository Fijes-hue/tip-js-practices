import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../../src/errors.js';
import { validateTaskInput } from '../../src/task-validation.js';
import { parseFilters, parsePositiveId } from '../../src/validation.js';

const categories = new Set([1, 2, 3]);

test('parsePositiveId принимает диапазон integer PostgreSQL', () => {
  assert.equal(parsePositiveId('1'), 1);
  assert.equal(parsePositiveId('2147483647'), 2147483647);
});

test('parsePositiveId отклоняет неоднозначные и недопустимые значения', () => {
  for (const value of ['0', '-1', '+1', '01', '1.0', ' 1', '2147483648', 'abc']) {
    assert.equal(parsePositiveId(value), null, value);
  }
});

test('parseFilters разбирает полный набор фильтров', () => {
  const params = new URLSearchParams({
    completed: 'false',
    priority: 'high',
    categoryId: '2',
    q: '  ПРОВЕР  ',
  });
  assert.deepEqual(parseFilters(params), {
    completed: false,
    priority: 'high',
    categoryId: 2,
    q: 'ПРОВЕР',
  });
});

test('parseFilters возвращает нейтральные значения без query', () => {
  assert.deepEqual(parseFilters(new URLSearchParams()), {
    completed: null,
    priority: null,
    categoryId: null,
    q: '',
  });
});

test('parseFilters отклоняет неизвестный и повторённый параметр', () => {
  assert.throws(
    () => parseFilters(new URLSearchParams('page=1')),
    (error) => error instanceof ApiError && error.code === 'INVALID_QUERY',
  );
  assert.throws(
    () => parseFilters(new URLSearchParams('q=a&q=b')),
    (error) => error instanceof ApiError && error.code === 'INVALID_QUERY',
  );
});

test('вариант 2: parseFilters не пропускает повторённый completed и неизвестный query', () => {
  assert.throws(
    () => parseFilters(new URLSearchParams('completed=true&completed=false')),
    (error) => error instanceof ApiError && error.code === 'INVALID_QUERY',
  );
  assert.throws(
    () => parseFilters(new URLSearchParams('sort=asc')),
    (error) => error instanceof ApiError && error.code === 'INVALID_QUERY',
  );
});

test('validateTaskInput нормализует POST без изменения исходного объекта', () => {
  const source = { title: '  Новая задача  ', priority: 'medium', categoryId: 2 };
  const result = validateTaskInput(source, { categoryIds: categories });
  assert.deepEqual(result, { title: 'Новая задача', priority: 'medium', categoryId: 2 });
  assert.equal(source.title, '  Новая задача  ');
  assert.notEqual(result, source);
});

test('validateTaskInput сохраняет false при частичном обновлении', () => {
  assert.deepEqual(
    validateTaskInput({ completed: false }, { partial: true, categoryIds: categories }),
    { completed: false },
  );
});

test('validateTaskInput отклоняет не-объект, массив и null', () => {
  for (const value of [null, [], 'текст', 7, true]) {
    assert.throws(
      () => validateTaskInput(value, { categoryIds: categories }),
      (error) => error instanceof ApiError && error.code === 'VALIDATION_ERROR',
      JSON.stringify(value),
    );
  }
});

test('validateTaskInput сообщает обязательные и неизвестные поля POST', () => {
  assert.throws(
    () => validateTaskInput({}, { categoryIds: categories }),
    (error) => {
      assert.equal(error.code, 'VALIDATION_ERROR');
      assert.deepEqual(
        { ...error.details },
        {
          title: 'Поле обязательно.',
          priority: 'Поле обязательно.',
          categoryId: 'Поле обязательно.',
        },
      );
      return true;
    },
  );
  assert.throws(
    () =>
      validateTaskInput(
        { title: 'X', priority: 'low', categoryId: 1, extra: 5 },
        { categoryIds: categories },
      ),
    (error) => {
      assert.equal(error.code, 'VALIDATION_ERROR');
      assert.deepEqual({ ...error.details }, { extra: 'Неизвестное или запрещённое поле.' });
      return true;
    },
  );
});

test('validateTaskInput отклоняет пустой PATCH и несуществующую категорию', () => {
  assert.throws(
    () => validateTaskInput({}, { partial: true, categoryIds: categories }),
    (error) => {
      assert.equal(error.code, 'VALIDATION_ERROR');
      assert.deepEqual(
        { ...error.details },
        { body: 'Нужно передать хотя бы одно изменяемое поле.' },
      );
      return true;
    },
  );
  assert.throws(
    () => validateTaskInput({ categoryId: 99 }, { partial: true, categoryIds: categories }),
    (error) => {
      assert.equal(error.code, 'VALIDATION_ERROR');
      assert.deepEqual({ ...error.details }, { categoryId: 'Категория не найдена.' });
      return true;
    },
  );
});

test('validateTaskInput проверяет границы title, priority и тип completed', () => {
  const partial = { partial: true, categoryIds: categories };
  assert.throws(
    () => validateTaskInput({ title: '   ' }, partial),
    (error) => error.code === 'VALIDATION_ERROR' && 'title' in error.details,
  );
  assert.throws(
    () => validateTaskInput({ title: 'а'.repeat(101) }, partial),
    (error) => error.code === 'VALIDATION_ERROR' && 'title' in error.details,
  );
  assert.equal(validateTaskInput({ title: 'а' }, partial).title, 'а');
  assert.equal(validateTaskInput({ title: 'а'.repeat(100) }, partial).title, 'а'.repeat(100));
  assert.throws(
    () => validateTaskInput({ priority: 'urgent' }, partial),
    (error) => error.code === 'VALIDATION_ERROR' && 'priority' in error.details,
  );
  assert.throws(
    () => validateTaskInput({ completed: 'true' }, partial),
    (error) => error.code === 'VALIDATION_ERROR' && 'completed' in error.details,
  );
  for (const categoryId of [0, -1, 1.5, 2147483648]) {
    assert.throws(
      () => validateTaskInput({ categoryId }, partial),
      (error) => error.code === 'VALIDATION_ERROR' && 'categoryId' in error.details,
      categoryId,
    );
  }
});
