import { z } from 'zod';

const cleanStr = (max = 200) => z.string().trim().min(1).max(max);
const optStr = (max = 500) => z.string().trim().max(max).optional().nullable().or(z.literal(''));
const phoneSchema = z.string().trim().refine((v) => v.replace(/\D/g, '').length >= 10, {
  message: 'Enter a valid phone number with at least 10 digits.',
});

export const loginSchema = z.object({
  identifier: cleanStr(120),
  password: z.string().min(1).max(128),
  portalRole: z.enum(['super_admin', 'teacher', 'student']).optional(),
  rememberMe: z.boolean().optional().default(false),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

export const resetPasswordSchema = z.object({
  token: cleanStr(200),
  newPassword: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

export const admissionPublicSchema = z.object({
  fullName: cleanStr(120),
  dob: optStr(20),
  gender: z.enum(['Male', 'Female']).optional().nullable(),
  guardianName: optStr(120),
  phone: phoneSchema,
  whatsapp: phoneSchema,
  email: z.string().trim().email('Enter a valid email address.'),
  address: cleanStr(300),
  city: optStr(80),
  state: optStr(80),
  country: optStr(80),
  courseSlug: optStr(100),
  courseId: optStr(100),
  preferredMode: z.enum(['Online', 'Offline (Rampur Campus)']).default('Online'),
  preferredTiming: cleanStr(120),
  previousEducation: optStr(500),
  message: optStr(1000),
  privacyConsent: z.literal(true, { errorMap: () => ({ message: 'Privacy consent is required.' }) }),
  websiteHoneypot: z.string().max(0).optional(),
});

export const contactPublicSchema = z.object({
  name: cleanStr(120),
  phone: phoneSchema,
  email: z.string().trim().email('Enter a valid email address.').optional().or(z.literal('')).nullable(),
  interestedCourse: optStr(120),
  subject: cleanStr(160).default('Academy Enquiry'),
  message: cleanStr(2000),
  websiteHoneypot: z.string().max(0).optional(),
});

export const courseSchema = z.object({
  slug: z.string().trim().min(2).max(100).regex(/^[a-z0-9-]+$/).optional(),
  name: cleanStr(120),
  category: z.enum(['quran', 'studies']),
  icon: optStr(10),
  level: cleanStr(60),
  summary: cleanStr(400),
  description: optStr(2000),
  duration: cleanStr(80),
  mode: cleanStr(80).default('Online & Offline'),
  admissionFee: z.coerce.number().min(0).max(500000).default(0),
  monthlyFee: z.coerce.number().min(0).max(500000).default(0),
  additionalFee: z.coerce.number().min(0).max(500000).default(0),
  feeDisplayMode: z.enum(['contact', 'published']).default('contact'),
  isPublished: z.boolean().default(true),
  isArchived: z.boolean().default(false),
});

export const batchSchema = z.object({
  name: cleanStr(120),
  courseId: cleanStr(64),
  teacherId: optStr(64),
  classDays: cleanStr(80).default('Mon-Fri'),
  startTime: cleanStr(20),
  endTime: cleanStr(20),
  timezone: cleanStr(40).default('Asia/Kolkata'),
  maxCapacity: z.coerce.number().int().min(1).max(100).default(25),
  meetLink: z.string().trim().url().optional().or(z.literal('')).nullable(),
  startDate: optStr(20),
  endDate: optStr(20),
  status: z.enum(['active', 'upcoming', 'completed', 'archived']).default('active'),
});

export const studentCreateSchema = z.object({
  fullName: cleanStr(120),
  dob: optStr(20),
  gender: z.enum(['Male', 'Female']).optional().nullable(),
  guardianName: optStr(120),
  phone: phoneSchema,
  whatsapp: optStr(30),
  email: z.string().trim().email('Valid email is required for student login.'),
  address: optStr(300),
  city: optStr(80),
  state: optStr(80),
  country: optStr(80),
  courseId: optStr(64),
  batchId: optStr(64),
  feeDiscount: z.coerce.number().min(0).max(100000).default(0),
  scholarshipAmount: z.coerce.number().min(0).max(100000).default(0),
  customMonthlyFee: z.coerce.number().min(0).max(100000).optional().nullable(),
});

export const teacherCreateSchema = z.object({
  fullName: cleanStr(120),
  roleTitle: cleanStr(120).default('Quran & Islamic Studies Teacher'),
  phone: optStr(30),
  whatsapp: optStr(30),
  email: z.string().trim().email('Valid email is required for teacher login.'),
  qualification: optStr(200),
  bio: optStr(1000),
  isHead: z.boolean().default(false),
  isPublic: z.boolean().default(true),
  batchIds: z.array(z.string()).optional(),
});

export const classSessionSchema = z.object({
  batchId: cleanStr(64),
  title: cleanStr(160),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: cleanStr(20),
  endTime: cleanStr(20),
  meetLink: z.string().trim().url('Enter a valid Google Meet URL.').optional().or(z.literal('')).nullable(),
  status: z.enum(['Upcoming', 'Scheduled Time', 'Completed', 'Cancelled']).default('Upcoming'),
  notes: optStr(1000),
});

export const attendanceMarkSchema = z.object({
  batchId: cleanStr(64),
  classSessionId: optStr(64),
  attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  records: z.array(
    z.object({
      studentId: cleanStr(64),
      status: z.enum(['Present', 'Absent', 'Late', 'Excused']),
      remarks: optStr(240),
    })
  ).min(1),
});

export const homeworkCreateSchema = z.object({
  batchId: cleanStr(64),
  title: cleanStr(160),
  description: cleanStr(2000),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attachmentName: optStr(160),
  attachmentBase64: z.string().optional().nullable(),
});

export const homeworkSubmitSchema = z.object({
  homeworkId: cleanStr(64),
  submissionText: optStr(4000),
  attachmentName: optStr(160),
  attachmentBase64: z.string().optional().nullable(),
});

export const testCreateSchema = z.object({
  batchId: cleanStr(64),
  title: cleanStr(160),
  description: optStr(1000),
  testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  maxMarks: z.coerce.number().positive().max(1000),
  passMarks: z.coerce.number().min(0).max(1000).default(0),
  status: z.enum(['Scheduled', 'Completed', 'Published']).default('Scheduled'),
});

export const testMarksSchema = z.object({
  testId: cleanStr(64),
  results: z.array(
    z.object({
      studentId: cleanStr(64),
      obtainedMarks: z.coerce.number().min(0),
      remarks: optStr(240),
    })
  ).min(1),
});

export const invoiceCreateSchema = z.object({
  studentId: cleanStr(64),
  feeType: z.enum(['admission', 'monthly', 'additional', 'custom']),
  billingMonth: optStr(20),
  baseAmount: z.coerce.number().min(0).max(500000),
  discountAmount: z.coerce.number().min(0).max(500000).default(0),
  scholarshipAmount: z.coerce.number().min(0).max(500000).default(0),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: optStr(500),
});

export const offlinePaymentSchema = z.object({
  invoiceId: cleanStr(64),
  amount: z.coerce.number().positive().max(500000),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'offline']).default('offline'),
  reference: optStr(120),
});

export const announcementSchema = z.object({
  title: cleanStr(160),
  content: cleanStr(4000),
  category: z.enum(['General', 'Holiday', 'Admission', 'Class Update', 'Examination', 'Homework', 'Fee Reminder', 'Important Notice']),
  targetScope: z.enum(['all_students', 'all_teachers', 'all_users', 'course', 'batch', 'student', 'public']),
  targetCourseId: optStr(64),
  targetBatchId: optStr(64),
  targetStudentId: optStr(64),
  priority: z.enum(['normal', 'high', 'urgent']).default('normal'),
  expiresAt: optStr(40),
  isPublished: z.boolean().default(true),
});

export const donationCreateSchema = z.object({
  amount: z.coerce.number().min(1).max(1000000),
  purpose: cleanStr(80).default('general'),
  donorName: optStr(120),
  donorPhone: optStr(30),
  donorEmail: z.string().trim().email().optional().or(z.literal('')).nullable(),
  paymentMethod: z.enum(['razorpay', 'upi_qr']).default('upi_qr'),
  upiReference: optStr(100),
});
