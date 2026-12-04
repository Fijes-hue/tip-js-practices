-- Вариант 8: доля выполненных задач каждой категории,
-- проценты с одним десятичным знаком.
-- Ожидаемо: 1 → 33.3; 2 → 33.3; 3 → 66.7. Пустая категория → 0.0.
SELECT c.id AS category_id,
       c.name AS category_name,
       count(t.id) AS total_tasks,
       count(t.id) FILTER (WHERE t.completed) AS completed_tasks,
       CASE
         WHEN count(t.id) = 0 THEN 0.0
         ELSE round(
           count(t.id) FILTER (WHERE t.completed)::numeric
           * 100.0 / count(t.id),
           1
         )
       END AS completed_percent
FROM public.categories c
LEFT JOIN public.tasks t ON t.category_id = c.id
GROUP BY c.id, c.name
ORDER BY c.id;