// All paths are static artwork. Book names and authors are separate text nodes.
const repeat = (n, draw) => Array.from({length:n}, (_,i)=>draw(i)).join('')
const blossom = (x,y,size) => `<g transform="translate(${x} ${y}) scale(${size})">
  ${repeat(5,i=>`<path transform="rotate(${72*i})" d="M0 0Q-13-8-4-15L0-13 4-15Q13-8 0 0" fill="#c77d81"/>`)}
  <circle r="3" fill="#f9e9c9"/></g>`
const bindings = [
  `<path fill="#f0e6ce" d="M0 0h160v240H0z"/><path fill="#a99a75" opacity=".4" d="M24 29h120v117H24z"/>
  <path fill="#fcf7e8" stroke="#897856" d="M23 26h120v117H23z"/><path fill="none" stroke="#897856" stroke-width=".7" d="M27 30h112v109H27z"/>
  <path fill="#ae4232" d="M114 184h20v24h-20z"/><path fill="none" stroke="#ffebc6" d="M117 187h14v18h-14zM120 190v12m4-12v5h4v7h-4v-4"/> `,
  `<path fill="#f5efdf" d="M0 0h160v240H0z"/><path fill="#244b43" d="M0 149h160v91H0z"/>
  <path stroke="#bca877" d="M0 155h160M0 230h160M66 193h34"/><path fill="none" stroke="#e7dbac" d="M83 174l16 19-16 19-16-19zM83 180l10 13-10 13-10-13z"/>`,
  `<path fill="#f6e5e1" d="M0 0h160v240H0z"/>
  <path fill="none" stroke="#8c6760" stroke-width="1.5" d="M28 246Q54 178 148 162M65 197Q80 169 75 145M91 181Q119 181 137 206"/>
  <path fill="#788374" d="M51 215Q26 213 32 182Q51 197 51 215M76 167Q91 143 108 148Q98 166 76 167M101 180Q118 195 119 217Q100 214 101 180M42 230Q65 206 87 217Q68 233 42 230"/>
  ${blossom(73,154,.8)}${blossom(128,165,1.2)}${blossom(134,205,.55)}${blossom(63,199,.7)}
  <path fill="#d09295" d="M24 160q2-13 10-10t-10 10M105 226q7-9 11-4t-11 4"/>`,
  `<path fill="#1c3046" d="M0 0h160v240H0z"/>
  <g stroke="#d5b979" fill="none"><path d="M15 10h136v220H15zM19 14h128v212H19z" stroke-width=".8"/>
  ${repeat(4,i=>`<path transform="translate(${i%2?147:19} ${i>1?226:14}) scale(${i%2?-1:1} ${i>1?-1:1})" d="M0 33Q2 3 30 0M0 15Q18 17 15 0M5 5Q2 29 22 13Q29 9 28 19"/>`)}
  <path d="M47 175h72M83 160l12 15-12 15-12-15zM83 165l5 10-5 10-5-10z"/></g>`,
  `<path fill="#dbe6df" d="M0 0h160v240H0z"/><circle cx="121" cy="143" r="15" fill="#e8d3ae"/>
  <path fill="#acc6bd" d="M0 158Q22 121 55 156T122 163T165 151V240H0"/>
  <path fill="#789f96" d="M0 197Q30 182 66 161T160 183V240H0"/>
  <path fill="#426b65" d="M0 174Q29 155 87 195T160 194V240H0"/>
  <path fill="#294f50" d="M0 229Q58 231 110 203T160 191V240H0"/>
  <path stroke="#516660" fill="none" d="M33 134l7 3 7-5m4-6 4 2 5-4"/>`,
  `<path fill="#a6583e" d="M0 0h160v240H0z"/><path fill="#603832" d="M0 0h19v240H0z"/>
  <path stroke="#d39c71" stroke-dasharray="2 2" d="M16 0v240"/>
  <path fill="#f6e8cc" d="M25 39h126v114H25z"/><path stroke="#a8624b" fill="none" d="M29 43h118v106H29zM72 134h32"/>
  <g stroke="#e9c897" fill="none"><ellipse cx="87" cy="194" rx="13" ry="16"/><path d="M80 201v-13l7 3 7-3v13l-7 3zM87 191v13"/></g>`,
  `<path fill="#adbfcc" d="M0 0h160v240H0z"/><path stroke="#45627a" d="M26 146h114"/>
  <g fill="none">${repeat(16,i=>`<path stroke="${i%3?'#f4f0df':'#567993'}" stroke-width=".9" d="M-6 ${159+i*6}q22-12 44 0t44 0t44 0t44 0"/>`)}</g>`,
  `<path fill="#f4dfbe" d="M0 0h160v240H0z"/><circle fill="#cb6849" cx="91" cy="164" r="34"/>
  <path fill="#d39b65" d="M0 164Q43 150 99 181T160 182V240H0"/><path fill="#ac684c" d="M0 209Q42 212 97 182T160 158V240H0"/>
  <path fill="#795143" d="M0 185Q41 176 107 214T160 221V240H0"/>`,
  `<path fill="#262932" d="M0 0h160v240H0z"/>
  <g fill="none" stroke="#b4becd" stroke-width=".7" transform="rotate(-21 88 191)">
  ${repeat(6,i=>`<ellipse cx="88" cy="220" rx="${42+i*13}" ry="${28+i*10}"/>`)}</g>
  <g fill="#eee6d9">${repeat(25,i=>`<circle cx="${14+i*53%144}" cy="${128+i*i*17%106}" r="${i%5?.8:2}"/>`)}
  <path d="M101 129l2 9 8 2-8 2-2 9-2-9-8-2 8-2z"/></g>`
]

