window.NQA_LANGUAGE = (()=>{
  const translations={
    en:{}, ur:{}, ar:{}
  };
  const labels={en:'English',ur:'اردو',ar:'العربية'};
  function init(){
    const saved=localStorage.getItem('nqa-language')||'en';
    apply(saved);
  }
  function apply(lang){
    const html=document.documentElement;
    html.lang=lang==='ur'?'ur':lang==='ar'?'ar':'en';
    html.dir=(lang==='ur'||lang==='ar')?'rtl':'ltr';
    localStorage.setItem('nqa-language',lang);
    document.querySelectorAll('[data-language-label]').forEach(el=>el.textContent=labels[lang]||labels.en);
  }
  return {init,apply,labels};
})();
