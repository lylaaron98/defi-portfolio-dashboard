export const MENU_PLACE_KEY = "menu-place";

/** Runs before the page is drawn, so the menu doesn't jump to its saved place afterwards. */
export const MENU_PLACE_SCRIPT = `try{var p=localStorage.getItem("${MENU_PLACE_KEY}");if(p==="rail"||p==="dock")document.documentElement.dataset.menu=p}catch(e){}`;
