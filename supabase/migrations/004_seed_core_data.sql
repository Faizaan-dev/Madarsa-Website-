-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 004: Core Academy Seed
-- Seeds non-demo institutional courses, website settings, and sequence alignment.
-- ============================================================================

INSERT INTO public.courses (slug, name, category, icon, level, summary, description, duration, mode, admission_fee, monthly_fee, fee_display_mode, is_published, sort_order) VALUES
  ('noorani-qaida', 'Noorani Qaida', 'quran', 'ا', 'Beginner', 'Build a clear foundation in Arabic letters, pronunciation, joining, and basic Quranic reading.', 'Structured alphabet recognition, Makharij foundations, Harakaat, Tanween, Madd, and fluent word joining for children and adult beginners.', '3–6 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 1),
  ('nazra-quran', 'Nazra Quran', 'quran', 'ق', 'Beginner to Intermediate', 'Develop fluent, accurate recitation of the Holy Quran with guided reading practice.', 'Complete guided reading of the Holy Quran from Juz 1 to Juz 30 with daily fluency checks and tajweed application.', '12–18 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 2),
  ('hifz-ul-quran', 'Hifz-ul-Quran', 'quran', 'ح', 'Guided Program', 'Structured memorization of the Holy Quran with revision and retention support.', 'Daily Sabaq, Sabqi, and Manzil revision system under experienced Huffaz and Aalimaat supervision.', '2–4 Years', 'Online & Offline', 0, 0, 'contact', TRUE, 3),
  ('tajweed', 'Tajweed', 'quran', 'ت', 'All Levels', 'Learn pronunciation rules and improve Quran recitation with correct articulation.', 'In-depth study of Makharij, Sifaat, Noon & Meem Sakinah, Idgham, Ikhfa, and Madd rules with live recitation correction.', '6 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 4),
  ('tafseer-ul-quran', 'Tafseer-ul-Quran', 'studies', 'ف', 'Intermediate', 'Study selected meanings and contextual understanding of Quranic passages.', 'Word-by-word translation, classical commentary insights, and practical life lessons from the Holy Quran.', '12 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 5),
  ('aalima-course', 'Aalima Course', 'studies', 'ع', 'Advanced', 'A structured program of Islamic knowledge for students seeking advanced study.', 'Comprehensive Islamic scholarship track covering Arabic grammar (Nahw & Sarf), Fiqh, Usool, Hadith, and Tafseer.', 'Multi-Year Program', 'Online & Offline', 0, 0, 'contact', TRUE, 6),
  ('muballigha-course', 'Muballigha Course', 'studies', 'م', 'Advanced', 'Islamic learning and presentation guidance for women and girls.', 'Practical Dawah methodology, Islamic etiquette, public speaking, and community guidance for women and girls.', '1 Year', 'Online & Offline', 0, 0, 'contact', TRUE, 7),
  ('40-hadith-course', '40 Hadith Course', 'studies', '٤٠', 'Intermediate', 'Study selected foundational Hadith with meanings and practical guidance.', 'Memorization, chain overview, commentary, and daily moral implementation of 40 foundational Prophetic narrations.', '3 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 8),
  ('deeniyat-islamic-studies', 'Deeniyat and Islamic Studies', 'studies', 'د', 'Beginner', 'Foundational knowledge of faith, worship, character, and daily Islamic practice.', 'Aqeedah, Salah, Wudu, daily Duas, Seerah, and Islamic manners designed for children, boys, girls, and adults.', '6–12 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 9)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.fee_structures (course_id, admission_fee, monthly_fee, additional_fee, currency, is_active)
SELECT id, admission_fee, monthly_fee, additional_fee, 'INR', TRUE
FROM public.courses
ON CONFLICT (course_id) DO NOTHING;

INSERT INTO public.website_settings (key, value_json) VALUES
  ('public_academy_info', '{
    "academyName": "Noor e Quraan Academy",
    "tagline": "Enlightening Hearts Through Quranic Education",
    "established": 2024,
    "principalName": "Seema Bi",
    "principalRole": "Founder & Principal",
    "address": "Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.",
    "whatsappNumber": "+91 8279-409447",
    "whatsappLink": "https://wa.me/918279409447",
    "whatsappDefaultMessage": "Assalamu Alaikum! I would like to know more about Noor e Quraan Academy, available courses and the admission process. Please guide me. JazakAllah Khair.",
    "phoneNumber": "+91 8279-409447",
    "email": "itsseemu00786@gmail.com",
    "officeHours": "Monday – Saturday, 9:00 AM – 7:00 PM (IST)",
    "eligibility": "Boys, girls, children and adults",
    "languages": ["English", "Urdu", "Arabic"],
    "aboutSummary": "Noor e Quraan Academy is an Islamic educational institution established in 2024 in Rampur, Uttar Pradesh, India. Under the guidance of Founder and Principal Seema Bi, the academy offers structured online and offline Quranic and Islamic education.",
    "socialLinks": {
      "whatsapp": "https://wa.me/918279409447",
      "youtube": "",
      "instagram": "",
      "facebook": ""
    }
  }'::jsonb),
  ('public_admissions_config', '{
    "admissionsOpen": true,
    "academicSession": "2026-2027",
    "noticeText": "Admissions are open for online and offline batches. Timings are confirmed with academy administration."
  }'::jsonb),
  ('public_donation_settings', '{
    "upiId": "",
    "upiPayeeName": "Noor e Quraan Academy",
    "qrImageUrl": "",
    "razorpayEnabled": false,
    "note": "Direct UPI QR donations are marked pending verification until confirmed by academy administration."
  }'::jsonb),
  ('public_gallery', '[
    {"id":"gal-1","category":"campus","title":"Academy Campus","caption":"Bismillah Colony, Rampur Campus","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-2","category":"classes","title":"Classroom Learning","caption":"Structured Tajweed & Nazra learning","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-3","category":"online","title":"Online Learning","caption":"Interactive Google Meet live classes","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-4","category":"academics","title":"Academic Session","caption":"Guided Islamic studies for children and adults","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-5","category":"events","title":"Academy Gathering","caption":"Quranic recitation & character development","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-6","category":"campus","title":"Learning Environment","caption":"Disciplined and supportive Islamic atmosphere","imageUrl":"assets/images/quran-hero-illustration.svg"}
  ]'::jsonb)
ON CONFLICT (key) DO NOTHING;
