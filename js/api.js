window.NQA_API = {
  isDemo: true,
  bootstrapData: null,
  courses: window.NQA_CONFIG.courses,

  getCourse(idOrSlug) {
    return this.courses.find((c) => c.slug === idOrSlug || c.id === idOrSlug) || null;
  },

  getCourses() {
    return this.courses.slice();
  },

  teachers: {
    head: { name: 'Seema Bi', role: 'Founder & Principal', initials: 'SB' },
    confirmed: [
      { name: 'Aalima Shaishta', role: 'Quran & Islamic Studies Teacher', initials: 'AS' },
      { name: 'Aalima Aqsa', role: 'Quran & Islamic Studies Teacher', initials: 'AA' },
      { name: 'Aalima Sarwari', role: 'Quran & Islamic Studies Teacher', initials: 'AS' },
      { name: 'Aalima Naznin', role: 'Quran & Islamic Studies Teacher', initials: 'AN' },
      { name: 'Aalima Hayat', role: 'Quran & Islamic Studies Teacher', initials: 'AH' },
    ],
  },

  events: [],
  gallery: [
    { category: 'campus', title: 'Academy Campus', caption: 'Bismillah Colony, Rampur Campus' },
    { category: 'classes', title: 'Classroom Learning', caption: 'Structured Tajweed & Nazra learning' },
    { category: 'online', title: 'Online Learning', caption: 'Interactive Google Meet live classes' },
    { category: 'academics', title: 'Academic Session', caption: 'Guided Islamic studies for children and adults' },
    { category: 'events', title: 'Academy Gathering', caption: 'Quranic recitation & character development' },
    { category: 'campus', title: 'Learning Environment', caption: 'Disciplined and supportive Islamic atmosphere' },
  ],

  async request(url, options = {}) {
    const fetchOpts = {
      method: options.method || 'GET',
      credentials: 'include',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      ...(options.body ? { body: typeof options.body === 'string' ? options.body : JSON.stringify(options.body) } : {}),
    };
    const res = await fetch(url, fetchOpts);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res;
    }
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = data.code;
      throw err;
    }
    return data;
  },

  async loadPublicBootstrap() {
    if (this.bootstrapData) return this.bootstrapData;
    try {
      const data = await this.request('/api/public?action=bootstrap');
      this.bootstrapData = data;
      this.isDemo = data.appMode !== 'production';
      if (Array.isArray(data.courses) && data.courses.length) {
        this.courses = data.courses;
      }
      if (data.teachers) this.teachers = data.teachers;
      if (Array.isArray(data.announcements)) this.events = data.announcements;
      if (Array.isArray(data.gallery) && data.gallery.length) this.gallery = data.gallery;
      return data;
    } catch {
      return null;
    }
  },
};
