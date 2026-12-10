-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 006: Contact Upgrades
-- Adds interested_course to contact_messages and updates official contact info
-- ============================================================================

ALTER TABLE public.contact_messages
  ADD COLUMN IF NOT EXISTS interested_course TEXT;

UPDATE public.website_settings
SET value_json = value_json
  || jsonb_build_object(
    'phoneNumber', '+91 8279-409447',
    'whatsappNumber', '+91 8279-409447',
    'whatsappLink', 'https://wa.me/918279409447',
    'whatsappDefaultMessage', 'Assalamu Alaikum! I would like to know more about Noor e Quraan Academy, available courses and the admission process. Please guide me. JazakAllah Khair.',
    'email', 'itsseemu00786@gmail.com',
    'address', 'Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.',
    'officeHours', 'Monday – Saturday, 9:00 AM – 7:00 PM (IST)'
  )
WHERE key = 'public_academy_info';
