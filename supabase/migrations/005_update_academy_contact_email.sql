UPDATE public.website_settings
SET value_json = jsonb_set(value_json, '{email}', to_jsonb('itsseemu00786@gmail.com'::text))
WHERE key = 'public_academy_info'
  AND value_json->>'email' = 'contact@noorequraan.academy';
