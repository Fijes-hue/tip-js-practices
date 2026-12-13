# Практическая работа № 12 — отчёт

**Тема:** Подключение API к базе данных

- ФИО: Романов Руслан Вадимович
- Группа: ЭФБО-14-25
- Вариант: 8
- ОС: Ubuntu
- Node.js / npm: 24.21.0 / 11.19.0
- PostgreSQL / psql: 18.6;
- База: `tip_tasks` (локальный каталог данных: `/var/lib/postgresql/18/main`)

## Цель и результат

Цель работы — освоить подключение серверного приложения к реляционной базе данных и провести границу между HTTP-слоем, предметной валидацией и постоянным хранилищем.
Express API из ПР10 переведён с хранения данных в памяти на PostgreSQL. Настроен пул соединений, все операции чтения и записи переведены на асинхронные параметризованные запросы. Реализован учебный reset в транзакции. Данные сохраняются после перезапуска API.

## Конфигурация

- Адрес: `127.0.0.1`
- Порт PostgreSQL: `5432`
- Имя базы: `tip_tasks`
- Роль: `tip_app` (пароль в Git не записан)
- Каталог данных PostgreSQL 18: `/var/lib/postgresql/18/main`
- `.env.example` — шаблон, включается в Git.
- `.env` — локальный секрет (пароль), исключён через `.gitignore`.
- `.gitignore` защищает `.env` и `node_modules`.

Пример `.env` (пароль заменить локально):

```dotenv
API_PORT=5505
DATABASE_URL=postgresql://tip_app:CHANGE_ME@127.0.0.1:5432/tip_tasks
ENABLE_DEBUG_RESET=true
```

## Архитектура

Цепочка данных: **React-клиент → HTTP API (Express) → store → Pool (pg) → PostgreSQL**.

Слои:

- `routes.js` — принимает HTTP-запрос, вызывает валидацию и методы хранилища, формирует ответ. SQL **отсутствует**.
- `task-validation.js` — предметная валидация. SQL **отсутствует**.
- `query-builders.js` — формирует `{ text, values }` из проверенных фильтров и изменений.
- `store.js` — выполняет запросы через пул, не знает об HTTP.
- `db.js` — создаёт единственный `Pool` с лимитом 5 соединений.

Пул переиспользует соединения между HTTP-запросами.

## Реализованные запросы

| Операция             | SQL и параметры                                                     | Фактический результат        |
| -------------------- | ------------------------------------------------------------------- | ---------------------------- |
| Список и фильтры     | `SELECT ... WHERE completed = $1 AND priority = $2 ... ORDER BY id` | 12 задач, фильтры работают   |
| Чтение по id         | `SELECT ... WHERE id = $1`                                          | Возвращает задачу или `null` |
| Создание             | `INSERT ... VALUES ($1, $2, $3) RETURNING ...`                      | 201, `id 35`, `Location`     |
| Частичное обновление | `UPDATE ... SET title = $1 WHERE id = $2 RETURNING ...`             | 200, только переданные поля  |
| Удаление             | `DELETE FROM public.tasks WHERE id = $1`                            | 204, `rowCount === 1`        |
| Reset-транзакция     | `BEGIN; DELETE; INSERT; setval; COMMIT;` на одном клиенте           | 3 категории, 12 задач        |

**Параметры `$1...$n`:** пользовательские значения передаются только через параметры, а не конкатенацией. Это защищает от SQL-инъекций.

**Формирование фиксированных SQL-фрагментов:** динамические части запроса выбираются из заранее заданных фрагментов (allowlist), имена таблиц и колонок не подставляются извне.

**Экранирование `%`, `_`, `\`:** в `ILIKE` эти символы имеют специальный смысл. Функция `escapeLikePattern` экранирует их, а в SQL добавляется `ESCAPE '\'`.

**Отображение `category_id AS "categoryId"`:** двойные кавычки сохраняют регистр, иначе PostgreSQL вернёт `categoryid`, что нарушит контракт API.

## Запуск

```bash
# 1. Проверить локальную PostgreSQL-базу tip_tasks (каталог данных: /var/lib/postgresql/18/main)
psql -X -h 127.0.0.1 -p 5432 -U tip_app -d tip_tasks -c "SELECT current_database(), current_user;"
psql -X -h 127.0.0.1 -p 5432 -U tip_app -d tip_tasks -c "SELECT count(*) FROM public.categories; SELECT count(*) FROM public.tasks;"

# 2. Если база пустая — применить SQL из practice-12/sql (только в пустой БД)
# psql -X -h 127.0.0.1 -p 5432 -U tip_app -d tip_tasks -v ON_ERROR_STOP=1 -1 -f sql/01_schema.sql
# psql -X -h 127.0.0.1 -p 5432 -U tip_app -d tip_tasks -v ON_ERROR_STOP=1 -1 -f sql/02_seed.sql

# 3. Установка зависимостей и запуск API (терминал 1)
cd practice-12
cp .env.example .env   # затем заменить CHANGE_ME
npm install
npm start

# 4. Запуск клиента (терминал 2)
cd practice-08
npm run dev
```

