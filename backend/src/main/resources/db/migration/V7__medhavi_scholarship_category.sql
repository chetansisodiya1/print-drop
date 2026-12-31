-- Older shop editions of the bundled MMVY checklist predate the scholarship category.
-- Preserve their visibility, deadlines and documents, and leave submitted editions untouched.
UPDATE shop_forms
SET definition = JSON_SET(definition, '$.kind', 'SCHOLARSHIP')
WHERE form_id = 'mp-mmvy'
  AND definition->>'$.id' = 'mp-mmvy'
  AND definition->>'$.kind' = 'SERVICE';
