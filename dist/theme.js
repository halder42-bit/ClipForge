// Apply the saved theme before the stylesheet paints the page.
function applyTheme(theme){
  document.documentElement.dataset.theme=theme==='dark'?'dark':'light';
  document.documentElement.style.colorScheme=theme==='dark'?'dark':'light';
}
function preferredTheme(){
  try{const saved=localStorage.getItem('clipforge-theme');if(saved==='dark'||saved==='light')return saved;}catch(e){}
  return typeof matchMedia==='function'&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
}
applyTheme(preferredTheme());
