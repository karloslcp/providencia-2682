-- "Salario semanal" becomes "Pago semanal": the person who cleans is a
-- contractor, not an employee. Only wording changes; amounts don't.
UPDATE expenses
   SET public_description = 'Pago semanal'
 WHERE lower(public_description) = 'salario semanal';

UPDATE recurring_expenses
   SET public_description = 'Pago semanal'
 WHERE lower(public_description) = 'salario semanal';

-- Logged-in titles like "<Nombre> · salario semanal" and the concept column.
UPDATE recurring_expenses
   SET title = replace(replace(title, 'salario semanal', 'pago semanal'), 'Salario semanal', 'Pago semanal'),
       concept = replace(replace(concept, 'salario semanal', 'pago semanal'), 'Salario semanal', 'Pago semanal')
 WHERE title LIKE '%alario semanal%' OR concept LIKE '%alario semanal%';
