window.NQA_API={
  isDemo:true,
  courses:window.NQA_CONFIG.courses,
  getCourse(id){return this.courses.find(c=>c.id===id)||null},
  getCourses(){return this.courses.slice()},
  teachers:{head:{name:'Seema Bi',role:'Academy Head',initials:'SB'},confirmed:[
    {name:'Aalima Shaishta',role:'Quran & Islamic Studies Teacher',initials:'AS'},
    {name:'Aalima Aqsa',role:'Quran & Islamic Studies Teacher',initials:'AA'},
    {name:'Aalima Sarwari',role:'Quran & Islamic Studies Teacher',initials:'AS'},
    {name:'Aalima Naznin',role:'Quran & Islamic Studies Teacher',initials:'AN'},
    {name:'Aalima Hayat',role:'Quran & Islamic Studies Teacher',initials:'AH'}
  ]},
  events:[
    {title:'Admissions Enquiry (Sample Notice)',category:'Admission',date:'To Be Announced',text:'Check course availability and batch timings by contacting academy administration.',status:'Demo'},
    {title:'New Academic Session (Sample Notice)',category:'Academic',date:'2026',text:'Official schedule and orientation details will be published once confirmed.',status:'Demo'},
    {title:'Alimah & Muballigha Program (Sample Notice)',category:'Course',date:'To Be Announced',text:'Advanced Islamic course dates remain subject to academy confirmation.',status:'Demo'}
  ],
  gallery:[
    {category:'campus',title:'Academy Campus',caption:'Official campus photograph pending'},
    {category:'classes',title:'Classroom Learning',caption:'Official classroom photograph pending'},
    {category:'online',title:'Online Learning',caption:'Official online class photograph pending'},
    {category:'academics',title:'Academic Session',caption:'Official academic photograph pending'},
    {category:'events',title:'Academy Gathering',caption:'Official event photograph pending'},
    {category:'campus',title:'Learning Environment',caption:'Official academy photograph pending'}
  ]
};