const paths = {
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  notes:'M14 4H4v16h16V10M9 15l1-4 9-9 3 3-9 9Z',
  heart:'M12 21C-9 8 7-2 12 7c6-9 21 1 0 14Z',
  palette:'M12 3a9 9 0 1 0 0 18q3 0 1-4t4-3C24 14 22 3 12 3ZM7 11h1m2-4h1m4 1h1',
  backup:'M6 17a5 5 0 0 1 0-10 7 7 0 0 1 13 2q7 6-1 8M12 21V11l-4 4m4-4 4 4',
  sync:'M3 8h17l-5-5M21 16H4l5 5',
  bin:'M3 6h18M9 6V3h6v3M5 6l2 15h10l2-15M10 10v7m4-7v7',
  bell:'M4 17q2-2 2-7a6 6 0 1 1 12 0q0 5 2 7ZM10 20q2 3 4 0',
  list:'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
  voice:'M3 16v-4a9 9 0 1 1 18 0v4M3 12h4v8H5q-2 0-2-2ZM21 12h-4v8h2q2 0 2-2Z',
  font:'M2 20 9 4l7 16M5 14h8M15 8h7m-3.5 0v12',
  sliders:'M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  wifi:'M2 9q10-10 20 0M5 13q7-7 14 0m-11 4q4-4 8 0m-4 3h.1',
  books:'M3 4h5v16H3zM8 4h5v16H8zM14 6l4-1 3 14-4 1Z',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v6m0-10v.5'
}
const svg = content => `<svg aria-hidden="true" class="glyph" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${content}</svg>`
function icons(selector,names) {
  document.querySelectorAll(selector).forEach((el,i)=>{
    el.insertAdjacentHTML('afterbegin',svg(`<path d="${paths[names[i]]}"/>`))
  })
}
export function updateTrack(input){
  const min = Number(input.min || 0), max = Number(input.max || 100)
  input.style.setProperty('--pct', (input.valueAsNumber - min) * 100 / (max - min) + '%')
}
export function installArt(){
  for(const input of document.querySelectorAll('input[type=range]')){
    updateTrack(input)
    input.addEventListener('input',()=>updateTrack(input))
  }
  document.addEventListener('toggle',e=>{
    if(e.target.matches('dialog[open]'))e.target.querySelectorAll('input[type=range]').forEach(updateTrack)
  },true)
  const symbol = (id,box,art) => `<symbol id="${id}" viewBox="0 0 ${box}">${art}</symbol>`
  const library = document.querySelector('.art-library')
  library.innerHTML = bindings.map((art,i)=>symbol('binding-'+i,'160 240',art)).join('')
  document.querySelectorAll('#rail button:nth-child(-n+3)').forEach(button=>{
    button.insertAdjacentHTML('afterbegin','<span class="skinIcon" aria-hidden="true"></span>')
  })
  document.querySelector('.landscape').insertAdjacentHTML('beforeend',
    '<svg aria-hidden="true" class="ridge" viewBox="0 0 320 160"><circle cx="211" cy="54" r="29" fill="currentColor" opacity=".22"/>'+
    repeat(17,i=>'<path d="M0 '+(103+i*3)+'Q50 '+(59+i*5)+' 100 '+(92+i*3)+'T220 '+(90+i*3)+'T330 '+(77+i*5)+'" stroke="currentColor" stroke-width=".9" fill="none"/>')+'</svg>')
  const brand = document.querySelector('.brand')
  brand.querySelector('img').replaceWith(document.createRange().createContextualFragment(
    '<svg aria-hidden="true" viewBox="0 0 40 40" width="34" height="34"><rect width="40" height="40" rx="12" fill="var(--brand)"/><g fill="none" stroke="var(--on)" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="M8 11q7-2 12 3 5-5 12-3v17q-7-2-12 2-5-4-12-2Zm12 3v16"/><path d="M26 11v9l2-2 2 1v-8"/></g></svg>'
  ))
  icons('#account .profileGroup > button,#account .profileGroup > details > summary',['clock','notes','heart','palette','backup','sync','bin','bell','list','info'])
  icons('.discover-tools button',['download','books','heart','wifi'])
  icons('.reader-footer .options:last-child button',['list','voice','palette','font','sliders'])
}