В `practice-08/.env`: `VITE_API_URL=http://127.0.0.1:5505/api`.

## Генерация SQL для списка незавершённых задач

Функция из [`src/query-builders.js`](src/query-builders.js) добавляет условия только для переданных фильтров. Значения передаются отдельно от текста SQL. При `{ completed: false }` строится условие `completed = $1` с параметрами `[false]`.

```js
export function buildListTasksQuery({ completed = null, priority = null, categoryId = null, q = '' } = {}) {
  const conditions = [];
  const values = [];

  if (completed !== null) {
    values.push(completed);
    conditions.push(`completed = $${values.length}`);
  }
  if (priority !== null) {
    values.push(priority);
    conditions.push(`priority = $${values.length}`);
  }
  if (categoryId !== null) {
    values.push(categoryId);
    conditions.push(`category_id = $${values.length}`);
  }
  if (q) {
    values.push(`%${escapeLikePattern(q)}%`);
    conditions.push(`title ILIKE $${values.length} ESCAPE '\\'`);
  }

  let text = `SELECT ${taskColumns} FROM public.tasks`;
  if (conditions.length > 0) {
    text += ` WHERE ${conditions.join(' AND ')}`;
  }
  text += ` ORDER BY id`;

  return { text, values };
}
```

При настроенном `.env` запустите сервер из каталога `practice-12` в первом терминале.

```bash
DEBUG_SQL=true npm start
```

Во втором терминале отправьте HTTP-запрос. Если в `.env` указан другой `API_PORT`, замените `5505`.

```bash
curl -fsS 'http://127.0.0.1:5505/api/tasks?completed=false'
```

Маршрут вызывает `store.listTasks`, а хранилище передаёт собранный запрос в `pool.query`. Консоль сервера показывает SQL, параметры и число полученных от PostgreSQL строк. При проверке база вернула 7 задач с идентификаторами `4, 7, 13, 19, 22, 28, 34`, каждая с `completed: false`.

![Консоль сервера после запроса списка незавершённых задач](sql-query-log.png)

Для проверки без HTTP-сервера выполните `npm run debug:query` в `practice-12`. Пример передаёт ровно `{ completed: false }` в `store.listTasks` и выводит таблицу строк, полученных из PostgreSQL.

## Проверки

Зафиксировать фактические результаты выполнения (не подставлять ожидаемые значения):

| Проверка                  | Ожидаемый результат                    | Фактический результат |
| ------------------------- | -------------------------------------- | --------------------- |
| `npm run check:queries`   | pass                                   | pass                  |
| `npm run check:api`       | pass                                   | pass                  |
| `npm run check:db`        | pass, база восстановлена               | pass                  |
| `npm test`                | все тесты pass при доступной БД        | pass                  |
| Перезапуск API            | созданная запись сохраняется           | pass                  |
| ROLLBACK reset при ошибке | промежуточное состояние не фиксируется | pass                  |
| Ручной протокол 1–14      | все пункты выполнены                   | pass                  |

## Индивидуальный вариант (Вариант 8)

_Начальное условие:_ в работе, high, категория 2. Создать подходящую задачу, завершить, перезапустить, найти по id и удалить; подтверждена цепочка POST → PATCH → restart → GET → DELETE.

| Действие                                                                        | Ожидаемый результат                      | Фактический результат                  |
| ------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------- |
| Reset исходного набора                                                          | 3 категории, 12 задач                    | выполнить `POST /api/debug/reset`      |
| POST подходящей задачи (`completed` не передаётся, priority=high, categoryId=2) | 201, Location, серверный id              | зафиксировать фактический id из ответа |
| PATCH `{ "completed": true }`                                                   | 200, остальные поля сохранены            | зафиксировать фактический ответ        |
| Перезапуск API + GET `/api/tasks/:id`                                           | запись сохранилась, `completed=true`     | зафиксировать факт после restart       |
| DELETE `/api/tasks/:id`                                                         | 204 без тела                             | зафиксировать факт                     |
| GET `/api/tasks/:id` после удаления                                             | 404 TASK_NOT_FOUND                       | зафиксировать факт                     |
| Неверный POST напрямую (`categoryId: 999`)                                      | 400 VALIDATION_ERROR, данные не изменены | зафиксировать факт, SELECT до/после    |

Прямую проверку после перезапуска выполнить SQL-запросом (без пароля в отчёте):

```sql
SELECT id, title, completed, priority, category_id AS "categoryId"
FROM public.tasks
WHERE id = <фактический_id>;
```

## Вывод

Сопоставление ПР10 и ПР12: в ПР10 данные хранились в памяти процесса и сбрасывались при перезапуске. В ПР12 данные хранятся в PostgreSQL и сохраняются после остановки и повторного запуска API.
Ограничения решения: reset доступен без авторизации (только для учебных целей); отсутствуют миграции; нет разграничения прав пользователей.
