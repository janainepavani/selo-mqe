// App do selo Músicas que Evangelizam: GitHub Pages + Firebase (Auth e Firestore)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc, getDoc, writeBatch,
  serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage, ref as sref, uploadBytesResumable, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { firebaseConfig, appCheckSiteKey } from "./firebase-config.js";

const ADMIN_EMAIL = "janaine@janainepavani.com";
const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fs = getFirestore(fb);
const st = getStorage(fb);
// Temas padrão e palavras-chave (sem acento; * no fim = qualquer final da palavra). Editáveis na aba Equipe.
const TEMAS_PADRAO = [
  { nome: "Adoração e louvor", palavras: "ador*, louv*, aleluia, hosana, exalt*, bendit*, bendig*, digno, santo santo" },
  { nome: "Confiança e entrega", palavras: "confi*, entreg*, abandon*, descans*, nao temas, nao temerei, refugio, rocha, fortaleza, em tuas maos" },
  { nome: "Misericórdia e perdão", palavras: "misericord*, perdo*, perdao, pecad*, culpa, compaixao, clemen*" },
  { nome: "Cruz e Paixão", palavras: "cruz, calvario, chaga*, cravo*, espinho*, sangue, madeiro, paixao, crucific*, lado aberto, ferid*, golgota" },
  { nome: "Santas Chagas", palavras: "chaga*, lado aberto, transpassad*, traspassad*, feridas" },
  { nome: "Ressurreição e esperança", palavras: "ressusc*, ressurrei*, ele vive, sepulcro, tumulo vazio, esperanc*, vitoria, venceu a morte" },
  { nome: "Maria", palavras: "maria, mae de deus, nossa senhora, virgem, ave, rosario, terco, imaculad*, rainha, mae do ceu" },
  { nome: "Espírito Santo", palavras: "espirito santo, espirito de deus, pentecost*, sopro, consolador, paraclito, uncao, fogo santo" },
  { nome: "Eucaristia", palavras: "eucarist*, hostia, altar, comunhao, pao da vida, pao do ceu, sacrario, ostensorio, corpo e sangue" },
  { nome: "Cura e libertação", palavras: "cura, curar, curou, cura-me, libert*, cadeias, correntes, milagre*, restaur*" },
  { nome: "Família", palavras: "familia*, lar, meus filhos, nossos filhos, esposo, esposa, pai e mae" },
  { nome: "Missão e evangelização", palavras: "missao, mission*, anunci*, evangeliz*, ide, profet*, testemunh*, envia-me, eis-me aqui" },
  { nome: "Oração", palavras: "oracao, orar, oro, rezar, rezo, prece, clamo, clamor, de joelhos" },
  { nome: "Natal", palavras: "natal, menino deus, presepio, belem, manjedoura, pastores, noite feliz, emanuel" },
  { nome: "Quaresma", palavras: "quaresma, deserto, jejum, cinzas, conversao, penitencia, volta para mim, rasgai" }
];
const temasAtivos = () => S.temas.length ? S.temas.slice().sort((a, b) => (a.ordem ?? 99) - (b.ordem ?? 99)) : TEMAS_PADRAO;
const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const reEsc = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Um tema entra quando as palavras dele aparecem pelo menos 2 vezes na letra (refrões repetem, citações soltas não contam)
function temasDaLetra(letra) {
  const L = " " + norm(letra).replace(/[^a-z0-9\- ]+/g, " ") + " ";
  return temasAtivos().filter(t => {
    let n = 0;
    for (let k of String(t.palavras || "").split(",").map(x => norm(x).trim()).filter(Boolean)) {
      const pre = k.endsWith("*"); if (pre) k = k.slice(0, -1).trim();
      const m = L.match(new RegExp("[^a-z0-9]" + reEsc(k).replace(/ +/g, " +") + (pre ? "" : "(?=[^a-z0-9])"), "g"));
      n += m ? m.length : 0;
    }
    return n >= 2;
  }).map(t => t.nome);
}
let fTemasOff = [];
let fTemas = [];
// Adaptador com a mesma forma usada pelo app (collection().onSnapshot, doc().set/update/delete)
const db = {
  collection: c => ({ onSnapshot: (cb, err) => onSnapshot(collection(fs, c), s => cb({ docs: s.docs }), err) }),
  doc: p => { const r = doc(fs, p); return { set: d => setDoc(r, d), update: d => updateDoc(r, d), delete: () => deleteDoc(r) }; }
};

const ETAPAS=["Aguardando arquivos","Curadoria","Pós-produção","Aprovação final","Conversa com o artista","Planejar lançamento","Aprovação do artista","Com a ONErpm","Lançada","Retida"];
const E_ONE=7,E_LANC=8,E_RET=9; // 0 a 6: em trabalho · 7: enviada à ONErpm (Próximos lançamentos) · 8: Catálogo · 9: Retida, separada
const emTrabalho=f=>+f.etapa<E_ONE; // 0: ainda esperando receber os arquivos da música
const DIR=["Liberação pendente","Liberação pedida","Liberado","Não liberado","Só cadastrar","Cadastrada"]; // 0 a 3: música de terceiros · 4 e 5: obra própria, sem liberação
const MES=["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
const TOK = new URLSearchParams(location.search).get("aprovar");
const TOKD = new URLSearchParams(location.search).get("dados");
const S={pedidos:[],aprov:[],vitrine:[],parceiro:false,streams:[],diario:[],printRes:null,temas:[],tema:"",temasEd:null,canEdit:false,isAdmin:false,users:[],allowed:[],met:"spotify_ouvintes",faixas:[],pend:[],nums:[],frentes:[],fr:"",frEdit:null,etapa:-1,q:"",view:"faixas",ok:false};
try{S.fr=localStorage.getItem("selo-frente")||"";S.ordCat=localStorage.getItem("selo-ordcat")||"az"}catch(e){}
const FR=()=>S.frentes.slice().sort((a,b)=>(a.ordem??99)-(b.ordem??99)||(a.nome||"").localeCompare(b.nome||"","pt"));
const frNome=id=>(S.frentes.find(f=>f.id===id)||{}).nome||"Sem frente";
const vis=()=>S.fr?S.faixas.filter(f=>f.frente===S.fr):S.faixas;
function frRow(){
  const ed=S.frEdit;
  const chips=[`<button data-fr="" class="${S.fr===""?"on":""}">Todas</button>`].concat(FR().map(f=>ed===f.id?`<input id="frIn" value="${esc(f.nome)}" aria-label="Novo nome da frente">`:`<button data-fr="${esc(f.id)}" class="${S.fr===f.id?"on":""}">${esc(f.nome)}</button>`));
  if(S.canEdit){chips.push(ed==="new"?`<input id="frIn" placeholder="Nome da nova frente" aria-label="Nome da nova frente">`:`<button class="ghost" data-frnew>+ Nova frente</button>`);
  if(S.fr&&!ed)chips.push(`<button class="ghost" data-frren>Renomear</button>`);}
  $("fr").innerHTML=chips.join("");
  const i=$("frIn");if(i){i.focus();i.select()}
}
async function saveFr(){
  const i=$("frIn");if(!i||!db)return;const nome=i.value.trim(),ed=S.frEdit;S.frEdit=null;
  if(nome){if(ed==="new"){const id=nid();S.fr=id;await db.doc("frentes/"+id).set({nome,ordem:S.frentes.length+1}).catch(()=>{})}
  else await db.doc("frentes/"+ed).update({nome}).catch(()=>{})}
  render();
}
let editId=null,delArm=false;
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const hoje=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const fmt=s=>{if(!s)return"";const[y,m,d]=s.split("-");return +d+" "+MES[+m-1]+" "+y};

$("fEtapa").innerHTML=ETAPAS.map((e,i)=>`<option value="${i}">${e}</option>`).join("").replace(`<option value="${E_RET}">Retida</option>`,`<option value="${E_RET}">Retida (separada: não aprovada ou artista não topou)</option>`);

function rule(){
  const c=ETAPAS.map((_,i)=>vis().filter(f=>+f.etapa===i).length);
  $("rule").innerHTML=ETAPAS.map((e,i)=>(i===0||i===E_RET)&&!c[i]?"":`<button class="st${i===E_RET?" ret":""}${S.etapa===i?" on":""}" data-e="${i}" aria-pressed="${S.etapa===i}"><b>${c[i]}</b><span>${i===E_RET?"Retidas":e}</span></button>`).join("");
  const abertas=S.pend.filter(p=>!p.feito).length;
  $("sum").textContent=S.ok?`${vis().length} faixas ${S.fr?"em "+frNome(S.fr):"no fluxo"} · ${abertas} pendências abertas`:"Carregando o selo…";
}

const proxL=()=>vis().filter(f=>+f.etapa===E_ONE);
function faixas(){
  let L=S.etapa>=0?vis().slice():vis().filter(emTrabalho);
  const chipsF=stChips(L);L=filtraSt(L);
  if(S.tema)L=L.filter(f=>(f.temas||[]).includes(S.tema));
  if(S.etapa>=0)L=L.filter(f=>+f.etapa===S.etapa);
  const q=S.q.toLowerCase();
  if(q)L=L.filter(f=>[f.titulo,f.projeto,f.artista,f.compositor,f.notas,f.letra,...(f.temas||[])].join(" ").toLowerCase().includes(q));
  const filtro=S.etapa>=0?`<button class="btn" id="clr">Mostrar todas as etapas</button>`:"";
  const ordem=FR().map(f=>f.id).concat([""]);
  const porFr={};L.forEach(f=>{const k=ordem.includes(f.frente)?f.frente:"";(porFr[k]??=[]).push(f)});
  const blocos=ordem.filter(k=>porFr[k]).map(k=>(S.fr?"":`<h2 class="frh">${esc(frNome(k))}<span>${porFr[k].length}</span></h2>`)+projetos(porFr[k])).join("");
  const novas=S.aprov.filter(a=>a.status!=="enviado"&&!a.visto);
  const banner=novas.length?`<div class="note"><b>${novas.length===1?"Resposta de artista":"Respostas de artistas"}</b>${novas.map(a=>`<div class="pd"><div style="flex:1"><div class="t">${esc(a.titulo)}</div><div style="color:var(--mut);font-size:14px">${esc(a.nomeResp||a.artista||"")} ${a.status==="aprovado"?"aprovou":"pediu ajustes"}</div></div><button class="btn" data-id="${esc(a.faixa)}" data-abre>Ver</button></div>`).join("")}</div>`:"";
  const pedR=S.pedidos.filter(p=>p.status==="respondido"&&!p.aplicado&&!p.visto);
  const banner2=pedR.length?`<div class="note"><b>${pedR.length===1?"Dados recebidos do produtor":"Dados recebidos dos produtores"}</b>${pedR.map(p=>p.tipo==="album"?`<div class="pd"><div style="flex:1"><div class="t">${esc((p.resposta||{}).album||p.titulo)} (${((p.resposta||{}).faixas||[]).length} músicas)</div><div style="color:var(--mut);font-size:14px">${esc((p.resposta||{}).nomeResp||"")} preencheu o álbum. As músicas vão para as faixas, no projeto do álbum.</div></div><button class="btn pri" data-pedapl="${esc(p.id)}">Aplicar o álbum</button></div>`:`<div class="pd"><div style="flex:1"><div class="t">${esc((p.resposta||{}).titulo||p.titulo)}</div><div style="color:var(--mut);font-size:14px">${esc((p.resposta||{}).nomeResp||"")} preencheu. Confira e aplique na faixa.</div></div><button class="btn" data-id="${esc(p.faixa)}" data-abre>Ver</button></div>`).join("")}</div>`:"";
  const novoPed=S.canEdit?`<form class="bar ed" id="pedNovo"><select id="pedTipo" aria-label="Música ou álbum" style="flex:0 1 150px"><option value="single">Música</option><option value="album">Álbum ou EP</option></select><input id="pedTit" placeholder="Nome da música ou do álbum, para pedir os dados ao produtor" aria-label="Nome"><button class="btn">Pedir dados</button></form>`:"";
  return banner+banner2+novoPed+chipsF+`<div class="bar"><input id="q" type="search" placeholder="Buscar faixa, artista, tema ou trecho da letra" value="${esc(S.q)}" aria-label="Buscar"><select id="temaF" aria-label="Filtrar por tema" style="flex:0 1 200px"><option value="">Todos os temas</option>${[...new Set([...temasAtivos().map(t=>t.nome),...S.faixas.flatMap(f=>f.temas||[])])].map(t=>`<option${S.tema===t?" selected":""}>${esc(t)}</option>`).join("")}</select><button class="btn pri ed" id="add">Nova faixa</button><button class="btn ed" id="addAlb">Novo álbum</button>${filtro}</div>`+
  (L.length?blocos:`<p class="empty">Nenhuma faixa ${S.q||S.etapa>=0||S.fr?"com esse filtro":"ainda"}.</p>`);
}
function proximos(){
  const L0=proxL(),L=filtraSt(L0).sort((a,b)=>(a.data||"9").localeCompare(b.data||"9")||(a.titulo||"").localeCompare(b.titulo||"","pt")),h=hoje();
  const ordem=FR().map(f=>f.id).concat([""]),porFr={};L.forEach(f=>{const k=ordem.includes(f.frente)?f.frente:"";(porFr[k]??=[]).push(f)});
  const item=f=>`<div class="prx"><button class="it${stCls(f)}" data-id="${esc(f.id)}" style="flex:1;min-width:0">${f.data?`<div class="dt">${+f.data.split("-")[2]}<small>${MES[+f.data.split("-")[1]-1]}</small></div>`:`<div class="dt" style="font-size:13px">sem<small>data</small></div>`}<div><div class="t">${esc(f.titulo)}</div><div class="m">${esc([f.artista,f.projeto,f.isrc].filter(Boolean).join(" · "))}</div>${stBadge(f)}<div class="tg">${esc(["Enviada à ONErpm em "+fmt(f.enviado),f.data&&f.data<=h?"a data já passou":""].filter(Boolean).join(" · "))}</div></div></button>${S.canEdit?`<button type="button" class="btn" data-online="${esc(f.id)}">Já está no ar</button>`:""}</div>`;
  return stChips(L0)+`<div class="cal"><p class="m" style="color:var(--mut);margin:0 0 10px">Músicas já enviadas para a ONErpm, esperando a data de lançamento. Quando estiver no ar, toque em "Já está no ar" e ela vai para o Catálogo.</p>`+
  (L.length?ordem.filter(k=>porFr[k]).map(k=>(S.fr?"":`<h2 class="frh">${esc(frNome(k))}<span>${porFr[k].length}</span></h2>`)+`<section class="grp">${porFr[k].map(item).join("")}</section>`).join(""):`<p class="empty">Nenhuma música enviada à ONErpm esperando lançamento${S.fr?" nesta frente":""}. Na ficha da faixa, marque "Já foi enviada para a ONErpm".</p>`)+`</div>`;
}
document.addEventListener("click",async e=>{const b=e.target.closest("[data-online]");if(!b||!S.canEdit)return;const f=S.faixas.find(x=>x.id===b.dataset.online);if(!f)return;
  try{await updateDoc(doc(fs,"faixas",f.id),{etapa:E_LANC,data:f.data||hoje()});pubVitrine(f.id,{...f,etapa:E_LANC});logAuto(f.titulo+" está no ar e foi para o Catálogo.");toast(f.titulo+" foi para o Catálogo.")}catch(x){toast("Não deu certo: "+(x.code||x.message))}});
// ---------- Status de preenchimento: vermelho (ainda não revisada), amarelo (falta dado), verde (completa) ----------
function statusFaixa(f) {
  const r = f.meta || {}, falta = [], tem = v => (v || "").toString().trim();
  if (!tem(f.artista)) falta.push("artista");
  if (!tem(f.compositor) && !tem(r.compositores)) falta.push("compositores");
  if (!tem(f.isrc)) falta.push("ISRC");
  if (!tem(f.letra)) falta.push("letra"); else if (!f.letraOk) falta.push("conferir a letra");
  if (!(f.temas || []).length) falta.push("temas");
  if (!tem(f.ficha) && !tem(r.musicos) && !tem(r.produtor)) falta.push("ficha técnica");
  if (!f.frente) falta.push("frente");
  if (+f.etapa >= 5 && +f.etapa <= E_LANC && !f.data) falta.push("data de lançamento");
  const s = !falta.length ? "ok" : f.revisadoEm ? "inc" : "nao";
  return { s, falta };
}
const ST_NOME = { nao: "Não revisada", inc: "Incompleta", ok: "Completa" };
const stCls = f => S.parceiro || !f ? "" : " st-" + statusFaixa(f).s;
const stBadge = f => { if (S.parceiro || !f) return ""; const { s, falta } = statusFaixa(f); return (+f.etapa === E_RET ? `<span class="stb aj">Retida${f.retida?.motivo === "artista" ? ": artista não topou" : ""}</span>` : "") + `<span class="stb ${s}">${s === "ok" ? "Completa" : s === "nao" ? "Não revisada" : "Falta " + falta.length}</span>`; };
const filtraSt = L => S.stF && !S.parceiro ? L.filter(f => statusFaixa(f).s === S.stF) : L;
function stChips(L) {
  if (S.parceiro) return "";
  const n = { nao: 0, inc: 0, ok: 0 }; L.forEach(f => n[statusFaixa(f).s]++);
  const naj = 0;
  return `<div class="stc${naj ? " c5" : ""}">${[["", "Todas", L.length], ["nao", "Não revisadas", n.nao], ["inc", "Incompletas", n.inc], ["ok", "Completas", n.ok], ...(naj ? [["aj", "Retidas", naj]] : [])].map(([k, t, q]) => `<button type="button" class="stchip ${k}${(S.stF || "") === k ? " on" : ""}" data-stf="${k}"><b>${q}</b><span>${t}</span></button>`).join("")}</div>`;
}
document.addEventListener("click", e => { const b = e.target.closest("[data-stf]"); if (!b) return; S.stF = b.dataset.stf; render(); });
let RECOLHE=(()=>{try{return new Set(JSON.parse(localStorage.getItem("mqeRecolhe")||"[]"))}catch(x){return new Set()}})();
const salvaRecolhe=()=>{try{localStorage.setItem("mqeRecolhe",JSON.stringify([...RECOLHE]))}catch(x){}};
document.addEventListener("click",e=>{const t=e.target.closest("[data-grp]");if(t){const k=t.dataset.grp;RECOLHE.has(k)?RECOLHE.delete(k):RECOLHE.add(k);salvaRecolhe();render();return}
  const ta=e.target.closest("[data-grpall]");if(ta){const ks=[...document.querySelectorAll("[data-grp]")].map(x=>x.dataset.grp);if(ta.dataset.grpall==="1")ks.forEach(k=>RECOLHE.add(k));else ks.forEach(k=>RECOLHE.delete(k));salvaRecolhe();render();}});
function projetos(L){
  const g={};L.forEach(f=>{(g[f.projeto||"Sem projeto"]??=[]).push(f)});
  const ks=Object.keys(g).sort((a,b)=>a.localeCompare(b,"pt"));
  const busca=!!(S.q||S.tema);
  return (ks.length>1?`<div class="grpall"><button type="button" class="btn" data-grpall="1">Recolher todos</button><button type="button" class="btn" data-grpall="0">Abrir todos</button></div>`:"")+ks.map(k=>{const fecha=RECOLHE.has(k)&&!busca;return `<section class="grp${fecha?" fechado":""}"><h2><button type="button" class="grpt" data-grp="${esc(k)}" aria-expanded="${!fecha}"><span class="seta">${fecha?"▸":"▾"}</span> ${esc(k)}</button><span>${g[k].length}</span></h2>${!fecha&&k!=="Sem projeto"&&S.canEdit?`<div class="albbar"><button type="button" class="btn" data-albabre="${esc(k)}">Abrir o álbum</button><button type="button" class="btn" data-albapv="${esc(k)}">Enviar álbum para aprovação</button></div>`:""}`+(fecha?"":
    g[k].sort((a,b)=>k==="Sem projeto"?(a.titulo||"").localeCompare(b.titulo||"","pt"):((+(a.meta||{}).faixaNum||999)-(+(b.meta||{}).faixaNum||999)||(a.titulo||"").localeCompare(b.titulo||"","pt"))).map(f=>`<button class="it${stCls(f)}" data-id="${esc(f.id)}"><div><div class="t">${k!=="Sem projeto"&&(f.meta||{}).faixaNum?`<span class="fnum">${esc(f.meta.faixaNum)}.</span> `:""}${esc(f.titulo)}</div><div class="m">${esc([f.artista,f.compositor&&("comp. "+f.compositor),f.tipo].filter(Boolean).join(" · "))}</div>${(f.arquivos||[]).length||(f.temas||[]).length||apvStatus(f.id)?`<div class="tg">${esc([apvStatus(f.id),(f.arquivos||[]).length?"Áudio":"",...(f.temas||[])].filter(Boolean).join(" · "))}</div>`:""}${f.notas?`<div class="m">${esc(f.notas)}</div>`:""}${(()=>{const h=(f.historico||[]).filter(x=>x.texto).sort((a,b)=>b.em-a.em)[0];return h?`<div class="m ult">Última anotação (${fmt(isoD(new Date(h.em)))}): ${esc(h.texto.length>110?h.texto.slice(0,110)+"…":h.texto)}</div>`:""})()}</div><div class="r">${stBadge(f)}<span class="pill">${ETAPAS[+f.etapa]||""}</span><span class="pill d${+f.direitos||0}">${DIR[+f.direitos||0]}</span>${f.data?`<span class="m">${fmt(f.data)}</span>`:""}</div></button>`).join(""))+`</section>`}).join("");
}

function calendario(){
  const L=vis().filter(f=>f.data).sort((a,b)=>a.data.localeCompare(b.data));
  const sem=vis().filter(f=>!f.data&&+f.etapa<E_LANC).length;
  const g={};L.forEach(f=>{const[y,m]=f.data.split("-");(g[y+"-"+m]??=[]).push(f)});
  const h=hoje();
  return `<div class="cal"><p class="m" style="color:var(--mut);margin:0 0 6px">${sem} faixas ainda sem data. Toque numa faixa para marcar o lançamento.</p>`+
  (L.length?Object.keys(g).map(k=>{const[y,m]=k.split("-");return `<section class="grp"><h2><span>${MES[+m-1]} ${y}</span><span>${g[k].length}</span></h2>`+g[k].map(f=>{const d=f.data.split("-");return `<button class="it" data-id="${esc(f.id)}"${f.data<h?' style="opacity:.6"':""}><div class="dt">${+d[2]}<small>${MES[+d[1]-1]}</small></div><div><div class="t">${esc(f.titulo)}</div><div class="m">${esc([f.artista,f.projeto].filter(Boolean).join(" · "))}</div></div><div class="r"><span class="pill">${ETAPAS[+f.etapa]}</span><span class="pill d${+f.direitos||0}">${DIR[+f.direitos||0]}</span></div></button>`}).join("")+`</section>`}).join("")
  :`<p class="empty">Nenhum lançamento com data marcada ainda.</p>`)+`</div>`;
}

function pendencias(){
  const ab=S.pend.filter(p=>!p.feito).sort((a,b)=>(a.prazo||"9").localeCompare(b.prazo||"9"));
  const fe=S.pend.filter(p=>p.feito);
  const row=p=>`<div class="pd${p.feito?" done":""}"><input type="checkbox" data-ck="${esc(p.id)}" ${p.feito?"checked":""} ${S.canEdit?"":"disabled"} aria-label="Concluída"><div><div class="t">${esc(p.texto)}</div><div class="m" style="color:var(--mut);font-size:14px">${esc([p.area,p.prazo&&("até "+fmt(p.prazo))].filter(Boolean).join(" · "))}</div></div><button class="x ed" data-rm="${esc(p.id)}" aria-label="Excluir pendência">✕</button></div>`;
  return `<form class="bar ed" id="pform"><input id="pTexto" placeholder="Nova pendência" required aria-label="Nova pendência"><select id="pArea" aria-label="Área"><option>Direitos</option><option>ONErpm</option><option>Produção</option><option>Plataformas</option><option>Planejamento</option><option>Equipe</option></select><input id="pPrazo" type="date" aria-label="Prazo" style="flex:0 1 170px"><button class="btn pri">Adicionar</button></form>`+
  `<section class="grp"><h2><span>Abertas</span><span>${ab.length}</span></h2>${ab.map(row).join("")||'<p class="empty">Tudo em dia.</p>'}</section>`+
  (fe.length?`<details class="grp"><summary style="cursor:pointer;color:var(--mut);font-weight:600;padding:14px 0">Concluídas (${fe.length})</summary>${fe.map(row).join("")}</details>`:"");
}

const METS=[
 {k:"spotify_ouvintes",g:"Streaming",n:"Spotify · ouvintes mensais"},
 {k:"spotify_seg",g:"Streaming",n:"Spotify · seguidores"},
 {k:"streams_mes",g:"Streaming",n:"Streams no mês (todas as plataformas)"},
 {k:"apple_plays",g:"Streaming",n:"Apple Music · plays no mês"},
 {k:"deezer_fas",g:"Streaming",n:"Deezer · fãs"},
 {k:"ig_seg",g:"Instagram",n:"Instagram · seguidores"},
 {k:"ig_alcance",g:"Instagram",n:"Instagram · alcance no mês"},
 {k:"yt_insc",g:"YouTube",n:"YouTube · inscritos"},
 {k:"yt_views",g:"YouTube",n:"YouTube · visualizações no mês"}];
const mNome=k=>(METS.find(m=>m.k===k)||{n:k}).n;
const recs=k=>S.nums.map(n=>({...n,metrica:n.metrica||"spotify_ouvintes",v:+(n.valor??n.ouvintes)})).filter(n=>n.metrica===k&&n.data).sort((a,b)=>a.data.localeCompare(b.data));
const nf=v=>Number(v).toLocaleString("pt-BR");
function numeros(){
  const card=m=>{const L=recs(m.k),u=L[L.length-1],p=L[L.length-2];const d=u&&p?u.v-p.v:null;
    return `<button class="mc${S.met===m.k?" on":""}" data-met="${m.k}"><span class="mn">${esc(m.n)}</span><b>${u?nf(u.v):"–"}</b><span class="md">${u?(u.criadoEm?"atualizado em "+quando(u.criadoEm):fmt(u.data)):"sem registro"}${d!==null?` · <i class="${d>=0?"up":"dn"}">${d>=0?"+":""}${nf(d)}</i>`:""}</span></button>`};
  const ultimo=Math.max(0,...S.nums.map(n=>n.criadoEm||0),...S.streams.map(x=>x.importado||0));
  const dias=ultimo?Math.floor((Date.now()-ultimo)/864e5):null;
  const aviso=`<div class="note" style="${dias!==null&&dias<7?"border-color:var(--line)":""}"><b>${ultimo?"Números atualizados em "+quando(ultimo):"Os números ainda não foram atualizados"}</b>${dias!==null&&dias>=7?`<p style="margin:4px 0 0">Já faz ${dias} dias. Hora de atualizar: prints do Spotify for Artists, do Instagram e do YouTube${new Date().getDate()<=10?", e o relatório do mês da ONErpm":""}.</p>`:`<p style="margin:4px 0 0;color:var(--mut)">A atualização é feita à mão, toda segunda-feira.</p>`}</div>`;
  const grupos=["Streaming","Instagram","YouTube"].map(g=>`<h2 class="frh">${g}</h2><div class="mg">${METS.filter(m=>m.g===g).map(card).join("")}</div>`).join("");
  const L=recs(S.met);
  return aviso+crescimento()+streamsBox()+grupos+`<section class="det"><h2 class="frh">${esc(mNome(S.met))}<span>${L.length} registros</span></h2>`+
  `<div class="fig"><svg id="chart" role="img" aria-label="Evolução de ${esc(mNome(S.met))}"></svg></div>`+
  printBox()+`<form class="bar ed" id="nform"><select id="nMet" aria-label="Métrica">${METS.map(m=>`<option value="${m.k}"${m.k===S.met?" selected":""}>${esc(m.n)}</option>`).join("")}</select><input id="nData" type="date" required aria-label="Data" style="flex:0 1 170px" value="${hoje()}"><input id="nOuv" type="number" min="0" placeholder="Valor" required aria-label="Valor" style="flex:0 1 140px"><input id="nNota" placeholder="Nota (ex.: depois do lançamento X)" aria-label="Nota"><button class="btn pri">Registrar</button></form>`+
  `${L.slice().reverse().map(n=>`<div class="pd"><div><div class="t">${nf(n.v)}</div><div style="color:var(--mut);font-size:14px">${esc([fmt(n.data),n.nota].filter(Boolean).join(" · "))}</div></div><button class="x ed" data-nrm="${esc(n.id)}" aria-label="Excluir registro">✕</button></div>`).join("")||'<p class="empty">Nenhum registro desta métrica ainda.</p>'}</section>`;
}

function chart(){
  const s=$("chart");if(!s)return;
  const L=recs(S.met);
  const W=s.clientWidth,H=s.clientHeight;
  if(L.length<2){s.innerHTML=`<text x="${W/2}" y="${H/2}" text-anchor="middle" fill="currentColor" opacity=".6" font-size="14">Registre mais uma data para ver a curva</text>`;return}
  const t=L.map(n=>new Date(n.data+"T12:00").getTime()),v=L.map(n=>n.v);
  const x0=Math.min(...t),x1=Math.max(...t),y1=Math.max(...v)*1.1||1,pl=16,pr=16,pt=26,pb=28;
  const X=a=>pl+(a-x0)/(x1-x0||1)*(W-pl-pr),Y=a=>H-pb-a/y1*(H-pt-pb);
  const d=t.map((a,i)=>(i?"L":"M")+X(a).toFixed(1)+" "+Y(v[i]).toFixed(1)).join("");
  const lx=X(t[t.length-1]),ly=Y(v[v.length-1]);
  s.innerHTML=`<path d="${d}" fill="none" stroke="#5BAA3C" stroke-width="3" stroke-linejoin="round"/>`+t.map((a,i)=>`<circle cx="${X(a)}" cy="${Y(v[i])}" r="4" fill="#5BAA3C"/>`).join("")+
  `<text x="${Math.min(lx,W-pr)}" y="${Math.max(ly-10,16)}" text-anchor="end" font-size="13" font-weight="600" fill="currentColor">${nf(v[v.length-1])}</text>`+
  (W>520?`<text x="${pl}" y="${H-8}" font-size="13" fill="currentColor" opacity=".6">${fmt(L[0].data)}</text><text x="${W-pr}" y="${H-8}" font-size="13" text-anchor="end" fill="currentColor" opacity=".6">${fmt(L[L.length-1].data)}</text>`:"");
}
const ro=new ResizeObserver(chart);

function render(){
  if(S.fr&&S.ok&&!S.frentes.some(f=>f.id===S.fr))S.fr="";
  if(!(document.activeElement&&document.activeElement.id==="frIn"))frRow();
  rule();
  for(const a of document.querySelectorAll("#tabs a"))a.classList.toggle("on",a.dataset.v===S.view);
  document.body.classList.toggle("ro",!S.canEdit);
  $("tabEq").hidden=!S.isAdmin;
  badgeEq();
  if(!S.ok)return;
  const ae=document.activeElement,keepQ=ae&&ae.id==="q",pos=keepQ?ae.selectionStart:0;
  $("main").innerHTML=({faixas,proximos,calendario,pendencias,numeros,equipe,diario,catalogo,relatorio,videos})[S.view]();
  if(keepQ){const q=$("q");q.focus();q.setSelectionRange(pos,pos)}
  if(S.view==="numeros"){ro.disconnect();ro.observe($("chart"));chart()}
  $("projs").innerHTML=[...new Set(S.faixas.map(f=>f.projeto).filter(Boolean))].map(p=>`<option value="${esc(p)}">`).join("");
}

function route(){const h=location.hash.slice(1);if(S.parceiro){S.view=h==="numeros"?"numeros":"catalogo";render();return}S.view=(["faixas","proximos","catalogo","calendario","pendencias","numeros","diario","relatorio"].includes(h)||(h==="equipe"&&S.isAdmin))?h:"faixas";render()}
addEventListener("hashchange",route);

function openSheet(f){
  editId=f?f.id:null;delArm=false;
  S.ecadRes=null; renderEcad(f); renderHist(f);
  { const n=$("fNums"); if(n) n.innerHTML=f?numerosDaFaixa(f):""; if(n) n.closest(".f").hidden=!f; }
  { const b=$("fStat"); if(b){ if(!f){b.hidden=true;} else { const st=statusFaixa(f); b.hidden=false; b.className="fstat "+st.s;
    b.innerHTML=st.s==="ok"?`<b>Completa</b><span>Todos os dados principais estão preenchidos.</span>`:`<b>${st.s==="nao"?"Ainda não revisada":"Incompleta"}</b><span>Falta: ${esc(st.falta.join(", "))}.${st.s==="nao"?" Quando você salvar esta ficha, ela sai do vermelho.":""}</span>`; } } }
  $("ftitle").textContent=f?"Editar faixa":"Nova faixa";
  $("fFrente").innerHTML=`<option value="">Sem frente</option>`+FR().map(x=>`<option value="${esc(x.id)}">${esc(x.nome)}</option>`).join("");
  $("fFrente").value=f?(f.frente||""):S.fr;
  $("fTitulo").value=f?.titulo||"";$("fProjeto").value=f?.projeto||"";$("fArtista").value=f?.artista||"";
  $("fEtapa").value=f?(+f.etapa||0):(S.etapa>=0&&S.etapa<E_ONE?S.etapa:1);$("fTopou").value=f?.topou||"";$("fLetraOk").checked=!!f?.letraOk;$("fLetraOkInfo").textContent=f?.letraOk?"por "+(f.letraOk.por||"").split("@")[0]+" em "+fmt(isoD(new Date(f.letraOk.em))):"";$("fDireitos").value=f?+f.direitos||0:0;
  $("fCompositor").value=f?.compositor||"";$("fTipo").value=f?.tipo||"A confirmar";
  $("fData").value=f?.data||"";$("fNotas").value=f?.notas||"";$("fObsArt").value=f?.obsArtista||"";$("fObsOne").value=f?.obsOne||"";$("obsEuBox").hidden=!S.isAdmin;$("fObsEu").value=f&&S.isAdmin?((S.privado||[]).find(x=>x.id===f.id)?.texto||""):"";$("fIsrc").value=f?.isrc||"";$("fVitrine").checked=!!f?.vitrine;$("fLink").value=f?.link||"";
  $("fLetra").value=f?.letra||"";$("fDrive").value=f?.drive||"";fTemas=(f?.temas||[]).slice();fTemasOff=[];if($("tmMsg"))$("tmMsg").textContent="";
  fVideos=JSON.parse(JSON.stringify(f?.videos||[]));renderVid();setDrive();renderTemas();renderArq(f);renderTr();$("fFicha").value=f?.ficha||"";$("fPitch").value=f?.pitch||"";renderApv(f);renderPed(f);if(f)marcarVisto(f.id);
  $("fDel").style.display=f?"":"none";$("fDel").textContent="Excluir";
  $("ftitle").textContent=S.canEdit?$("ftitle").textContent:"Faixa";
  for(const el of $("form").querySelectorAll("input,select,textarea"))el.disabled=!S.canEdit;
  $("sheet").classList.add("open");$("fTitulo").focus();
}
const close=()=>$("sheet").classList.remove("open");
$("fCancel").onclick=close;
$("sheet").onclick=e=>{if(e.target.id==="sheet")close()};
addEventListener("keydown",e=>{
  if(e.target.id==="frIn"){if(e.key==="Enter"){e.preventDefault();saveFr()}if(e.key==="Escape"){S.frEdit=null;frRow()}return}
  if(e.key==="Escape")close()});
document.addEventListener("focusout",e=>{if(e.target.id==="frIn")setTimeout(()=>{if(S.frEdit)saveFr()},0)});
$("form").onsubmit=async e=>{
  e.preventDefault();if(!db||!S.canEdit)return;
  const id=editId||nid(),old=S.faixas.find(f=>f.id===id);
  const data={frente:$("fFrente").value,titulo:$("fTitulo").value.trim(),projeto:$("fProjeto").value.trim(),artista:$("fArtista").value.trim(),etapa:+$("fEtapa").value,topou:$("fTopou").value,letraOk:$("fLetraOk").checked?(old?.letraOk||{por:(auth.currentUser?.email||"").toLowerCase(),em:Date.now()}):null,direitos:+$("fDireitos").value,compositor:$("fCompositor").value.trim(),tipo:$("fTipo").value,data:$("fData").value,notas:$("fNotas").value.trim(),videos:fVideos.filter(v=>v.yt||v.onde||v.tipo).map(v=>({tipo:v.tipo||"Clipe oficial",yt:/^https:\/\//.test(v.yt||"")?v.yt.trim():"",onde:(v.onde||"").trim(),pub:!!v.pub,cid:!!v.cid,spot:!!v.spot})),letra:$("fLetra").value.trim(),pitch:$("fPitch").value.trim(),ficha:$("fFicha").value.trim(),drive:/^https:\/\//.test($("fDrive").value.trim())?$("fDrive").value.trim():"",isrc:$("fIsrc").value.trim().toUpperCase().replace(/[^A-Z0-9]/g,""),link:/^https:\/\//.test($("fLink").value.trim())?$("fLink").value.trim():"",vitrine:$("fVitrine").checked,plays:old?.plays??null,playsData:old?.playsData||"",temas:fTemas.slice(),arquivos:old?.arquivos||[],obsArtista:$("fObsArt").value.trim(),obsOne:$("fObsOne").value.trim(),criado:old?.criado||Date.now(),revisadoEm:Date.now(),enviado:old?.enviado||""};
  if(old){const{id:_i,...resto}=old;for(const k in resto)if(!(k in data))data[k]=resto[k]}
  if(data.etapa===E_RET&&+old?.etapa!==E_RET)data.retida={em:Date.now(),de:old?+old.etapa:0,motivo:"",texto:""};
  if(data.etapa===E_ONE&&!old?.enviado)data.enviado=hoje();
  if(old&&+old.etapa!==data.etapa)data.historico=[...(data.historico||old.historico||[]),{em:Date.now(),autor:(auth.currentUser?.email||"").toLowerCase(),texto:"",de:+old.etapa,para:data.etapa,auto:true}];
  close();
  if(S.isAdmin){const eu=$("fObsEu").value.trim(),ant=(S.privado||[]).find(x=>x.id===id)?.texto||"";if(eu!==ant)setDoc(doc(fs,"privado",id),{texto:eu,em:Date.now()}).catch(()=>toast("A observação só para você não foi salva. Falta colar as regras novas do Firestore."));}
  try{await db.doc("faixas/"+id).set(data);pubVitrine(id,data);setTimeout(()=>atualizaAprovs(id),300);if(old&&(data.videos||[]).length>(old.videos||[]).length)logAuto("Vídeo registrado: "+data.titulo+".");if(!old)logAuto("Nova faixa: "+data.titulo+(data.projeto?" ("+data.projeto+")":""));else if(+old.etapa!==data.etapa)logAuto(data.titulo+" passou para "+ETAPAS[data.etapa]+".");else if(+old.direitos!==data.direitos)logAuto(data.titulo+": direitos agora "+DIR[data.direitos].toLowerCase()+".")}catch(err){$("sum").textContent="Não consegui salvar. Tente de novo."}
};
$("fDel").onclick=async()=>{
  if(!S.canEdit)return;
  if(!delArm){delArm=true;$("fDel").textContent="Toque de novo para excluir";return}
  const id=editId;close();try{await db.doc("faixas/"+id).delete();deleteDoc(doc(fs,"vitrine",id)).catch(()=>{})}catch(err){}
};

document.addEventListener("click",async e=>{
  const mc=e.target.closest("[data-met]");
  if(mc){S.met=mc.dataset.met;render();return}
  const fb=e.target.closest("[data-fr]");
  if(fb){S.fr=fb.dataset.fr;S.etapa=-1;try{localStorage.setItem("selo-frente",S.fr)}catch(x){}render();return}
  if(e.target.closest("[data-frnew]")&&S.canEdit){S.frEdit="new";frRow();return}
  if(e.target.closest("[data-frren]")&&S.canEdit){S.frEdit=S.fr;frRow();return}
  const st=e.target.closest(".st");
  if(st){const i=+st.dataset.e;S.etapa=S.etapa===i?-1:i;const v=i===E_ONE?"proximos":i===E_LANC?"catalogo":"faixas";if(S.etapa>=0&&i!==E_ONE&&i!==E_LANC)S.stF="";if(S.view!==v)location.hash=v;render();return}
  if(e.target.id==="clr"){S.etapa=-1;render();return}
  if(e.target.id==="add"){openSheet(null);return}
  const it=e.target.closest(".it");
  if(it){if(S.parceiro){openVer(it.dataset.id);return}openSheet(S.faixas.find(f=>f.id===it.dataset.id));return}
  const rm=e.target.closest("[data-rm]");
  if(rm&&db&&S.canEdit){await db.doc("pend/"+rm.dataset.rm).delete().catch(()=>{});return}
  const nr=e.target.closest("[data-nrm]");
  if(nr&&db&&S.canEdit){await db.doc("nums/"+nr.dataset.nrm).delete().catch(()=>{});return}
});
document.addEventListener("change",async e=>{
  const id=e.target.dataset?.ck;
  if(id&&db&&S.canEdit){await db.doc("pend/"+id).update({feito:e.target.checked}).catch(()=>{});const p=S.pend.find(x=>x.id===id);if(p&&e.target.checked)logAuto("Pendência concluída: "+p.texto)}
});
document.addEventListener("input",e=>{if(e.target.id==="q"){S.q=e.target.value;render()}});
document.addEventListener("change",e=>{if(e.target.id==="temaF"){S.tema=e.target.value;render()}if(e.target.id==="vcat"){S.vcat=e.target.value;render()}if(e.target.id==="ordCat"){S.ordCat=e.target.value;try{localStorage.setItem("selo-ordcat",S.ordCat)}catch(x){}render()}});
document.addEventListener("submit",async e=>{
  if(e.target.id==="pform"){e.preventDefault();if(!db||!S.canEdit)return;
    const d={texto:$("pTexto").value.trim(),area:$("pArea").value,prazo:$("pPrazo").value,feito:false,criado:Date.now()};
    if(d.texto)await db.doc("pend/"+nid()).set(d).catch(()=>{})}
  if(e.target.id==="nform"){e.preventDefault();if(!db||!S.canEdit)return;
    const d={criadoEm:Date.now(),metrica:$("nMet").value,data:$("nData").value,valor:+$("nOuv").value,nota:$("nNota").value.trim()};S.met=d.metrica;
    if(d.data){await db.doc("nums/"+nid()).set(d).catch(()=>{});logAuto("Número registrado: "+mNome(d.metrica)+", "+nf(d.valor)+".")}}
});


// ---------- Equipe (só a Janaine) ----------
const ROLE = { editor: "Editora", leitor: "Equipe, só leitura", parceiro: "ONErpm: catálogo e números" };
function equipe() {
  const ok = new Map(S.allowed.map(a => [a.id, a]));
  const porEmail = new Map(S.users.map(u => [(u.email || "").toLowerCase(), u]));
  const ped = S.users.filter(u => u.status === "pending" && !ok.has((u.email || "").toLowerCase())).sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
  const fora = S.users.filter(u => u.status === "blocked" && !ok.has((u.email || "").toLowerCase()));
  const imp = S.faixas.length === 0 ? `<div class="note"><b>Banco vazio.</b> Importe as faixas, frentes, pendências e números do app de teste. O arquivo fica com você, não no GitHub.<div class="acts"><label class="btn pri" style="display:inline-flex;align-items:center">Escolher o arquivo dados-iniciais.json<input type="file" id="impFile" accept="application/json,.json" hidden></label></div></div>` : "";
  const quem = u => `${u?.nome ? `<div class="t">${esc(u.nome)}</div><div class="m" style="color:var(--mut);font-size:14px">` : `<div class="t">`}`;
  const sel = (em, r) => `<select data-a="papel" data-em="${esc(em)}" aria-label="Acesso de ${esc(em)}" class="sel">${Object.keys(ROLE).map(k => `<option value="${k}"${r === k ? " selected" : ""}>${ROLE[k]}</option>`).join("")}</select>`;
  const lib = (u) => Object.keys(ROLE).map((r, i) => `<button class="btn${i ? "" : " pri"}" data-a="liberar" data-r="${r}" data-em="${esc(u.email)}" data-uid="${esc(u.id)}">${r === "editor" ? "Liberar para editar" : r === "leitor" ? "Equipe, só leitura" : "ONErpm"}</button>`).join("");
  const ativos = [...ok.values()].sort((a, b) => a.id.localeCompare(b.id));
  return imp +
  `<h2 class="frh">Pedidos de acesso<span>${ped.length}</span></h2>` +
  (ped.map(u => `<div class="pd"><div style="flex:1">${quem(u)}${esc(u.email)}${u.org ? " · " + esc(u.org) : ""}</div><div style="color:var(--mut);font-size:13px">pediu em ${tsMs(u.createdAt) ? fmt(isoD(new Date(tsMs(u.createdAt)))) : "agora"}</div><div class="acts">${lib(u)}<button class="btn" data-a="recusar" data-uid="${esc(u.id)}">Recusar</button></div></div></div>`).join("") || `<p class="empty">Nenhum pedido esperando. Quem criar conta no app aparece aqui.</p>`) +
  `<h2 class="frh">Quem tem acesso<span>${ativos.length}</span></h2>` +
  ativos.map(a => { const u = porEmail.get(a.id);
    return `<div class="pd"><div style="flex:1">${quem(u)}${esc(a.id)}${u?.org ? " · " + esc(u.org) : ""}</div><div style="color:var(--mut);font-size:13px">${u ? (tsMs(u.lastSeen) ? "último acesso em " + fmt(isoD(new Date(tsMs(u.lastSeen)))) : "ainda não entrou depois de liberado") : "ainda não criou a conta"}</div></div>${a.id === ADMIN_EMAIL ? `<span class="pill">Administradora</span>` : `<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">${sel(a.id, a.role)}<button class="btn" style="color:#b0263b;min-height:36px" data-a="retirar" data-em="${esc(a.id)}" data-uid="${esc(u?.id || "")}">Retirar acesso</button></div>`}</div>`; }).join("") +
  (fora.length ? `<details class="grp"><summary style="cursor:pointer;color:var(--mut);font-weight:600;padding:14px 0">Acessos retirados ou recusados (${fora.length})</summary>${fora.map(u => `<div class="pd"><div style="flex:1">${quem(u)}${esc(u.email)}${u.org ? " · " + esc(u.org) : ""}</div><div class="acts">${lib(u)}</div></div></div>`).join("")}</details>` : "") +
  `<p style="color:var(--mut);margin:10px 0">Editora: vê e muda tudo. Equipe, só leitura: vê tudo, sem mudar. ONErpm: vê só o catálogo, os próximos lançamentos marcados e os números, e ouve os áudios (MP3 e master) sem poder baixar.</p><div class="acts"><button class="btn" data-sync>Atualizar o catálogo da ONErpm</button></div>` +
  `<p style="color:var(--mut);font-size:13px">Versão do app: ${VERSAO}</p>` +
  `<h2 class="frh">Liberar antes do cadastro</h2><p style="color:var(--mut);margin:8px 0">Cole um ou mais e-mails. Quando a pessoa criar a conta com esse e-mail, entra direto.</p>
  <form class="bar" id="eqform"><textarea id="eqEm" rows="2" placeholder="email@exemplo.com, outro@exemplo.com" aria-label="E-mails" style="flex:1 1 100%;min-height:60px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);font-size:16px"></textarea><select id="eqR" aria-label="Acesso"><option value="editor">Editora</option><option value="leitor" selected>Equipe, só leitura</option><option value="parceiro">ONErpm: catálogo e números</option></select><button class="btn pri">Adicionar</button></form>` +
  temasEquipe();
}
const tsMs = t => !t ? 0 : typeof t === "number" ? t : t.toMillis ? t.toMillis() : t.seconds ? t.seconds * 1000 : 0;
const URL_APP = "https://musicasqueevangelizam.janainepavani.com";
async function avisar(em, r) {
  const txt = `Olá! Seu acesso ao app do selo Músicas que Evangelizam foi liberado (${ROLE[r]}). Entre em ${URL_APP} com o e-mail ${em} e a senha que você criou.`;
  try { await navigator.clipboard.writeText(txt); return true; } catch (x) { return false; }
}

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-a]"); if (!b || !S.isAdmin || b.tagName === "SELECT") return;
  const a = b.dataset.a;
  try {
    if (a === "liberar") { const em = b.dataset.em.toLowerCase(), r = b.dataset.r; await setDoc(doc(fs, "allowed", em), { role: r, addedAt: serverTimestamp() }); await updateDoc(doc(fs, "users", b.dataset.uid), { status: "active" }); const c = await avisar(em, r); toast("Acesso liberado para " + em + (c ? ". A mensagem de aviso foi copiada: cole no WhatsApp ou no e-mail." : ".")); logAuto("Acesso liberado: " + em + " (" + ROLE[r] + ")."); }
    if (a === "recusar") { if (b.dataset.arm !== "1") { b.dataset.arm = "1"; b.textContent = "Recusar mesmo?"; return; } await updateDoc(doc(fs, "users", b.dataset.uid), { status: "blocked" }); }
    if (a === "retirar") { if (b.dataset.arm !== "1") { b.dataset.arm = "1"; b.textContent = "Retirar mesmo?"; return; } await deleteDoc(doc(fs, "allowed", b.dataset.em)); if (b.dataset.uid) await updateDoc(doc(fs, "users", b.dataset.uid), { status: "blocked" }).catch(() => {}); toast("Acesso retirado de " + b.dataset.em + "."); logAuto("Acesso retirado: " + b.dataset.em + "."); }
  } catch (err) { toast("Não deu certo: " + (err.code || err.message)); }
});
document.addEventListener("change", async e => {
  if (e.target.dataset?.a === "papel" && S.isAdmin) await updateDoc(doc(fs, "allowed", e.target.dataset.em), { role: e.target.value }).catch(err => toast("Não deu certo: " + err.code));
});
document.addEventListener("submit", async e => {
  if (e.target.id !== "eqform") return; e.preventDefault(); if (!S.isAdmin) return;
  const list = [...new Set(($("eqEm").value.match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/g) || []).map(x => x.toLowerCase()))];
  if (!list.length) return toast("Nenhum e-mail encontrado.");
  for (const em of list) await setDoc(doc(fs, "allowed", em), { role: $("eqR").value, addedAt: serverTimestamp() }, { merge: true });
  toast(list.length + (list.length === 1 ? " pessoa adicionada." : " pessoas adicionadas."));
});

document.addEventListener("change", async e => {
  if (e.target.id !== "impFile" || !S.isAdmin) return; const f = e.target.files[0]; if (!f) return;
  try { await importar(JSON.parse(await f.text())); } catch (err) { toast("Não consegui importar: " + (err.code || err.message)); }
});
async function importar(d) {
  const ops = [];
  for (const col of ["frentes", "faixas", "pend", "nums"]) for (const [id, v] of Object.entries(d[col] || {})) ops.push([col, id, v]);
  for (let i = 0; i < ops.length; i += 400) {
    const bt = writeBatch(fs);
    ops.slice(i, i + 400).forEach(([c, id, v]) => bt.set(doc(fs, c, id), v));
    await bt.commit();
  }
  toast(ops.length + " registros importados."); await syncVitrine();
}

function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 3500); }

// ---------- Entrada ----------
const ERR = { "auth/invalid-credential": "E-mail ou senha não conferem.", "auth/wrong-password": "Senha incorreta.", "auth/user-not-found": "Não há conta com esse e-mail. Use Criar conta.",
  "auth/email-already-in-use": "Esse e-mail já tem conta. Use Entrar.", "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.", "auth/invalid-email": "Confira o e-mail.",
  "auth/too-many-requests": "Muitas tentativas. Espere um pouco e tente de novo.", "auth/unauthorized-domain": "Este endereço não está autorizado no Firebase. Avise a Janaine.",
  "auth/operation-not-allowed": "O login por e-mail está desligado no Firebase. Avise a Janaine." };
function tela(html) { document.body.classList.add("out"); $("main").innerHTML = `<div class="gate">${html}</div>`; }
let cadastro = null;
function telaEntrar(msg, novo) {
  if (novo) return tela(`<h2>Pedir acesso</h2><p>Crie sua conta. A Janaine recebe o pedido e libera o seu acesso.</p>
  <form id="login"><div class="f"><label for="lNome">Seu nome</label><input id="lNome" autocomplete="name" required></div>
  <div class="f"><label for="lOrg">Onde você trabalha</label><select id="lOrg"><option>TV Evangelizar</option><option>Selo Músicas que Evangelizam</option><option>ONErpm</option><option>Outro</option></select></div>
  <div class="f"><label for="lEm">E-mail</label><input id="lEm" type="email" autocomplete="email" required></div>
  <div class="f"><label for="lPw">Crie uma senha (6 caracteres ou mais)</label><input id="lPw" type="password" autocomplete="new-password" minlength="6" required></div>
  <p class="err" id="lErr">${esc(msg || "")}</p>
  <div class="acts"><button class="btn pri" data-l="up">Criar conta e pedir acesso</button><button class="btn" type="button" data-l="voltar">Já tenho conta</button></div></form>`);
  tela(`<h2>Entrar no app do selo</h2><p>Use o seu e-mail e senha. No primeiro acesso, toque em Pedir acesso.</p>
  <form id="login"><div class="f"><label for="lEm">E-mail</label><input id="lEm" type="email" autocomplete="email" required></div>
  <div class="f"><label for="lPw">Senha</label><input id="lPw" type="password" autocomplete="current-password" minlength="6" required></div>
  <p class="err" id="lErr">${esc(msg || "")}</p>
  <div class="acts"><button class="btn pri" data-l="in">Entrar</button><button class="btn" type="button" data-l="novo">Pedir acesso</button><button class="btn" type="button" data-l="reset">Esqueci a senha</button></div></form>`);
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-l]"); if (!b) return;
  const em = ($("lEm")?.value || "").trim().toLowerCase(), pw = $("lPw")?.value || "";
  const err = t => { const el = $("lErr"); if (el) el.textContent = t; };
  if (b.dataset.l === "reset") { e.preventDefault(); if (!em) return err("Digite seu e-mail primeiro."); try { await sendPasswordResetEmail(auth, em); err("Enviamos um e-mail para criar uma nova senha."); } catch (x) { err(ERR[x.code] || x.code); } return; }
  if (b.dataset.l === "in" || b.dataset.l === "up") {
    e.preventDefault(); if (!em || pw.length < 6) return err("Preencha o e-mail e uma senha de pelo menos 6 caracteres.");
    if (b.dataset.l === "up") { const nome = ($("lNome")?.value || "").trim(); if (!nome) return err("Escreva o seu nome."); cadastro = { nome, org: $("lOrg")?.value || "" }; }
    try { b.dataset.l === "up" ? await createUserWithEmailAndPassword(auth, em, pw) : await signInWithEmailAndPassword(auth, em, pw); } catch (x) { err(ERR[x.code] || x.code); }
  }
  if (b.dataset.l === "out") await signOut(auth);
  if (b.dataset.l === "novo") { e.preventDefault(); telaEntrar("", true); }
  if (b.dataset.l === "voltar") { e.preventDefault(); telaEntrar(); }
  if (b.dataset.l === "verify") { await sendEmailVerification(auth.currentUser); toast("E-mail de confirmação enviado."); }
  if (b.dataset.l === "verified") { await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); entrar(auth.currentUser); }
});

let subs = [];
const pararDados = () => { subs.forEach(u => u()); subs = []; };
async function entrar(user) {
  pararDados(); S.ok = false;
  const em = (user.email || "").toLowerCase();
  if (em === ADMIN_EMAIL && !user.emailVerified) return tela(`<h2>Confirme o seu e-mail</h2><p>Para abrir o painel da equipe, confirme ${esc(em)}.</p><div class="acts"><button class="btn pri" data-l="verify">Enviar confirmação</button><button class="btn" data-l="verified">Já confirmei</button><button class="btn" data-l="out">Sair</button></div>`);
  S.isAdmin = em === ADMIN_EMAIL;
  let role = null;
  try {
    if (S.isAdmin) await setDoc(doc(fs, "allowed", em), { role: "editor" }, { merge: true });
    const a = await getDoc(doc(fs, "allowed", em)); role = a.exists() ? a.data().role : null;
    const u = await getDoc(doc(fs, "users", user.uid));
    if (!u.exists()) await setDoc(doc(fs, "users", user.uid), { email: em, status: role ? "active" : "pending", createdAt: serverTimestamp(), lastSeen: serverTimestamp(), ...(cadastro || {}) });
    else { await updateDoc(doc(fs, "users", user.uid), { lastSeen: serverTimestamp() }).catch(() => {}); if (!role && u.data().status === "blocked") return tela(`<h2>Sem acesso</h2><p>O acesso desta conta (${esc(em)}) não está liberado. Se precisar, fale com a Janaine.</p><div class="acts"><button class="btn" data-l="out">Sair</button></div>`); }
    cadastro = null;
  } catch (x) { return tela(`<h2>Não consegui abrir</h2><p>${esc(x.code || x.message)}</p><div class="acts"><button class="btn" data-l="out">Sair</button></div>`); }
  if (!role) return tela(`<h2>Pedido enviado</h2><p>Sua conta (${esc(em)}) está esperando a liberação da Janaine. Assim que ela liberar, é só abrir o app de novo.</p><div class="acts"><button class="btn pri" onclick="location.reload()">Já fui liberada</button><button class="btn" data-l="out">Sair</button></div>`);
  S.canEdit = S.isAdmin || role === "editor"; S.parceiro = !S.isAdmin && role === "parceiro"; document.body.classList.toggle("parc", S.parceiro);
  document.body.classList.remove("out");
  $("quem").textContent = em + (S.parceiro ? " · catálogo e números" : S.canEdit ? "" : " · só leitura");
  $("main").innerHTML = `<p class="empty">Abrindo os dados do selo…</p>`;
  let got = 0; const ready = () => { if (++got >= (S.parceiro ? 2 : 4)) { S.ok = true; if (S.canEdit && !S.migrou) { S.migrou = true; setTimeout(migraFluxo, 1500); } } render(); };
  const sub = (col, key) => { let first = true; subs.push(onSnapshot(collection(fs, col), s => { S[key] = s.docs.map(d => ({ id: d.id, ...d.data() })); if (first) { first = false; ready(); } else render(); }, () => { if (first) { first = false; ready(); } })); };
  if (S.parceiro) { sub("vitrine", "vitrine"); sub("nums", "nums"); } else { sub("faixas", "faixas"); sub("pend", "pend"); sub("nums", "nums"); sub("frentes", "frentes"); }
  if (!S.parceiro) subs.push(onSnapshot(collection(fs, "pedidos"), s => { S.pedidos = s.docs.map(d => ({ id: d.id, ...d.data() })); processaPedidos(); if (S.view === "faixas" && S.ok) render(); if ($("sheet").classList.contains("open") && editId) renderPed(S.faixas.find(x => x.id === editId)); }, () => {}));
  if (!S.parceiro) subs.push(onSnapshot(collection(fs, "aprovacoes"), s => { S.aprov = s.docs.map(d => ({ id: d.id, ...d.data() })); processaRespostas(); if (S.view === "faixas" && S.ok) render(); if ($("sheet").classList.contains("open") && editId) renderApv(S.faixas.find(x => x.id === editId)); }, () => {}));
  if (!S.parceiro) subs.push(onSnapshot(collection(fs, "albuns"), s => { S.albuns = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); }, () => {}));
  if (!S.parceiro) subs.push(onSnapshot(collection(fs, "metas"), s => { S.metas = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); if (S.view === "numeros" && S.ok) render(); }, () => {}));
  subs.push(onSnapshot(collection(fs, "streams"), s => { S.streams = s.docs.map(d => ({ id: d.id, ...d.data() })); if ((S.view === "numeros" || S.view === "catalogo") && S.ok) render(); }, () => {}));
  if (!S.parceiro) subs.push(onSnapshot(collection(fs, "diario"), s => { S.diario = s.docs.map(d => ({ id: d.id, ...d.data() })); if (S.view === "diario" && S.ok && !diarioDigitando()) render(); }, () => {}));
  subs.push(onSnapshot(collection(fs, "temas"), s => { S.temas = s.docs.map(d => ({ id: d.id, ...d.data() })); if (!S.temasEd && S.ok) render(); }, () => {}));
  if (S.isAdmin) {
    subs.push(onSnapshot(collection(fs, "privado"), s => { S.privado = s.docs.map(d => ({ id: d.id, ...d.data() })); }, () => {}));
    subs.push(onSnapshot(collection(fs, "users"), s => { S.users = s.docs.map(d => ({ id: d.id, ...d.data() })); if (S.view === "equipe" && !S.temasEd) render(); else badgeEq(); }));
    subs.push(onSnapshot(collection(fs, "allowed"), s => { S.allowed = s.docs.map(d => ({ id: d.id, ...d.data() })); if (S.view === "equipe") render(); }));
  }
  route();
}
onAuthStateChanged(auth, u => { if (TOK || TOKD) return; if (u) entrar(u); else { pararDados(); S.ok = false; S.isAdmin = false; S.canEdit = false; telaEntrar(); } });


// ---------- Áudios, Drive e temas da faixa ----------
const TIPO = { ouvir: "Para ouvir", master: "Master", outro: "Outro", capa: "Capa", canvas: "Canvas" };
function setDrive() { const v = $("fDrive").value.trim(), a = $("fDriveA"); a.hidden = !/^https:\/\//.test(v); if (!a.hidden) a.href = v; }
$("fDrive").addEventListener("input", setDrive);
function renderTemas() {
  const todos = [...new Set([...temasAtivos().map(t => t.nome), ...S.faixas.flatMap(f => f.temas || []), ...fTemas])];
  $("fTemas").innerHTML = todos.map(t => `<button type="button" data-tema="${esc(t)}" class="${fTemas.includes(t) ? "on" : ""}" ${S.canEdit ? "" : "disabled"} aria-pressed="${fTemas.includes(t)}">${esc(t)}</button>`).join("") +
    (S.canEdit ? `<input id="novoTema" placeholder="+ outro tema" aria-label="Novo tema">` : "");
}
$("fTemas").addEventListener("click", e => { const b = e.target.closest("[data-tema]"); if (!b || !S.canEdit) return; const t = b.dataset.tema; if (fTemas.includes(t)) { fTemas = fTemas.filter(x => x !== t); fTemasOff.push(t); } else { fTemas.push(t); fTemasOff = fTemasOff.filter(x => x !== t); } renderTemas(); });
function autoTemas() {
  if (!S.canEdit) return; const novos = temasDaLetra($("fLetra").value).filter(t => !fTemas.includes(t) && !fTemasOff.includes(t));
  if (novos.length) { fTemas.push(...novos); renderTemas(); }
  const m = $("tmMsg"); if (m) m.textContent = novos.length ? "Marcados pela letra: " + novos.join(", ") + ". Toque para desmarcar." : "";
}
$("fLetra").addEventListener("change", autoTemas);
$("fTemas").addEventListener("keydown", e => { if (e.target.id === "novoTema" && e.key === "Enter") { e.preventDefault(); const t = e.target.value.trim(); if (t && !fTemas.includes(t)) fTemas.push(t); renderTemas(); $("novoTema")?.focus(); } });
const tam = b => b > 1e6 ? (b / 1e6).toFixed(1).replace(".", ",") + " MB" : Math.round(b / 1e3) + " KB";
function renderArq(f) {
  const L = f?.arquivos || [];
  const temLeve = a => L.some(x => x.tipo === "ouvir" && x.de === a.path);
  const lista = L.map((a, i) => `<div class="au"><div class="h"><span><b>${esc(TIPO[a.tipo] || "Áudio")}</b> · ${esc(a.nome)}${a.tam ? " · " + tam(a.tam) : ""}${a.de ? " · versão leve criada pelo app" : ""}</span>${S.canEdit ? `<span>${a.tipo === "master" && !temLeve(a) && !L.some(x => x.tipo === "ouvir") ? `<button type="button" class="btn" data-leve="${i}" style="min-height:36px;padding:4px 12px">Criar versão leve</button>` : ""}${a.de ? "" : `<label class="btn" style="min-height:36px;padding:4px 12px">Trocar<input type="file" data-troca="${i}" accept="${a.tipo === "capa" ? "image/jpeg,image/png" : a.tipo === "canvas" ? "video/mp4,video/quicktime" : "audio/*,.wav,.mp3,.m4a,.aif,.aiff"}" hidden></label>`}<button type="button" class="btn" data-baixar="${i}" style="min-height:36px;padding:4px 12px">Baixar</button>${a.tipo === "capa" || a.tipo === "canvas" ? "" : `<button type="button" class="btn" data-tr="${i}" style="min-height:36px;padding:4px 12px">Transcrever</button>`}<button type="button" class="x" data-rmarq="${i}" aria-label="Remover ${esc(a.nome)}">✕</button></span>` : ""}</div>${a.tipo === "master" && temLeve(a) ? `<p style="margin:4px 0 0;font-size:13px;color:var(--mut)">Guardada para baixar. Para ouvir, use a versão leve.</p>` : a.tipo === "capa" ? `<img class="capa" alt="Capa" src="${/^https:\/\//.test(a.url) ? esc(a.url) : ""}">` : a.tipo === "canvas" ? `<video class="capa" controls muted loop playsinline preload="metadata" src="${/^https:\/\//.test(a.url) ? esc(a.url) : ""}"></video>` : `<audio controls ${S.canEdit ? "" : 'controlsList="nodownload" oncontextmenu="return false"'} preload="none" src="${/^https:\/\//.test(a.url) ? esc(a.url) : ""}"></audio>`}</div>`).join("");
  const up = !S.canEdit ? "" : f ? `<div class="up"><select id="upTipo" aria-label="Tipo do áudio"><option value="master">Master (WAV): o app cria a versão para ouvir</option><option value="ouvir">Para ouvir (MP3)</option><option value="outro">Outro</option><option value="capa">Capa (imagem)</option></select><label class="btn">Enviar arquivo<input type="file" id="upFile" accept="audio/*,image/*,.wav,.mp3,.m4a,.aif,.aiff,.jpg,.jpeg,.png" hidden></label><span id="upMsg" style="color:var(--mut);font-size:14px"></span></div>` : `<p style="color:var(--mut);margin:0;font-size:14px">Salve a faixa primeiro para enviar áudios.</p>`;
  $("arq").innerHTML = (lista || (S.canEdit ? "" : `<p style="color:var(--mut);margin:0;font-size:14px">Nenhum áudio ainda.</p>`)) + up;
}
document.addEventListener("change", async e => {
  if (e.target.id !== "upFile" || !S.canEdit || !editId) return;
  const file = e.target.files[0]; if (!file) return;
  const id = editId, tipo = $("upTipo").value, msg = $("upMsg");
  const path = "faixas/" + id + "/" + tipo + "/" + Date.now() + "-" + file.name.replace(/[^\w.\-]+/g, "_");
  const task = uploadBytesResumable(sref(st, path), file, { contentType: file.type || (tipo === "capa" ? "image/jpeg" : "audio/wav") });
  task.on("state_changed", s => { if (msg) msg.textContent = "Enviando… " + Math.round(s.bytesTransferred / s.totalBytes * 100) + "%"; },
    err => { if (msg) msg.textContent = "Não deu certo: " + err.code; },
    async () => {
      const url = await getDownloadURL(task.snapshot.ref); AUDIO_LOCAL[url] = file;
      const f = S.faixas.find(x => x.id === id);
      const arquivos = [...(f?.arquivos || []), { nome: file.name, tipo, path, url, tam: file.size }];
      await updateDoc(doc(fs, "faixas", id), { arquivos }); pubVitrine(id, { ...f, arquivos });
      if (f && editId === id) { f.arquivos = arquivos; renderTr(); }
      if (f && +f.etapa === 0 && !["capa", "canvas"].includes(tipo)) chegouArquivo(f);
      if (tipo === "master" && !/mp3|mpeg|aac|m4a/i.test(file.type + file.name)) geraLeve(id, file, path, msg);
      toast(tipo === "capa" ? "Capa enviada." : "Áudio enviado."); logAuto("Áudio enviado: " + (f?.titulo || "") + " (" + (TIPO[tipo] || "") + ").");
    });
});
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-rmarq]"); if (!b || !S.canEdit || !editId) return;
  if (b.dataset.arm !== "1") { b.dataset.arm = "1"; b.textContent = "Remover?"; return; }
  const f = S.faixas.find(x => x.id === editId); const L = (f?.arquivos || []).slice(); const [a] = L.splice(+b.dataset.rmarq, 1);
  await updateDoc(doc(fs, "faixas", editId), { arquivos: L }); pubVitrine(editId, { ...f, arquivos: L });
  if (a?.path) deleteObject(sref(st, a.path)).catch(() => {});
});
// mantém a lista de áudios em dia com o que chega do banco, sem mexer no que está sendo digitado
let lastArq = "";
setInterval(() => { if (!$("sheet").classList.contains("open") || !editId) return; const f = S.faixas.find(x => x.id === editId); const k = JSON.stringify(f?.arquivos || []); if (k !== lastArq) { lastArq = k; renderArq(f); } }, 700);


// ---------- Transcrição da letra (roda no navegador de quem usa, com o Whisper) ----------
let asrP = null, trBusy = false;
const AUDIO_LOCAL = {};
// busca um arquivo do Storage sem usar a cópia guardada pelo navegador (que pode ser de antes da liberação do CORS)
async function baixaArq(url) {
  let r; try { r = await fetch(url, { cache: "reload", mode: "cors" }); } catch (x) { const e = new Error("o navegador bloqueou o acesso (CORS). " + (x.message || "")); e.cors = true; throw e; }
  if (!r.ok) throw new Error("o arquivo respondeu com erro " + r.status);
  return r;
} // áudios enviados nesta sessão: dá para transcrever sem baixar de novo
let TR_ALVO = null; // quando a transcrição é pedida na tela do álbum: { box, letra, msg }
const trMsg = t => { const el = TR_ALVO?.msg || $("trMsg"); if (el) el.textContent = t; };
function renderTr() {
  const A = (S.faixas.find(x => x.id === editId)?.arquivos || []).map((a, i) => ({ a, i })).filter(({ a }) => !["capa", "canvas"].includes(a.tipo)).sort((x, y) => (x.a.tipo === "ouvir" ? 0 : 1) - (y.a.tipo === "ouvir" ? 0 : 1));
  $("trBox").innerHTML = !S.canEdit ? "" : `<div class="up" style="margin-top:8px">${A.length ? `<select id="trSel" aria-label="Qual áudio transcrever" style="flex:0 1 240px">${A.map(({ a, i }) => `<option value="${i}">${esc((TIPO[a.tipo] || "Áudio") + ": " + a.nome)}</option>`).join("")}</select><button type="button" class="btn pri" id="trApp">Transcrever este áudio</button><label class="btn">Outro arquivo<input type="file" id="trFile" accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff" hidden></label>` : `<label class="btn">Transcrever de um arquivo<input type="file" id="trFile" accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff" hidden></label>`}<span id="trMsg" style="color:var(--mut);font-size:14px">Funciona melhor no computador. Na primeira vez baixa o modelo (cerca de 250 MB).</span></div>`;
}
function getASR() {
  if (!asrP) {
    asrP = (async () => {
      const T = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js");
      return T.pipeline("automatic-speech-recognition", "Xenova/whisper-small", { dtype: "q8", device: "wasm",
        progress_callback: p => { if (p.status === "progress" && /onnx/.test(p.file || "")) trProg("Baixando o transcritor (só na primeira vez)… " + Math.round(p.progress || 0) + "%", (p.progress || 0) / 100, "Isso só acontece uma vez neste navegador."); } });
    })();
    asrP.catch(() => { asrP = null; });
  }
  return asrP;
}
async function decodeAudio(buf) {
  const C = window.AudioContext || window.webkitAudioContext; const ctx = new C({ sampleRate: 16000 });
  const ab = await ctx.decodeAudioData(buf); let d = ab.getChannelData(0);
  if (ab.numberOfChannels > 1) { const r = ab.getChannelData(1), m = new Float32Array(d.length); for (let i = 0; i < d.length; i++) m[i] = (d[i] + r[i]) / 2; d = m; }
  ctx.close?.(); return d;
}
// corta o áudio em pedaços de ~30 s, no ponto mais silencioso perto do corte, para mostrar o progresso real
function pedacos(audio, sr = 16000) {
  const P = [], alvo = 28 * sr, folga = 2 * sr, win = 400; let ini = 0;
  while (ini < audio.length) {
    let fim = Math.min(audio.length, ini + alvo);
    if (fim < audio.length) { let melhor = fim, menor = Infinity;
      for (let p = fim - folga; p < Math.min(audio.length - win, fim + folga); p += win) { let e = 0; for (let k = p; k < p + win; k++) e += audio[k] * audio[k]; if (e < menor) { menor = e; melhor = p + win / 2; } }
      fim = Math.round(melhor); }
    P.push(audio.subarray(ini, fim)); ini = fim;
  }
  return P;
}
const mmss = s => { s = Math.max(0, Math.round(s)); return s >= 60 ? Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s" : s + " s"; };
function trProg(txt, frac, extra) {
  const b = TR_ALVO?.box || $("trBox"); if (!b) return; let el = $("trProg");
  if (!el) { el = document.createElement("div"); el.id = "trProg"; el.className = "trprog"; b.prepend(el); }
  el.innerHTML = `<div class="tp-h"><span class="spin" aria-hidden="true"></span><b>${esc(txt)}</b></div>${frac != null ? `<div class="tp-bar"><div style="width:${Math.max(2, Math.min(100, frac * 100)).toFixed(1)}%"></div></div>` : ""}${extra ? `<p>${esc(extra)}</p>` : ""}<p>Não feche nem atualize esta tela. Não precisa apertar de novo.</p>`;
  document.querySelectorAll("#trApp,[data-tr],#trFile,[data-albtr]").forEach(x => { x.disabled = true; x.closest("label")?.classList.add("off"); });
}
function trFim(txt) {
  $("trProg")?.remove();
  document.querySelectorAll("#trApp,[data-tr],#trFile,[data-albtr]").forEach(x => { x.disabled = false; x.closest("label")?.classList.remove("off"); });
  trMsg(txt);
}
async function transcrever(buf) {
  if (trBusy) { toast("Já estou transcrevendo. É só esperar."); return; } trBusy = true;
  const t0 = Date.now(); let tick = null;
  try {
    trProg("Preparando o áudio…", null); const audio = await decodeAudio(buf); const dur = audio.length / 16000;
    trProg("Carregando o transcritor…", null, "Na primeira vez ele baixa o modelo, cerca de 250 MB. Depois fica guardado no navegador.");
    const asr = await getASR();
    const P = pedacos(audio), partes = []; let feito = 0;
    const atualiza = i => { const gasto = (Date.now() - t0) / 1000, porParte = feito ? (Date.now() - tIni) / 1000 / feito : null;
      trProg(`Transcrevendo… parte ${Math.min(i + 1, P.length)} de ${P.length}`, feito / P.length, `Música de ${mmss(dur)}. Tempo passado: ${mmss(gasto)}.` + (porParte ? ` Faltam mais ou menos ${mmss(porParte * (P.length - feito))}.` : " Calculando quanto falta…")); };
    const tIni = Date.now(); let atual = 0; atualiza(0); tick = setInterval(() => atualiza(atual), 1000);
    for (let i = 0; i < P.length; i++) { atual = i;
      const out = await asr(P[i], { language: "portuguese", task: "transcribe", return_timestamps: true });
      const txt = (out.chunks || []).map(c => c.text.trim()).filter(Boolean).join("\n") || (out.text || "").trim();
      if (txt) partes.push(txt); feito = i + 1; atualiza(i + 1);
    }
    clearInterval(tick);
    const txt = partes.join("\n");
    const L = TR_ALVO?.letra || $("fLetra"); L.value = L.value.trim() ? L.value.trim() + "\n\n" + txt : txt; if (!TR_ALVO) autoTemas();
    trFim(`Pronto em ${mmss((Date.now() - t0) / 1000)}. Revise a letra, corrija o que a máquina errou e toque em Salvar.`);
    toast("Transcrição pronta.");
  } catch (e) { clearInterval(tick); trFim("Não consegui transcrever: " + (e.message || e)); }
  trBusy = false; TR_ALVO = null;
}
document.addEventListener("change", async e => {
  if (e.target.id !== "trFile" || !S.canEdit) return; const f = e.target.files[0]; if (f) transcrever(await f.arrayBuffer());
});
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-tr]"), b2 = e.target.id === "trApp"; if ((!b && !b2) || !S.canEdit || !editId) return;
  const i = b ? +b.dataset.tr : +($("trSel")?.value || 0);
  const a = (S.faixas.find(x => x.id === editId)?.arquivos || [])[i]; if (!a) return;
  if (b) { const s = $("trSel"); if (s) s.value = String(i); $("fLetra")?.scrollIntoView({ block: "center", behavior: "smooth" }); }
  if (trBusy) { toast("Já estou transcrevendo. É só esperar."); return; }
  if (AUDIO_LOCAL[a.url]) { transcrever(await AUDIO_LOCAL[a.url].arrayBuffer()); return; }
  try { trProg("Buscando o áudio no app…", null, a.tam ? "Arquivo de " + tam(a.tam) + "." : ""); const r = await baixaArq(a.url); if (!r.ok) throw 0; transcrever(await r.arrayBuffer()); }
  catch (x) { trFim("O navegador ainda não tem permissão para abrir os áudios guardados no app. A Janaine precisa liberar o download no Storage (CORS), uma vez só. Enquanto isso, use Outro arquivo e escolha o mesmo áudio do seu computador."); }
});


// ---------- Temas: palavras-chave (aba Equipe) ----------
function temasEquipe() {
  const T = S.temasEd || temasAtivos().map(t => ({ nome: t.nome, palavras: t.palavras || "" }));
  return `<h2 class="frh">Temas e palavras-chave<span>${T.length}</span></h2><p style="color:var(--mut);margin:8px 0">Quando a letra tem as palavras de um tema pelo menos duas vezes, o tema é marcado sozinho. Escreva sem acento e separe por vírgula. Um * no fim vale para qualquer final: chaga* pega chaga e chagas.</p>` +
    T.map((t, i) => `<div class="au"><div class="two"><div class="f"><label for="tn${i}">Tema</label><input id="tn${i}" data-tn="${i}" value="${esc(t.nome)}"></div><div class="f"><label for="tp${i}">Palavras</label><textarea id="tp${i}" data-tp="${i}" style="min-height:60px">${esc(t.palavras)}</textarea></div></div></div>`).join("") +
    `<div class="acts"><button class="btn" data-te="add">Adicionar tema</button><button class="btn pri" data-te="save">Salvar temas</button><button class="btn" data-te="retag">Marcar temas em todas as faixas com letra</button></div><p id="teMsg" style="color:var(--mut)"></p>`;
}
const temasCopia = () => S.temasEd || (S.temasEd = temasAtivos().map(t => ({ nome: t.nome, palavras: t.palavras || "" })));
document.addEventListener("input", e => {
  const i = e.target.dataset?.tn ?? e.target.dataset?.tp; if (i === undefined || !S.isAdmin) return;
  temasCopia()[+i][e.target.dataset.tn !== undefined ? "nome" : "palavras"] = e.target.value;
});
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-te]"); if (!b || !S.isAdmin) return; const m = t => { const el = $("teMsg"); if (el) el.textContent = t; };
  try {
    if (b.dataset.te === "add") { temasCopia().push({ nome: "", palavras: "" }); render(); $("tn" + (S.temasEd.length - 1))?.focus(); }
    if (b.dataset.te === "save") {
      const T = temasCopia().filter(t => t.nome.trim()); const bt = writeBatch(fs);
      S.temas.forEach(t => bt.delete(doc(fs, "temas", t.id)));
      T.forEach((t, i) => bt.set(doc(fs, "temas", "t" + String(i + 1).padStart(2, "0")), { nome: t.nome.trim(), palavras: t.palavras.trim(), ordem: i + 1 }));
      await bt.commit(); S.temasEd = null; toast("Temas salvos."); render();
    }
    if (b.dataset.te === "retag") {
      let n = 0;
      for (const f of S.faixas.filter(f => (f.letra || "").trim())) {
        const novos = temasDaLetra(f.letra).filter(t => !(f.temas || []).includes(t));
        if (novos.length) { await updateDoc(doc(fs, "faixas", f.id), { temas: [...(f.temas || []), ...novos] }); n++; }
      }
      m(n ? n + (n === 1 ? " faixa ganhou" : " faixas ganharam") + " temas novos." : "Nenhum tema novo para marcar.");
    }
  } catch (x) { m("Não deu certo: " + (x.code || x.message)); }
});


// ---------- Diário: linha do tempo falada e relatório da semana ----------
function logAuto(texto) {
  if (!S.canEdit) return;
  setDoc(doc(fs, "diario", nid()), { data: hoje(), texto, tipo: "auto", autor: (auth.currentUser?.email || "").toLowerCase(), criado: Date.now() }).catch(() => {});
}
const diarioDigitando = () => document.activeElement?.id === "dTexto" || !!rec;
const semanaDe = iso => { const d = new Date(iso + "T12:00"); const dw = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dw); return d; };
const isoD = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
function diario() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const g = {};
  S.diario.slice().sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.criado || 0) - (a.criado || 0)).forEach(e => { const k = isoD(semanaDe(e.data || hoje())); (g[k] ??= []).push(e); });
  const form = S.canEdit ? `<form id="dform" class="ed" style="margin-bottom:8px">
    <div class="f"><label for="dTexto">O que aconteceu no selo</label><textarea id="dTexto" placeholder="Toque em Falar e conte o que foi feito: reuniões, decisões, conversas, avanços."></textarea></div>
    <div class="bar"><button type="button" class="btn" id="dFalar">Falar</button><button type="button" class="btn" id="dDesf" hidden>Desfazer</button><input id="dData" type="date" value="${hoje()}" aria-label="Data" style="flex:0 1 170px"><button class="btn pri">Salvar no diário</button></div>
    <p id="dMsg" style="color:var(--mut);margin:0;font-size:14px"></p></form>` : "";
  if (!g[isoD(semanaDe(hoje()))]) g[isoD(semanaDe(hoje()))] = [];
  return form + (Object.keys(g).length ? Object.keys(g).sort().reverse().map(k => {
    const ini = new Date(k + "T12:00"), fim = new Date(ini); fim.setDate(fim.getDate() + 6);
    const L = g[k];
    return `<section class="grp"><h2 class="frh">Semana de ${fmt(k)} a ${fmt(isoD(fim))}<span>${L.length}</span></h2>
      <div class="acts" style="margin:8px 0"><button class="btn pri" data-rel="${k}">Relatório em PDF</button><button class="btn" data-copia="${k}">Copiar texto da semana</button></div>` +
      L.map(e => { const d = new Date((e.data || hoje()) + "T12:00");
        return `<div class="pd"${e.tipo === "auto" ? ' style="opacity:.75"' : ""}><div class="dt" style="flex:none;width:58px;font-weight:700;color:var(--ocre)">${DIAS[d.getDay()]} ${d.getDate()}</div><div><div class="t" style="white-space:pre-wrap;font-weight:${e.tipo === "auto" ? 400 : 600}">${esc(e.texto)}</div><div style="color:var(--mut);font-size:13px">${e.tipo === "auto" ? "Registro automático" : esc((e.autor || "").split("@")[0])}</div></div>${S.canEdit ? `<button class="x ed" data-drm="${esc(e.id)}" aria-label="Excluir do diário">✕</button>` : ""}</div>`; }).join("") + `</section>`;
  }).join("") : `<p class="empty">O diário ainda está vazio. Conte o que aconteceu hoje no selo.</p>`);
}
let rec = null;
document.addEventListener("click", async e => {
  if (e.target.id === "dFalar") {
    if (rec) { rec.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { const T = $("dTexto"); T.focus(); T.setSelectionRange(T.value.length, T.value.length); $("dMsg").textContent = "Agora toque no microfone do teclado, embaixo à direita, e fale. Quando terminar, toque em Salvar no diário."; return; }
    try { rec = new SR(); } catch (x) { rec = null; $("dTexto").focus(); $("dMsg").textContent = "Toque no microfone do teclado e fale."; return; }
    rec.lang = "pt-BR"; rec.continuous = true; rec.interimResults = true;
    const T = $("dTexto"), base = T.value.trim() ? T.value.trim() + " " : ""; let fin = "";
    rec.onresult = ev => { let tmp = ""; for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) fin += r[0].transcript.trim() + " "; else tmp += r[0].transcript; } T.value = base + fin + tmp; };
    rec.onend = () => { rec = null; const b = $("dFalar"); if (b) { b.textContent = "Falar"; b.classList.remove("pri"); } $("dMsg").textContent = "Confira o texto e toque em Salvar no diário."; };
    rec.onerror = ev => { $("dMsg").textContent = ev.error === "not-allowed" ? "Libere o microfone para este site nas configurações do navegador." : "O microfone parou (" + ev.error + "). Toque em Falar de novo."; };
    rec.start(); e.target.textContent = "Parar"; e.target.classList.add("pri"); $("dMsg").textContent = "Ouvindo… fale à vontade e toque em Parar quando terminar.";
    return;
  }
  const rm = e.target.closest("[data-drm]");
  if (rm && S.canEdit) { if (rm.dataset.arm !== "1") { rm.dataset.arm = "1"; rm.textContent = "Excluir?"; return; } await deleteDoc(doc(fs, "diario", rm.dataset.drm)).catch(() => {}); return; }
  const cp = e.target.closest("[data-copia]");
  if (cp) {
    const k = cp.dataset.copia, fim = new Date(k + "T12:00"); fim.setDate(fim.getDate() + 6);
    const L = S.diario.filter(x => isoD(semanaDe(x.data || hoje())) === k).sort((a, b) => (a.data || "").localeCompare(b.data || "") || (a.criado || 0) - (b.criado || 0));
    const linha = x => { const d = new Date(x.data + "T12:00"); return "- " + DIAS[d.getDay()] + " " + d.getDate() + ": " + x.texto.replace(/\s+/g, " ").trim(); };
    const txt = `Selo Músicas que Evangelizam\nRelatório da semana de ${fmt(k)} a ${fmt(isoD(fim))}\n\nO que foi feito\n${L.filter(x => x.tipo !== "auto").map(linha).join("\n") || "- (sem registros)"}\n\nResumo do trabalho no app\n${resumoAuto(L.filter(x => x.tipo === "auto")).map(t => "- " + t).join("\n") || "- (sem movimento)"}${maisOuvidas(10).length ? "\n\nMúsicas mais ouvidas (relatórios da ONErpm)\n" + maisOuvidas(10).map((f, n) => (n + 1) + ". " + f.titulo + (f.art ? " (" + f.art + ")" : "") + ": " + nf(Math.round(f.qtd)) + " streams").join("\n") : ""}\n`;
    try { await navigator.clipboard.writeText(txt); toast("Relatório copiado. É só colar no e-mail ou no WhatsApp."); } catch (x) { toast("Não consegui copiar automaticamente."); }
  }
});
document.addEventListener("submit", async e => {
  if (e.target.id !== "dform") return; e.preventDefault(); if (!S.canEdit) return;
  if (rec) rec.stop();
  const texto = $("dTexto").value.trim(); if (!texto) return;
  await setDoc(doc(fs, "diario", nid()), { data: $("dData").value || hoje(), texto, tipo: "fala", autor: (auth.currentUser?.email || "").toLowerCase(), criado: Date.now() }).catch(x => toast("Não deu certo: " + x.code));
  $("dTexto").value = ""; $("dTexto").blur(); toast("Salvo no diário."); render();
});

// ---------- Números a partir de prints (leitura do texto da imagem no navegador) ----------
const PLAT = {
  spotify: { n: "Spotify", m: [["spotify_ouvintes", ["ouvintes mensais", "ouvintes", "monthly listeners", "listeners"]], ["spotify_seg", ["seguidores", "followers"]], ["streams_mes", ["streams", "reproducoes"]]] },
  instagram: { n: "Instagram", m: [["ig_seg", ["seguidores", "followers"]], ["ig_alcance", ["contas alcancadas", "alcance", "accounts reached", "reach"]]] },
  youtube: { n: "YouTube", m: [["yt_insc", ["inscritos", "subscribers"]], ["yt_views", ["visualizacoes", "views"]]] },
  outros: { n: "Apple Music ou Deezer", m: [["apple_plays", ["plays", "reproducoes"]], ["deezer_fas", ["fas", "fans"]]] }
};
// "4.499", "4,499", "6,2 mil", "6.2K", "1,3 mi" viram números (com a posição na linha)
function lerNumeros(linha) {
  const out = []; const re = /(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d+)?)\s*(mil|mi|milhoes|milhao|k|m|bi)?(?![a-z0-9])/gi; let m;
  while ((m = re.exec(linha))) {
    const suf = (m[2] || "").toLowerCase(); let v;
    if (suf) { v = parseFloat(m[1].replace(/\s/g, "").replace(",", ".")) * ({ mil: 1e3, k: 1e3, mi: 1e6, m: 1e6, milhoes: 1e6, milhao: 1e6, bi: 1e9 })[suf]; }
    else v = /^\d{1,3}([.,\s]\d{3})+$/.test(m[1]) ? +m[1].replace(/[.,\s]/g, "") : parseFloat(m[1].replace(",", "."));
    if (isFinite(v)) out.push({ v: Math.round(v), ini: m.index, fim: m.index + m[0].length });
  }
  return out;
}
const soNumero = l => /^[\d.,\s]+(mil|mi|milhoes|milhao|k|m|bi)?$/i.test((l || "").trim());
function achaMetricas(texto, plat) {
  const L = texto.split(/\n+/).map(x => norm(x).trim()).filter(Boolean), res = [];
  for (const [k, words] of PLAT[plat].m) {
    let v = null;
    for (let i = 0; i < L.length && v === null; i++) {
      const w = words.find(w => L[i].includes(w)); if (!w) continue;
      const p = L[i].indexOf(w), nums = lerNumeros(L[i]);
      if (nums.length) { // na mesma linha: o número mais perto da palavra
        const dist = n => n.fim <= p ? p - n.fim : n.ini >= p + w.length ? n.ini - (p + w.length) : 0;
        v = nums.slice().sort((x, y) => dist(x) - dist(y))[0].v;
      } else if (soNumero(L[i + 1])) v = lerNumeros(L[i + 1])[0]?.v ?? null;
      else if (soNumero(L[i - 1])) v = lerNumeros(L[i - 1])[0]?.v ?? null;
    }
    if (v !== null) res.push({ k, v, on: true });
  }
  return res;
}
function printBox() {
  if (!S.canEdit) return "";
  const R = S.printRes;
  return `<div class="note ed"><b>Atualizar pelo print</b><p style="color:var(--mut);margin:4px 0 8px">Mande o print da tela do Spotify for Artists, do Instagram ou do YouTube. O app lê os números e você confere antes de registrar.</p>
  <div class="up"><select id="pPlat" aria-label="De onde é o print">${Object.entries(PLAT).map(([k, p]) => `<option value="${k}"${S.plat === k ? " selected" : ""}>${p.n}</option>`).join("")}</select></div><label class="drop" id="pDrop"><b>Arraste o print para cá</b><span>ou cole com Ctrl+V, ou toque para escolher</span><input type="file" id="pFile" accept="image/*" hidden></label><span id="pMsg" style="color:var(--mut);font-size:14px"></span>` +
  (R ? (R.length ? `<div style="margin-top:10px">${R.map((r, i) => `<div class="pd"><input type="checkbox" data-pon="${i}" ${r.on ? "checked" : ""} aria-label="Registrar ${esc(mNome(r.k))}"><div style="flex:1"><div class="t">${esc(mNome(r.k))}</div></div><input type="number" data-pv="${i}" value="${r.v}" aria-label="Valor" style="width:130px;min-height:40px;border:1px solid var(--line);border-radius:10px;background:var(--bg);padding:4px 8px"></div>`).join("")}<div class="bar" style="margin-top:8px"><input id="pData" type="date" value="${hoje()}" aria-label="Data do print" style="flex:0 1 170px"><button class="btn pri" id="pSalvar">Registrar</button><button class="btn" id="pLimpar">Cancelar</button></div></div>` : `<p style="margin:8px 0 0">Não achei números conhecidos nesse print. Confira se escolheu a plataforma certa, ou registre à mão abaixo.</p>`) : "") + `</div>`;
}
let ocrP = null;
document.addEventListener("change", async e => {
  if (e.target.id === "pPlat") { S.plat = e.target.value; return; }
  if (e.target.dataset?.pon !== undefined && S.printRes) { S.printRes[+e.target.dataset.pon].on = e.target.checked; return; }
  if (e.target.dataset?.pv !== undefined && S.printRes) { S.printRes[+e.target.dataset.pv].v = +e.target.value; return; }
  if (e.target.id !== "pFile" || !S.canEdit) return;
  const f = e.target.files[0]; if (f) lerPrint(f);
});
async function lerPrint(f) {
  if (!S.canEdit || !f || !/^image\//.test(f.type)) return;
  const plat = $("pPlat")?.value || S.plat || "spotify"; S.plat = plat;
  const msg = t => { const el = $("pMsg"); if (el) el.textContent = t; };
  try {
    msg("Lendo o print… na primeira vez demora um pouco mais.");
    if (!ocrP) ocrP = new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
    await ocrP;
    const r = await window.Tesseract.recognize(f, "por+eng");
    const txt = r.data.text || "";
    let res = achaMetricas(txt, plat);
    if (!res.length) { const t = norm(txt), outra = /instagram|contas alcan|accounts reached/.test(t) ? "instagram" : /youtube|inscritos|subscribers/.test(t) ? "youtube" : /spotify|ouvintes|listeners/.test(t) ? "spotify" : "";
      if (outra && outra !== plat) { const r2 = achaMetricas(txt, outra); if (r2.length) { res = r2; S.plat = outra; } } }
    S.printRes = res; render();
  } catch (x) { ocrP = null; msg("Não consegui ler o print: " + (x.message || x)); }
}
// Arrastar o print para a área (ou para qualquer lugar da aba Números) e colar com Ctrl+V
const temArquivo = e => [...(e.dataTransfer?.types || [])].includes("Files");
document.addEventListener("dragover", e => { if (S.view !== "numeros" || !S.canEdit || !temArquivo(e)) return; e.preventDefault(); $("pDrop")?.classList.add("on"); });
document.addEventListener("dragleave", e => { if (e.target.id === "pDrop") e.target.classList.remove("on"); });
document.addEventListener("drop", e => { if (S.view !== "numeros" || !S.canEdit || !temArquivo(e)) return; e.preventDefault(); $("pDrop")?.classList.remove("on");
  const f = [...e.dataTransfer.files].find(x => /^image\//.test(x.type)); if (f) { $("pDrop")?.scrollIntoView({ block: "center", behavior: "smooth" }); lerPrint(f); } else toast("Arraste uma imagem (o print da tela)."); });
document.addEventListener("paste", e => { if (S.view !== "numeros" || !S.canEdit || $("sheet").classList.contains("open")) return; const it = [...(e.clipboardData?.items || [])].find(x => /^image\//.test(x.type)); if (!it) return; e.preventDefault(); lerPrint(it.getAsFile()); });
document.addEventListener("click", async e => {
  if (e.target.id === "pLimpar") { S.printRes = null; render(); }
  if (e.target.id === "pSalvar" && S.canEdit && S.printRes) {
    const data = $("pData").value || hoje(), sel = S.printRes.filter(r => r.on && r.v > 0);
    for (const r of sel) await setDoc(doc(fs, "nums", nid()), { metrica: r.k, data, valor: r.v, nota: "Lido do print", criadoEm: Date.now() });
    if (sel.length) logAuto("Números atualizados pelo print: " + sel.map(r => mNome(r.k) + " " + nf(r.v)).join("; ") + ".");
    S.printRes = null; if (sel[0]) S.met = sel[0].k; toast(sel.length + (sel.length === 1 ? " número registrado." : " números registrados.")); render();
  }
});


// ---------- Catálogo: o que já foi lançado (para repitching de catálogo e temático) ----------
const chave = t => norm(t).replace(/[^a-z0-9]+/g, " ").trim();
function streamsDa(f) { // soma dos relatórios da ONErpm importados, por ISRC ou pelo título
  let n = 0, achou = false;
  for (const m of S.streams) for (const x of Object.values(m.faixas || {})) {
    if ((f.isrc && x.isrc === f.isrc) || (!f.isrc && chave(x.titulo) === chave(f.titulo))) { n += x.qtd || 0; achou = true; }
  }
  return achou ? n : null;
}
function catalogo() {
  const BASE = S.parceiro ? S.vitrine : S.faixas;
  let L = BASE.filter(f => +f.etapa === E_LANC);
  if (S.tema) L = L.filter(f => (f.temas || []).includes(S.tema));
  const vids = f => f.videos || [];
  const VF = { semvideo: f => !vids(f).length, semyt: f => !vids(f).some(v => v.pub), semcid: f => !vids(f).some(v => v.cid), semspot: f => !vids(f).some(v => v.spot), comvideo: f => vids(f).length > 0 };
  if (S.vcat && VF[S.vcat]) L = L.filter(VF[S.vcat]);
  const q = norm(S.q); if (q) L = L.filter(f => norm([f.titulo, f.artista, f.compositor, f.letra, ...(f.temas || [])].join(" ")).includes(q));
  const ouv = f => { const st = streamsDa(f); return st !== null ? st : (f.plays || 0); };
  const ORD = { az: (a, b) => (a.titulo || "").localeCompare(b.titulo || "", "pt"), streams: (a, b) => ouv(b) - ouv(a) || (a.titulo || "").localeCompare(b.titulo || "", "pt"), recentes: (a, b) => (b.data || "").localeCompare(a.data || "") || (a.titulo || "").localeCompare(b.titulo || "", "pt") };
  L.sort(ORD[S.ordCat] || ORD.az);
  const chipsC = stChips(L); L = filtraSt(L);
  const temas = [...new Set([...temasAtivos().map(t => t.nome), ...S.faixas.flatMap(f => f.temas || [])])];
  const semLetra = S.parceiro ? 0 : S.faixas.filter(f => +f.etapa === E_LANC && !(f.letra || "").trim()).length;
  const novos = BASE.filter(f => +f.etapa < E_LANC && +f.etapa !== E_RET && (S.parceiro || f.vitrine)).sort((a, b) => (a.data || "9").localeCompare(b.data || "9"));
  const novosH = novos.length ? `<h2 class="frh">Próximos lançamentos<span>${novos.length}</span></h2>` + novos.map(f => `<button class="it" data-id="${esc(f.id)}"><div><div class="t">${esc(f.titulo)}</div><div class="m">${esc([f.artista, f.data ? "previsto para " + fmt(f.data) : "data a definir"].filter(Boolean).join(" · "))}</div>${(f.temas || []).length ? `<div class="tg">${esc(f.temas.join(" · "))}</div>` : ""}</div></button>`).join("") + `<h2 class="frh">Já lançadas<span>${L.length}</span></h2>` : "";
  return (S.parceiro ? `<p style="margin:0 0 10px">Catálogo do selo Músicas que Evangelizam. Toque numa faixa para ouvir, ver a letra e os temas.</p>` : "") + `<div class="bar"><input id="q" type="search" placeholder="Buscar no catálogo" value="${esc(S.q)}" aria-label="Buscar no catálogo"><select id="temaF" aria-label="Filtrar por tema" style="flex:0 1 200px"><option value="">Todos os temas</option>${temas.map(t => `<option${S.tema === t ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>${S.parceiro ? "" : `<select id="vcat" aria-label="Filtrar por vídeo" style="flex:0 1 200px">${[["", "Vídeos: todas"], ["comvideo", "Com vídeo"], ["semvideo", "Sem vídeo"], ["semyt", "Fora do YouTube"], ["semcid", "Sem Content ID"], ["semspot", "Vídeo fora do Spotify"]].map(([k, t]) => `<option value="${k}"${(S.vcat || "") === k ? " selected" : ""}>${t}</option>`).join("")}</select>`}<select id="ordCat" aria-label="Ordem" style="flex:0 1 200px">${[["az", "Ordem alfabética"], ["streams", "Mais ouvidas primeiro"], ["recentes", "Lançamentos mais recentes"]].map(([k, t]) => `<option value="${k}"${(S.ordCat || "az") === k ? " selected" : ""}>${t}</option>`).join("")}</select><button class="btn" id="copiaCat">Copiar lista para pitching</button>${S.canEdit ? `<button class="btn pri" id="addCat">Nova faixa lançada</button>` : ""}</div>
  ${chipsC}<p style="color:var(--mut);margin:0 0 6px">${L.length} ${L.length === 1 ? "faixa" : "faixas"}${S.tema ? " com o tema " + esc(S.tema) : " no catálogo"}${semLetra ? ` · ${semLetra} ainda sem letra` : ""}. Toque numa faixa para ver a letra, os temas e o áudio.</p>` + novosH +
  (L.map(f => { const st = streamsDa(f);
    const num = st !== null ? nf(Math.round(st)) + " streams (ONErpm)" : f.plays ? nf(f.plays) + " plays no Spotify" + (f.playsData ? " em " + fmt(f.playsData) : "") : "";
    return `<button class="it${stCls(f)}" data-id="${esc(f.id)}"><div><div class="t">${esc(f.titulo)}</div><div class="m">${esc([f.artista, f.data ? fmt(f.data) : "", f.isrc].filter(Boolean).join(" · "))}</div><div class="tg">${esc([(f.arquivos || []).length ? "Áudio" : "", (f.videos || []).length ? ((f.videos || []).length > 1 ? (f.videos || []).length + " vídeos" : "Vídeo") : "", ...((f.temas || []).length ? f.temas : ["Sem tema"])].filter(Boolean).join(" · "))}${(f.letra || "").trim() ? "" : " · sem letra"}</div></div><div class="r">${stBadge(f)}${num ? `<span class="m">${num}</span>` : ""}</div></button>`; }).join("") || `<p class="empty">Nenhuma faixa lançada ${S.tema || S.q ? "com esse filtro" : "ainda"}.</p>`);
}
document.addEventListener("click", async e => {
  if (e.target.id === "addCat" && S.canEdit) { openSheet(null); $("fEtapa").value = E_LANC; return; }
  if (e.target.id === "copiaCat") {
    let L = S.faixas.filter(f => +f.etapa === E_LANC); if (S.tema) L = L.filter(f => (f.temas || []).includes(S.tema));
    const txt = `Músicas que Evangelizam · catálogo${S.tema ? " · tema: " + S.tema : ""}\n\n` + L.map(f => `${f.titulo}${f.artista ? " · " + f.artista : ""}${f.data ? " · " + fmt(f.data) : ""}${f.isrc ? " · ISRC " + f.isrc : ""}${(f.temas || []).length ? "\n  Temas: " + f.temas.join(", ") : ""}${f.link ? "\n  " + f.link : ""}`).join("\n\n");
    try { await navigator.clipboard.writeText(txt); toast("Lista copiada."); } catch (x) { toast("Não consegui copiar automaticamente."); }
  }
});

// ---------- Relatório mensal da ONErpm (Excel "Detalhado", aba Masters) ----------
const LOJA = s => { const n = norm(s); return /spotify/.test(n) ? "Spotify" : /youtube/.test(n) ? "YouTube" : /apple|itunes/.test(n) ? "Apple Music" : /deezer/.test(n) ? "Deezer" : /amazon/.test(n) ? "Amazon Music" : /claro/.test(n) ? "Claro Música" : /tiktok|resso/.test(n) ? "TikTok" : /facebook|instagram|meta/.test(n) ? "Facebook e Instagram" : /snapchat/.test(n) ? "Snapchat" : String(s || "Outras").trim() || "Outras"; };
// Redes sociais: a música usada em vídeos (Reels, Stories, TikTok). Contado à parte dos streams de música.
const REDE = l => ["Facebook e Instagram", "TikTok", "Snapchat"].includes(l);
function streamsBox() {
  const M = S.streams.slice().sort((a, b) => b.mes.localeCompare(a.mes));
  if (!S.mesSt && M.length > 1) S.mesSt = "*"; // abre somando todos os meses: o mês mais recente costuma vir incompleto
  let m = M.find(x => x.mes === S.mesSt) || M[0];
  if (S.mesSt === "*" && M.length) { // soma de todos os meses importados
    const T = { mes: "*", total: 0, redes: 0, lojas: {}, lojasRedes: {}, criacoes: {}, faixas: {} };
    for (const x of M) { T.total += x.total || 0; T.redes += x.redes || 0; for (const [l, q] of Object.entries(x.criacoes || {})) T.criacoes[l] = (T.criacoes[l] || 0) + q;
      for (const [l, q] of Object.entries(x.lojas || {})) T.lojas[l] = (T.lojas[l] || 0) + q;
      for (const [l, q] of Object.entries(x.lojasRedes || {})) T.lojasRedes[l] = (T.lojasRedes[l] || 0) + q;
      for (const [k, f] of Object.entries(x.faixas || {})) { const F = T.faixas[k] ??= { ...f, qtd: 0, redes: 0, lojas: {} }; F.qtd += f.qtd || 0; F.redes += f.redes || 0; for (const [l, q] of Object.entries(f.lojas || {})) F.lojas[l] = (F.lojas[l] || 0) + q; } }
    m = T;
  }
  const imp = S.canEdit ? `<div class="up" style="margin-top:8px">${S.streams.length ? `<button class="btn" id="catSt">Levar as faixas dos relatórios para o Catálogo</button>` : ""}<label class="btn">Importar relatório da ONErpm<input type="file" id="oneFile" accept=".xlsx,.xls,.csv" hidden></label><span id="oneMsg" style="color:var(--mut);font-size:14px">Na conta do selo na ONErpm: Accounting, Custom Reports, qualquer período. O app soma só o que é novo e não conta nada duas vezes.</span></div>` : "";
  if (!m) return `<h2 class="frh">Streams por plataforma (ONErpm)</h2>${imp || `<p class="empty">Nenhum relatório importado ainda.</p>`}`;
  const lojas = Object.entries(m.lojas || {}).sort((a, b) => b[1] - a[1]), max = lojas[0]?.[1] || 1;
  const plats = [...new Set([...Object.keys(m.lojas || {}), ...Object.keys(m.lojasRedes || {})])];
  const temPorLoja = Object.values(m.faixas || {}).some(f => f.lojas);
  const pl = plats.includes(S.platSt) && temPorLoja ? S.platSt : "";
  const val = f => pl ? (f.lojas || {})[pl] || 0 : f.qtd;
  const todasF = Object.values(m.faixas || {}).filter(f => !pl || val(f) > 0).sort((a, b) => val(b) - val(a));
  const top = todasF;
  return `<h2 class="frh">Streams por plataforma (ONErpm)<span>${nf(Math.round(m.total || 0))}</span></h2>
  <div class="bar" style="margin-top:8px"><select id="mesSt" aria-label="Mês do relatório">${M.length > 1 ? `<option value="*"${m.mes === "*" ? " selected" : ""}>Todos os meses (${M.length})</option>` : ""}${M.map(x => `<option value="${esc(x.mes)}"${x.mes === m.mes ? " selected" : ""}>${esc(mesNome(x.mes))}</option>`).join("")}</select>${S.canEdit ? `<button class="btn" data-apagast="${esc(m.mes)}" style="color:#b0263b${m.mes === "*" ? ";display:none" : ""}">Apagar este mês</button><button class="btn" data-apagast="*" style="color:#b0263b">Apagar todos os relatórios</button>` : ""}</div>
  <p style="color:var(--mut);font-size:13px;margin:4px 0 8px">${m.mes === "*" ? "Soma dos meses importados. O mês mais recente costuma vir incompleto: o Spotify e outras plataformas informam com um ou dois meses de atraso. " : ""}${m.arquivo ? "Arquivo " + esc(m.arquivo) + " · " : ""}${m.importado ? "importado em " + fmt(isoD(new Date(m.importado))) : ""}</p>
  <p style="color:var(--mut);margin:6px 0 2px;font-weight:600">Plataformas de música</p>
  ${lojas.map(([l, q]) => `<div style="margin:6px 0;cursor:pointer" data-platst="${esc(l)}" title="Ver as faixas mais ouvidas em ${esc(l)}"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${esc(l)}</span><b>${nf(Math.round(q))}</b></div><div style="height:10px;background:var(--line);border-radius:6px"><div style="height:100%;width:${(q / max * 100).toFixed(1)}%;background:var(--ocre);border-radius:6px"></div></div></div>`).join("")}
  ${m.redes ? `<p style="color:var(--mut);margin:16px 0 2px;font-weight:600">Redes sociais: as músicas usadas em vídeos (${nf(Math.round(m.redes))})</p>` + Object.entries(m.lojasRedes || {}).sort((a, b) => b[1] - a[1]).map(([l, q]) => `<div style="margin:6px 0;cursor:pointer" data-platst="${esc(l)}"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${esc(l)}${l === "TikTok" ? " (visualizações)" : ""}${(m.criacoes || {})[l] ? " · " + nf((m.criacoes || {})[l]) + " vídeos criados com as músicas" : ""}</span><b>${nf(Math.round(q))}</b></div><div style="height:10px;background:var(--line);border-radius:6px"><div style="height:100%;width:${(q / Math.max(...Object.values(m.lojasRedes)) * 100).toFixed(1)}%;background:var(--gold);border-radius:6px"></div></div></div>`).join("") : ""}
  <div class="bar" style="margin:14px 0 0"><select id="platSt" aria-label="Ver as faixas por plataforma">${[["", "Todas as plataformas de música"], ...plats.map(p => [p, p])].map(([k, t]) => `<option value="${esc(k)}"${pl === k ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>${!temPorLoja && plats.length ? `<p style="color:var(--mut);font-size:13px;margin:4px 0">Para ver as faixas por plataforma, importe o relatório de novo: a importação antiga não guardou essa divisão.</p>` : ""}
  <p style="color:var(--mut);margin:10px 0 4px;font-weight:600">${pl ? esc(pl) + ": " : ""}${m.mes === "*" ? "Faixas no período, da mais ouvida para a menos ouvida" : "Faixas no mês, da mais ouvida para a menos ouvida"} (${todasF.length})</p>${top.map((x, i) => `<button class="pd stl" data-st="${esc(x.isrc || "")}" data-stt="${esc(x.titulo || "")}"><div style="width:26px;color:var(--mut)">${i + 1}</div><div style="flex:1"><div class="t">${esc(x.titulo)}</div><div style="color:var(--mut);font-size:13px">${esc(separaCreditos(x.artista).artista || x.artista || "")}${x.redes ? " · " + nf(Math.round(x.redes)) + " em vídeos nas redes" : ""}</div></div><b>${nf(Math.round(val(x)))}</b></button>`).join("")}${imp}`;
}
const mesNome = k => { const [y, mm] = String(k).split("-"); return (["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"][+mm - 1] || k) + " de " + y; };
function mesDe(v) {
  if (v instanceof Date && !isNaN(v)) return v.getFullYear() + "-" + String(v.getMonth() + 1).padStart(2, "0");
  if (typeof v === "number" && v > 30000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0"); }
  const t = String(v || ""); let m = t.match(/(\d{4})[-\/.](\d{1,2})/); if (m) return m[1] + "-" + m[2].padStart(2, "0");
  m = t.match(/(\d{1,2})[-\/.](\d{4})/); if (m) return m[2] + "-" + m[1].padStart(2, "0");
  m = t.match(/\d{1,2}[-\/.](\d{1,2})[-\/.](\d{4})/); if (m) return m[2] + "-" + m[1].padStart(2, "0");
  return "";
}
let xlsxP = null;
document.addEventListener("change", async e => {
  if (e.target.id === "mesSt") { S.mesSt = e.target.value; render(); return; }
  if (e.target.id !== "oneFile" || !S.canEdit) return;
  const f = e.target.files[0]; if (!f) return; const msg = t => { const el = $("oneMsg"); if (el) el.textContent = t; };
  try {
    msg("Lendo o relatório…");
    if (!xlsxP) xlsxP = window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
    await xlsxP;
    const wb = window.XLSX.read(await f.arrayBuffer(), { cellDates: true });
    const nomes = wb.SheetNames.slice().sort((a, b) => (/master/i.test(b) ? 1 : 0) - (/master/i.test(a) ? 1 : 0));
    let linhas = null, col = null;
    for (const n of nomes) {
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" });
      const hi = rows.findIndex(r => r.some(c => /^quant/i.test(norm(c))) && r.some(c => /store|loja|plataforma/i.test(norm(c))));
      if (hi < 0) continue;
      const H = rows[hi].map(c => norm(c));
      const idx = re => H.findIndex(h => re.test(h));
      col = { titulo: idx(/^track title|^titulo da faixa|^track$|^title$|^titulo$/), isrc: idx(/^isrc/) >= 0 ? idx(/^isrc/) : idx(/^id$/), artista: idx(/^artist|^artista/), loja: idx(/^store|^loja|^plataforma/), mes: idx(/transaction month|mes da transacao|^month|^mes/), qtd: idx(/^quant/), tipo: idx(/sale type|tipo de venda/), views: idx(/^views$|^visualiza/), cria: idx(/^creations$|^criac/), contab: idx(/^accounted date|^data contab/) };
      linhas = rows.slice(hi + 1); break;
    }
    if (!linhas || col.qtd < 0 || col.loja < 0) throw new Error("não achei as colunas Store e Quantity. Use o formato Detalhado.");
    const porMes = {}, datasNovas = {}; let pulados = 0;
    const dataDe = v => { if (v instanceof Date && !isNaN(v)) return isoD(v); if (typeof v === "number" && v > 30000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10); const m = String(v || "").match(/(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : String(v || "").trim(); };
    for (const r of linhas) {
      const num = c => c >= 0 ? (+String(r[c]).replace(/[^\d.\-]/g, "") || 0) : 0;
      const cria = num(col.cria); let q = num(col.qtd); if (!q) q = num(col.views); // TikTok informa visualizações, não streams
      if (!q && !cria) continue;
      const mes = mesDe(r[col.mes]) || "sem-mes";
      // soma sem repetir: cada linha da ONErpm tem a data em que foi contabilizada; datas já importadas para este mês são puladas
      const dc = col.contab >= 0 ? dataDe(r[col.contab]) : "", ja = S.streams.find(x => x.mes === mes);
      if (dc && ja && Array.isArray(ja.datas) && ja.datas.includes(dc)) { pulados++; continue; }
      if (dc) (datasNovas[mes] ??= new Set()).add(dc);
      const M = porMes[mes] ??= { mes, total: 0, redes: 0, lojas: {}, lojasRedes: {}, faixas: {} };
      const loja = LOJA(r[col.loja]); const rede = REDE(loja); const isrc = col.isrc >= 0 ? String(r[col.isrc]).toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
      const titulo = col.titulo >= 0 ? String(r[col.titulo]).trim() : ""; const k = isrc || chave(titulo) || "sem-titulo";
      if (cria) { M.criacoes = M.criacoes || {}; M.criacoes[loja] = (M.criacoes[loja] || 0) + cria; }
      if (rede) { M.redes += q; M.lojasRedes[loja] = (M.lojasRedes[loja] || 0) + q; } else { M.total += q; M.lojas[loja] = (M.lojas[loja] || 0) + q; }
      const F = M.faixas[k] ??= { titulo: titulo || isrc, isrc, artista: col.artista >= 0 ? String(r[col.artista]).trim() : "", qtd: 0, redes: 0, lojas: {} }; if (rede) F.redes += q; else F.qtd += q; F.lojas[loja] = (F.lojas[loja] || 0) + q;
    }
    const meses = Object.values(porMes);
    if (!meses.length) { if (pulados) { msg("Nada novo: tudo o que está neste relatório já estava no app."); toast("Nada novo neste relatório."); return; } throw new Error("o relatório não tem linhas com quantidade."); }
    // meses que já têm o registro das datas: soma o que é novo. Meses antigos, sem esse registro, são substituídos (como antes)
    const soma = (A, B) => { const C = JSON.parse(JSON.stringify(A)); C.total = (C.total || 0) + (B.total || 0); C.redes = (C.redes || 0) + (B.redes || 0);
      for (const c of ["lojas", "lojasRedes", "criacoes"]) { C[c] = C[c] || {}; for (const [l, q] of Object.entries(B[c] || {})) C[c][l] = (C[c][l] || 0) + q; }
      C.faixas = C.faixas || {}; for (const [k, f] of Object.entries(B.faixas || {})) { const F = C.faixas[k] ??= { ...f, qtd: 0, redes: 0, lojas: {} }; F.qtd = (F.qtd || 0) + (f.qtd || 0); F.redes = (F.redes || 0) + (f.redes || 0); F.lojas = F.lojas || {}; for (const [l, q] of Object.entries(f.lojas || {})) F.lojas[l] = (F.lojas[l] || 0) + q; }
      return C; };
    let somados = 0;
    for (let i = 0; i < meses.length; i++) { const M = meses[i], ja = S.streams.find(x => x.mes === M.mes), dn = [...(datasNovas[M.mes] || [])];
      if (ja && Array.isArray(ja.datas)) { const { id: _i, importado: _m, arquivo: _a, ...base } = ja; meses[i] = { ...soma(base, M), mes: M.mes, datas: [...new Set([...ja.datas, ...dn])].sort() }; meses[i].somado = true; somados++; }
      else M.datas = dn.sort(); }
    // proteção: um relatório de poucos dias não pode apagar um mês antigo que já estava completo
    const menores = meses.filter(M => { if (M.somado) return false; const ja = S.streams.find(x => x.mes === M.mes); return ja && (ja.total || 0) + (ja.redes || 0) > ((M.total || 0) + (M.redes || 0)) * 1.2; });
    if (menores.length && !confirm("Este relatório tem números menores do que os que já estão no app em " + menores.map(M => mesNome(M.mes)).join(", ") + ".\n\nIsso acontece quando o relatório cobre só alguns dias. Se continuar, esses meses ficam com os números menores.\n\nToque em Cancelar para manter os números atuais (recomendado), ou em OK para substituir mesmo assim.")) {
      const novos = meses.filter(M => !menores.includes(M)); if (!novos.length) { msg("Nada importado. Os números que já estavam no app foram mantidos."); return; }
      meses.length = 0; meses.push(...novos);
    }
    for (const M of meses) {
      const { somado: _s, ...grava } = M; await setDoc(doc(fs, "streams", M.mes), { ...grava, importado: Date.now(), arquivo: f.name });
      if (/^\d{4}-\d{2}$/.test(M.mes)) { const [y, mm] = M.mes.split("-").map(Number); const fim = isoD(new Date(y, mm, 0)); await setDoc(doc(fs, "nums", "onerpm-" + M.mes), { metrica: "streams_mes", data: fim, valor: Math.round(M.total), nota: "Relatório ONErpm", criadoEm: Date.now() }); }
    }
    const novas = await catalogoDoRelatorio(meses, f.name);
    S.mesSt = meses.length > 1 ? "*" : meses[0].mes;
    logAuto("Relatório da ONErpm importado: " + meses.map(m => mesNome(m.mes) + " (" + nf(Math.round(m.total)) + " streams)").join(", ") + ".");
    toast("Relatório importado." + (somados ? " Somei o que era novo em " + somados + (somados === 1 ? " mês." : " meses.") : "") + (pulados ? " " + nf(pulados) + " linhas já estavam no app e não foram contadas de novo." : "") + (novas ? " " + novas + (novas === 1 ? " faixa nova entrou" : " faixas novas entraram") + " no Catálogo." : "")); render();
  } catch (x) { msg("Não consegui importar: " + (x.message || x)); }
});


// ---------- Relatório semanal (página pronta para salvar em PDF) ----------
document.addEventListener("click", e => {
  const b = e.target.closest("[data-rel]"); if (b) { S.semRel = b.dataset.rel; location.hash = "relatorio"; if (S.view === "relatorio") render(); return; }
  const n = e.target.closest("[data-relnav]"); if (n) { const d = new Date((S.semRel || isoD(semanaDe(hoje()))) + "T12:00"); d.setDate(d.getDate() + 7 * +n.dataset.relnav); S.semRel = isoD(d); render(); scrollTo(0, 0); return; }
  if (e.target.id === "relPdf") { document.title = "Relatorio semanal selo MQE " + (S.semRel || ""); window.print(); setTimeout(() => document.title = "Selo Músicas que Evangelizam", 1500); }
});
function relatorio() {
  const k = S.semRel || isoD(semanaDe(hoje())), fimD = new Date(k + "T12:00"); fimD.setDate(fimD.getDate() + 6); const fim = isoD(fimD);
  const na = x => x >= k && x <= fim;
  const D = S.diario.filter(x => na(x.data || "")).sort((a, b) => (a.data || "").localeCompare(b.data || "") || (a.criado || 0) - (b.criado || 0));
  const falas = D.filter(x => x.tipo !== "auto"), autos = D.filter(x => x.tipo === "auto");
  const dia = iso => { const d = new Date(iso + "T12:00"); return DIAS[d.getDay()] + " " + d.getDate(); };
  const lanc = S.faixas.filter(f => f.data && na(f.data));
  const prox = S.faixas.filter(f => f.data && f.data > fim && +f.etapa < E_LANC && +f.etapa !== E_RET).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 8);
  const etapas = ETAPAS.map((e, i) => [e, S.faixas.filter(f => +f.etapa === i).length]);
  const concl = autos.filter(x => /^Pendência concluída/.test(x.texto)).length;
  const abertas = S.pend.filter(p => !p.feito).sort((a, b) => (a.prazo || "9").localeCompare(b.prazo || "9"));
  const nums = METS.map(m => { const L = recs(m.k); const u = L.filter(n => n.data <= fim).pop(), a = L.filter(n => n.data < k).pop(); return u ? { n: m.n, v: u.v, d: u.data, dif: a && a !== u ? u.v - a.v : null } : null; }).filter(Boolean);
  const st = S.streams.slice().sort((a, b) => b.mes.localeCompare(a.mes))[0];
  const porFrente = FR().map(fr => [fr.nome, S.faixas.filter(f => f.frente === fr.id).length]).filter(x => x[1]);
  return `<div class="rel">
  <div class="noprint bar" style="margin-bottom:14px"><button class="btn" data-relnav="-1">Semana anterior</button><button class="btn" data-relnav="1">Próxima semana</button><button class="btn pri" id="relPdf">Salvar em PDF</button><a class="btn" href="#diario" style="text-decoration:none;display:inline-flex;align-items:center">Voltar ao diário</a></div>
  <div class="rel-cab"><img src="logo.png" alt="Músicas que Evangelizam"><div><div class="rel-t">Relatório semanal</div><div>${fmt(k)} a ${fmt(fim)}</div></div></div>
  <div class="rel-kpi">
    <div><b>${falas.length}</b><span>registros no diário</span></div>
    <div><b>${autos.filter(x => /passou para|Nova faixa/.test(x.texto)).length}</b><span>movimentos de faixas</span></div>
    <div><b>${lanc.length}</b><span>lançamentos na semana</span></div>
    <div><b>${concl}</b><span>pendências concluídas</span></div>
  </div>
  <h2 class="rel-h">O que foi feito</h2>
  ${falas.map(x => `<div class="rel-l"><span>${dia(x.data)}</span><p>${esc(x.texto)}</p></div>`).join("") || `<p class="rel-v">Nenhum registro falado nesta semana.</p>`}
  ${lanc.length ? `<h2 class="rel-h">Lançamentos da semana</h2>${lanc.map(f => `<div class="rel-l"><span>${dia(f.data)}</span><p><b>${esc(f.titulo)}</b>${f.artista ? " · " + esc(f.artista) : ""}</p></div>`).join("")}` : ""}
  <h2 class="rel-h">Números</h2>
  ${nums.length ? `<table class="rel-tb"><thead><tr><th>Métrica</th><th>Valor</th><th>Na semana</th><th>Data</th></tr></thead><tbody>${nums.map(n => `<tr><td>${esc(n.n)}</td><td class="r">${nf(n.v)}</td><td class="r">${n.dif === null ? "–" : (n.dif >= 0 ? "+" : "") + nf(n.dif)}</td><td>${fmt(n.d)}</td></tr>`).join("")}</tbody></table>` : `<p class="rel-v">Nenhum número registrado até esta semana.</p>`}
  ${st ? `<p class="rel-v">Último relatório da ONErpm (${esc(mesNome(st.mes))}): ${nf(Math.round(st.total || 0))} streams. ${Object.entries(st.lojas || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, q]) => esc(l) + " " + nf(Math.round(q))).join(" · ")}</p>` : ""}
  <h2 class="rel-h">Onde estão as faixas</h2>
  <table class="rel-tb"><tbody>${etapas.map(([e, n]) => `<tr><td>${e}</td><td class="r">${n}</td></tr>`).join("")}</tbody></table>
  ${porFrente.length ? `<p class="rel-v">Por frente: ${porFrente.map(([n, q]) => esc(n) + " " + q).join(" · ")}</p>` : ""}
  ${prox.length ? `<h2 class="rel-h">Próximos lançamentos</h2>${prox.map(f => `<div class="rel-l"><span>${fmt(f.data)}</span><p><b>${esc(f.titulo)}</b>${f.artista ? " · " + esc(f.artista) : ""} · ${ETAPAS[+f.etapa]}</p></div>`).join("")}` : ""}
  <h2 class="rel-h">Resumo do trabalho no app</h2>
  ${(() => { const r = resumoAuto(autos); return r.length ? `<ul class="rel-ul">${r.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p class="rel-v">Sem movimento registrado.</p>`; })()}
  ${(() => { const T = maisOuvidas(10); return T.length ? `<h2 class="rel-h">Músicas mais ouvidas</h2><p class="rel-v" style="margin-top:0">Plataformas de música, somando os relatórios da ONErpm importados (${S.streams.length} ${S.streams.length === 1 ? "mês" : "meses"}).</p><table class="rel-tb"><thead><tr><th>#</th><th>Música</th><th>Streams</th><th>Spotify</th></tr></thead><tbody>${T.map((f, n) => `<tr><td>${n + 1}</td><td>${esc(f.titulo)}${f.art ? `<br><span style="color:var(--mut);font-size:13px">${esc(f.art)}</span>` : ""}</td><td class="r">${nf(Math.round(f.qtd))}</td><td class="r">${f.sp ? nf(Math.round(f.sp)) : "–"}</td></tr>`).join("")}</tbody></table>` : ""; })()}
  <h2 class="rel-h">Pendências abertas (${abertas.length})</h2>
  ${abertas.map(p => `<div class="rel-l"><span>${esc(p.area || "")}</span><p>${esc(p.texto)}${p.prazo ? " · até " + fmt(p.prazo) : ""}</p></div>`).join("") || `<p class="rel-v">Nenhuma.</p>`}
  <div class="rel-pe">Janaine Pavani · Diretora artística · Selo Músicas que Evangelizam · gerado em ${fmt(hoje())}</div>
  </div>`;
}


// ---------- Vitrine da ONErpm: cópia só com o que parceiros podem ver ----------
// Entram as faixas lançadas e as marcadas "Mostrar para a ONErpm". Só áudios "Para ouvir", nunca a master.
function pubVitrine(id, f) {
  if (!S.canEdit || !f) return Promise.resolve();
  if (!(+f.etapa === E_LANC || (f.vitrine && +f.etapa !== E_RET))) return deleteDoc(doc(fs, "vitrine", id)).catch(() => {});
  const v = { titulo: f.titulo || "", artista: f.artista || "", compositor: f.compositor || "", data: f.data || "", isrc: f.isrc || "", link: f.link || "",
    temas: f.temas || [], letra: f.letra || "", obsOne: f.obsOne || "", etapa: +f.etapa || 0, plays: f.plays ?? null, playsData: f.playsData || "",
    arquivos: (f.arquivos || []).filter(a => (f.arquivos || []).some(x => x.tipo === "ouvir") ? a.tipo === "ouvir" : a.tipo === "master").map(a => ({ nome: a.nome, tipo: a.tipo, url: a.url })),
    videos: (f.videos || []).filter(v => v.yt && v.pub).map(v => ({ tipo: v.tipo, yt: v.yt, cid: !!v.cid, spot: !!v.spot })) };
  return setDoc(doc(fs, "vitrine", id), v).catch(() => {});
}
async function syncVitrine() { for (const f of S.faixas) await pubVitrine(f.id, f); }
function openVer(id) {
  const f = S.vitrine.find(x => x.id === id); if (!f) return;
  const au = (f.arquivos || []).filter(a => /^https:\/\//.test(a.url));
  $("ver").innerHTML = `<div class="pane"><h3>${esc(f.titulo)}</h3><p style="color:var(--mut);margin:0 0 12px">${esc([f.artista, f.compositor && "comp. " + f.compositor, +f.etapa === E_LANC ? (f.data ? "lançada em " + fmt(f.data) : "lançada") : (f.data ? "previsto para " + fmt(f.data) : "em breve"), f.isrc && "ISRC " + f.isrc].filter(Boolean).join(" · "))}</p>
  ${(f.obsOne || "").trim() ? `<div class="note" style="margin:0 0 12px"><b>Observações do selo</b><p style="margin:4px 0 0;white-space:pre-wrap">${esc(f.obsOne)}</p></div>` : ""}
  ${au.map(a => `<div class="au"><div class="h"><b>${esc(a.nome)}</b></div><audio controls controlsList="nodownload" oncontextmenu="return false" preload="none" src="${esc(a.url)}"></audio></div>`).join("") || `<p style="color:var(--mut)">Áudio ainda não disponível.</p>`}
  ${(f.temas || []).length ? `<div class="f"><label>Temas</label><div class="tm">${f.temas.map(t => `<button type="button" class="on" disabled>${esc(t)}</button>`).join("")}</div></div>` : ""}
  ${f.link ? `<p><a class="lnk" href="${esc(f.link)}" target="_blank" rel="noopener">Abrir na plataforma</a></p>` : ""}
  ${(f.videos || []).map(v => ytId(v.yt) ? `<div class="au"><div class="h"><b>${esc(v.tipo)}</b></div><div class="yt"><iframe src="https://www.youtube-nocookie.com/embed/${ytId(v.yt)}" title="${esc(v.tipo)}" allow="encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div></div>` : "").join("")}
  ${(f.letra || "").trim() ? `<div class="f"><label>Letra</label><div style="white-space:pre-wrap;line-height:1.6">${esc(f.letra)}</div></div>` : ""}
  <div class="acts"><button class="btn pri" type="button" data-fechaver>Fechar</button></div></div>`;
  $("ver").classList.add("open");
}
document.addEventListener("click", e => { if (e.target.closest("[data-fechaver]") || e.target.id === "ver") { $("ver").classList.remove("open"); $("ver").innerHTML = ""; } });
document.addEventListener("click", async e => {
  if (e.target.closest("[data-sync]") && S.isAdmin) { const b = e.target.closest("[data-sync]"); b.disabled = true; b.textContent = "Atualizando…"; await syncVitrine(); b.disabled = false; b.textContent = "Atualizar o catálogo da ONErpm"; toast("Catálogo da ONErpm atualizado."); }
});

function badgeEq() { const okE = new Set(S.allowed.map(a => a.id)); const np = S.users.filter(u => u.status === "pending" && !okE.has((u.email || "").toLowerCase())).length; $("tabEq").textContent = np ? "Equipe (" + np + ")" : "Equipe"; }


// ---------- Aprovação do artista: link sem login para ouvir a master e conferir os dados ----------
const WHATS = "5541998771712";
const APV = { enviado: "Aguardando o artista", aprovado: "Aprovada pelo artista", ajustes: "Artista pediu ajustes" };
const apvDe = id => S.aprov.filter(a => a.faixa === id || (a.faixasIds || []).includes(id)).sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
const apvStatus = id => { const a = apvDe(id)[0]; return a ? APV[a.status] || "" : ""; };
const novoToken = () => { const b = new Uint8Array(24); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const linkApv = t => location.origin + location.pathname + "?aprovar=" + t;
function renderApv(f) {
  const el = $("apv"); if (!el) return;
  if (!f) { el.innerHTML = S.canEdit ? `<p style="color:var(--mut);margin:0;font-size:14px">Salve a faixa primeiro para mandar ao artista.</p>` : ""; return; }
  const L = apvDe(f.id);
  el.innerHTML = L.map(a => { const rf = a.tipo === "album" ? (a.respostas || {})[f.id] : null; return `<div class="au"><div class="h"><b>${a.tipo === "album" ? "Álbum: " + (rf ? (rf.status === "aprovado" ? "esta música foi aprovada" : "pediram ajustes nesta música") : "esta música ainda sem resposta") : (APV[a.status] || a.status)}</b><span style="color:var(--mut)">enviado em ${fmt(isoD(new Date(a.criadoEm || Date.now())))}</span></div>${rf?.texto ? `<p style="margin:6px 0 0;white-space:pre-wrap"><b>Ajustes:</b> ${esc(rf.texto)}</p>` : ""}${rf ? `<p style="margin:4px 0 0;color:var(--mut);font-size:13px">${esc(rf.nome || "")} em ${fmt(isoD(new Date(rf.em)))}</p>` : ""}${a.tipo === "album" && a.respostas?.geral?.texto ? `<p style="margin:6px 0 0;white-space:pre-wrap"><b>Observação sobre o álbum:</b> ${esc(a.respostas.geral.texto)}</p>` : ""}
    ${a.status !== "enviado" ? `<p style="margin:6px 0 0">${esc(a.nomeResp || "")}${a.respondidoEm ? " em " + fmt(isoD(new Date(a.respondidoEm))) : ""}${(a.itens || []).length ? ". Conferiu: " + esc(a.itens.join(", ")) : ""}</p>${a.comentario ? `<p style="margin:6px 0 0;white-space:pre-wrap"><b>Comentário:</b> ${esc(a.comentario)}</p>` : ""}` :
    `<div class="up" style="margin-top:6px"><button type="button" class="btn" data-apvcopia="${esc(a.id)}">Copiar mensagem com o link</button></div>`}</div>`; }).join("") +
    (S.canEdit ? `<div class="up"><button type="button" class="btn pri" id="apvEnviar">Enviar esta música para aprovação</button>${f.projeto ? `<button type="button" class="btn" id="apvAlbum">Enviar o álbum inteiro (${S.faixas.filter(x => norm(x.projeto) === norm(f.projeto) && +x.etapa !== E_RET).length} músicas)</button>` : ""}<span id="apvMsg" style="color:var(--mut);font-size:14px">Salve antes as mudanças. O artista recebe a faixa como está agora.</span></div>` : "");
}
function msgApv(a) { return `Olá${a.artista ? ", " + a.artista : ""}! A faixa "${a.titulo}" está pronta. Ouça a música e confira a letra, a ficha técnica e o plano de lançamento neste link. Depois é só aprovar ou pedir ajustes por lá:\n${linkApv(a.id)}`; }
document.addEventListener("click", async e => {
  if (e.target.id === "apvEnviar" && S.canEdit && editId) {
    const f = S.faixas.find(x => x.id === editId); if (!f) return;
    const tok = novoToken();
    const a = { ...snapUnica(f), status: "enviado", criadoEm: Date.now(), criadoPor: (auth.currentUser?.email || "").toLowerCase(), visto: false, logado: false };
    try { await setDoc(doc(fs, "aprovacoes", tok), a); } catch (x) { $("apvMsg").textContent = "Não deu certo: " + x.code; return; }
    logAuto("Enviada ao artista para aprovação: " + a.titulo + ".");
    if (+f.etapa < 6) { const h = { em: Date.now(), autor: (auth.currentUser?.email || "").toLowerCase(), texto: "Link de aprovação enviado ao artista.", de: +f.etapa, para: 6 };
      try { await updateDoc(doc(fs, "faixas", f.id), { etapa: 6, historico: [...(f.historico || []), h] }); f.etapa = 6; $("fEtapa").value = 6; renderHist(f); } catch (x) {} }
    try { await navigator.clipboard.writeText(msgApv({ ...a, id: tok })); $("apvMsg").textContent = "Link criado e mensagem copiada. Cole no WhatsApp ou no e-mail do artista."; } catch (x) { $("apvMsg").textContent = "Link criado: " + linkApv(tok); }
    return;
  }
  const c = e.target.closest("[data-apvcopia]");
  if (c) { const a = S.aprov.find(x => x.id === c.dataset.apvcopia); if (a) { try { await navigator.clipboard.writeText(msgApv(a)); toast("Mensagem com o link copiada."); } catch (x) { toast(linkApv(a.id)); } } return; }
  const ab = e.target.closest("[data-abre]");
  if (ab) { const f = S.faixas.find(x => x.id === ab.dataset.id); if (f) openSheet(f); }
});
function marcarVisto(id) { if (!S.canEdit) return; S.aprov.filter(a => a.faixa === id && a.status !== "enviado" && !a.visto).forEach(a => updateDoc(doc(fs, "aprovacoes", a.id), { visto: true }).catch(() => {})); }
const avisados = new Set();
function processaRespostas() {
  if (!S.canEdit) return;
  for (const a of S.aprov.filter(a => a.tipo === "album" && a.respostas)) {
    const vistas = a.respVistas || {}, novas = Object.entries(a.respostas).filter(([k, r]) => (vistas[k] || 0) < (r.em || 0)); if (!novas.length) continue;
    const nv = { ...vistas }; novas.forEach(([k, r]) => { nv[k] = r.em || Date.now();
      const t = (a.faixas || []).find(x => (x.id || x.titulo) === k), nomeIt = k === "plano" ? "o plano de lançamento de " + a.album : (t ? t.titulo : k);
      const txt = k === "geral" ? (r.nome || a.artista || "O artista") + " deixou uma observação sobre o álbum " + a.album + ": " + r.texto : (r.nome || a.artista || "O artista") + (r.status === "aprovado" ? " aprovou " : " pediu ajustes em ") + nomeIt + (r.texto ? ": " + r.texto : ".");
      if (!avisados.has(a.id + k + r.em)) { avisados.add(a.id + k + r.em); toast(txt); logAuto(txt); }
      const fx = t?.id && S.faixas.find(x => x.id === t.id);
      if (fx) { const h = { em: Date.now(), autor: "", texto: txt, auto: true }; updateDoc(doc(fs, "faixas", fx.id), { historico: [...(fx.historico || []), h] }).catch(() => {}); } });
    updateDoc(doc(fs, "aprovacoes", a.id), { respVistas: nv }).catch(() => {});
  }
  for (const a of S.aprov) if (a.status !== "enviado" && !a.logado && !avisados.has(a.id)) {
    avisados.add(a.id);
    const t = (a.nomeResp || a.artista || "O artista") + (a.status === "aprovado" ? " aprovou " : " pediu ajustes em ") + a.titulo + (a.comentario ? ": " + a.comentario : ".");
    toast(t); logAuto(t); updateDoc(doc(fs, "aprovacoes", a.id), { logado: true }).catch(() => {});
  }
}

// Página do artista (abre pelo link, sem conta)
async function modoAprovar() {
  document.body.classList.add("out", "apvmode"); $("sum").textContent = "";
  const main = $("main"); main.innerHTML = `<p class="empty">Abrindo…</p>`;
  let a;
  try { const d = await getDoc(doc(fs, "aprovacoes", TOK)); if (!d.exists()) throw 0; a = d.data(); }
  catch (x) { main.innerHTML = `<div class="gate"><h2>Link não encontrado</h2><p>Este link de aprovação não existe ou foi apagado. Fale com o selo.</p></div>`; return; }
  if (a.tipo === "album") return aprovarAlbum(a);
  const sec = (k, titulo, corpo) => corpo ? `<section class="apv-s"><h2 class="frh">${titulo}</h2>${corpo}<label class="chk" style="margin-top:8px"><input type="checkbox" data-item="${k}"> Está correto</label></section>` : "";
  const dados = [a.artista && ["Intérprete", a.artista], a.compositor && ["Compositor", a.compositor], a.isrc && ["ISRC", a.isrc], a.data && ["Lançamento previsto", fmt(a.data)]].filter(Boolean);
  const respondida = a.status !== "enviado";
  main.innerHTML = `<div class="rel"><div class="rel-cab"><img src="logo.png" alt="Músicas que Evangelizam"><div><div class="rel-t">Aprovação da faixa</div><div>${esc(a.titulo)}</div></div></div>
  ${respondida ? `<div class="note" style="margin-top:14px"><b>Obrigada!</b> Esta faixa já foi ${a.status === "aprovado" ? "aprovada" : "devolvida com pedido de ajustes"}${a.nomeResp ? " por " + esc(a.nomeResp) : ""}. Se precisar mudar algo, fale com a Janaine.</div>` :
  `${(a.obs || "").trim() ? `<div class="note" style="margin-top:14px"><b>Observações do selo</b><p style="margin:4px 0 0;white-space:pre-wrap">${esc(a.obs)}</p></div>` : ""}<p style="margin:14px 0">Ouça com atenção e confira cada parte. Marque o que está correto. Se algo precisar mudar, escreva no final e toque em Pedir ajustes.</p>`}
  <section class="apv-s"><h2 class="frh">Áudio</h2>${(a.audios || []).filter(x => /^https:\/\//.test(x.url)).map(x => `<div class="au"><div class="h"><b>${esc(x.tipo === "master" ? "Master" : "Música")}</b> · ${esc(x.nome)}</div><audio controls controlsList="nodownload" oncontextmenu="return false" preload="none" src="${esc(x.url)}"></audio></div>`).join("") || `<p class="rel-v">O áudio ainda não foi anexado.</p>`}${respondida ? "" : `<label class="chk" style="margin-top:8px"><input type="checkbox" data-item="Áudio"> Está correto</label>`}</section>
  ${respondida ? "" : sec("Letra", "Letra", a.letra ? `<div style="white-space:pre-wrap;line-height:1.6">${esc(a.letra)}</div>` : "") + sec("Ficha técnica", "Ficha técnica (músicos e créditos)", a.ficha ? `<div style="white-space:pre-wrap;line-height:1.6">${esc(a.ficha)}</div>` : "") + sec("Dados", "Dados da faixa", dados.length ? dados.map(([k, v]) => `<div class="rel-l"><span>${k}</span><p>${esc(v)}</p></div>`).join("") : "")}
  ${respondida ? "" : sec("Lançamento", "Plano de lançamento", [a.capa && /^https:/.test(a.capa) ? `<img src="${esc(a.capa)}" alt="Capa" style="width:100%;max-width:320px;border-radius:12px;display:block;margin:4px 0 10px">` : "", (a.data || a.album) ? `<div class="rel-l"><span>Data</span><p>${a.data ? "Lançamento previsto para " + fmt(a.data) : "Data ainda a definir"}${a.album ? `. Faz parte de ${esc(a.album)}${a.albumData ? ", com lançamento do álbum em " + fmt(a.albumData) : ""}` : ""}.</p></div>` : "", a.pitch ? `<div class="rel-l"><span>Texto de apresentação (pitching)</span><p style="white-space:pre-wrap">${esc(a.pitch)}</p></div>` : "", (a.videos || []).length ? `<div class="rel-l"><span>Vídeos</span><p>${a.videos.map(v => `${esc(v.tipo)}: <a href="${esc(v.url)}" target="_blank" rel="noopener">abrir</a>`).join("<br>")}</p></div>` : ""].join(""))}
  ${respondida ? "" : `<section class="apv-s"><div class="f"><label for="aNome">Seu nome</label><input id="aNome" autocomplete="name"></div><div class="f"><label for="aCom">O que precisa ajustar (se tiver)</label><textarea id="aCom" placeholder="Ex.: o nome do baixista está errado; na segunda estrofe é 'teu amor', não 'seu amor'."></textarea></div>
  <p class="err" id="aErr"></p><div class="acts"><button class="btn pri" id="aOk">Aprovar</button><button class="btn" id="aAjuste">Pedir ajustes</button></div></section>`}
  <div class="rel-pe">Selo Músicas que Evangelizam · TV Evangelizar</div></div>`;
  main.addEventListener("click", async e => {
    if (e.target.id !== "aOk" && e.target.id !== "aAjuste") return;
    const nome = $("aNome").value.trim(), com = $("aCom").value.trim(), err = t => $("aErr").textContent = t;
    const itens = [...document.querySelectorAll("[data-item]")].filter(x => x.checked).map(x => x.dataset.item), todos = document.querySelectorAll("[data-item]").length;
    if (!nome) return err("Escreva o seu nome.");
    const ok = e.target.id === "aOk";
    if (ok && itens.length < todos) return err("Para aprovar, marque Está correto em todas as partes. Se algo não está certo, escreva o ajuste e toque em Pedir ajustes.");
    if (!ok && !com) return err("Escreva o que precisa ajustar.");
    try { await updateDoc(doc(fs, "aprovacoes", TOK), { status: ok ? "aprovado" : "ajustes", nomeResp: nome, comentario: com, itens, respondidoEm: Date.now() }); }
    catch (x) { return err("Não consegui enviar. Tente de novo em instantes."); }
    const txt = `Olá, Janaine! Aqui é ${nome}. ${ok ? "Aprovei" : "Pedi ajustes em"} a faixa "${a.titulo}" no app do selo.${com ? " " + com : ""}`;
    main.innerHTML = `<div class="gate"><h2>${ok ? "Faixa aprovada" : "Pedido de ajustes enviado"}</h2><p>Obrigada, ${esc(nome)}! O selo já recebeu a sua resposta.</p><div class="acts"><a class="btn pri" style="text-decoration:none;display:inline-flex;align-items:center" href="https://wa.me/${WHATS}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">Avisar a Janaine no WhatsApp</a></div><p style="color:var(--mut);font-size:14px">WhatsApp: (41) 99877-1712</p></div>`;
  });
}
// o que o artista vê de uma música (link de uma música só)
const snapUnica = f => ({ faixa: f.id, titulo: f.titulo || "", artista: f.artista || "", compositor: f.compositor || "", letra: f.letra || "", ficha: f.ficha || "", isrc: f.isrc || "", data: f.data || "",
      audios: (() => { const A = (f.arquivos || []).filter(x => !["capa", "canvas"].includes(x.tipo)), O = A.filter(x => x.tipo === "ouvir"); return (O.length ? O : A).map(x => ({ nome: x.nome, tipo: x.tipo, url: x.url })); })(),
      capa: ((f.arquivos || []).find(x => x.tipo === "capa") || {}).url || "", obs: f.obsArtista || "", pitch: f.pitch || (f.meta || {}).pitch || "", album: f.projeto || (f.meta || {}).album || "", albumData: (f.meta || {}).albumData || "",
      videos: (f.videos || []).filter(v => v.yt || /^https:/.test(v.onde || "")).map(v => ({ tipo: v.tipo || "Vídeo", url: v.yt || v.onde })) });
// Links de aprovação ainda sem resposta se atualizam sozinhos quando a música muda no app
async function atualizaAprovs(id) {
  if (!S.canEdit) return;
  const f = S.faixas.find(x => x.id === id); if (!f) return;
  for (const a of S.aprov.filter(a => a.status === "enviado" && (a.faixa === id || (a.faixasIds || []).includes(id) || (a.tipo === "album" && f.projeto && norm(a.album) === norm(f.projeto))))) {
    let up;
    if (a.tipo === "album") { let F = (a.faixas || []).map(t => t.id === id ? snapApv(f) : t); if (!F.some(t => t.id === id) && +f.etapa !== E_RET) F = [...F, snapApv(f)];
      F.sort((x, y) => (+x.num || 99) - (+y.num || 99)); const ai = albInfo(a.album); up = { faixasIds: F.map(t => t.id), obs: ai.recado || a.obs || "", pitch: ai.pitch || a.pitch || "", albumData: ai.data || a.albumData || "" }; const capa = ((f.arquivos || []).find(x => x.tipo === "capa") || {}).url; up = { ...up, faixas: F, ...(capa ? { capa } : {}), atualizadoEm: Date.now() }; }
    else up = { ...snapUnica(f), atualizadoEm: Date.now() };
    try { await updateDoc(doc(fs, "aprovacoes", a.id), up); Object.assign(a, up); } catch (x) { console.warn("aprovação", a.id, x); }
  }
}
// ---------- Aprovação do álbum inteiro: um link, as músicas uma embaixo da outra, tocando em sequência ----------
const snapApv = f => ({ id: f.id, titulo: f.titulo || "", artista: f.artista || "", compositor: f.compositor || "", letra: f.letra || "", ficha: f.ficha || "", isrc: f.isrc || "", data: f.data || "", num: (f.meta || {}).faixaNum || "",
  audios: (() => { const A = (f.arquivos || []).filter(x => !["capa", "canvas"].includes(x.tipo)), O = A.filter(x => x.tipo === "ouvir"); return (O.length ? O : A).slice(0, 1).map(x => ({ nome: x.nome, tipo: x.tipo, url: x.url })); })() });
async function enviaAlbumApv(projeto, msgEl) {
  const diz = t => { if (msgEl) msgEl.textContent = t; else toast(t); };
  const L = S.faixas.filter(x => norm(x.projeto) === norm(projeto) && +x.etapa !== E_RET).sort((a, b) => (+(a.meta || {}).faixaNum || 99) - (+(b.meta || {}).faixaNum || 99) || (a.titulo || "").localeCompare(b.titulo || "", "pt"));
  if (!L.length) return diz("Nenhuma música neste álbum.");
  const f = L[0], capa = L.map(x => (x.arquivos || []).find(y => y.tipo === "capa")).find(Boolean);
  const tok = novoToken(), a = { tipo: "album", faixa: f.id, faixasIds: L.map(x => x.id), titulo: "Álbum " + projeto, album: projeto, artista: f.artista || "", albumData: albInfo(projeto).data || L.map(x => (x.meta || {}).albumData).find(Boolean) || "", capa: capa?.url || "", pitch: albInfo(projeto).pitch || "", obs: albInfo(projeto).recado || "",
    faixas: L.map(snapApv), status: "enviado", criadoEm: Date.now(), criadoPor: (auth.currentUser?.email || "").toLowerCase(), visto: false, logado: false };
  try { await setDoc(doc(fs, "aprovacoes", tok), a); } catch (x) { return diz("Não deu certo: " + x.code); }
  logAuto("Álbum enviado ao artista para aprovação: " + projeto + " (" + L.length + " músicas).");
  for (const x of L) if (+x.etapa < 6) { const h = { em: Date.now(), autor: (auth.currentUser?.email || "").toLowerCase(), texto: "Álbum enviado ao artista para aprovação.", de: +x.etapa, para: 6 };
    updateDoc(doc(fs, "faixas", x.id), { etapa: 6, historico: [...(x.historico || []), h] }).catch(() => {}); }
  const semLetra = L.filter(x => !(x.letra || "").trim()).length, semAudio = L.filter(x => !(x.arquivos || []).some(y => !["capa", "canvas"].includes(y.tipo))).length;
  const msg = `Olá${a.artista ? ", " + a.artista : ""}! O álbum "${projeto}" está pronto para você ouvir. No link estão as ${L.length} músicas, uma embaixo da outra, com as letras e os créditos. Dá para ouvir tudo em sequência. Depois é só aprovar ou pedir ajustes por lá:\n${linkApv(tok)}`;
  const aviso = (semLetra || semAudio) ? " Atenção: " + [semAudio ? semAudio + " sem áudio" : "", semLetra ? semLetra + " sem letra" : ""].filter(Boolean).join(" e ") + "." : "";
  try { await navigator.clipboard.writeText(msg); diz("Link do álbum criado com " + L.length + " músicas e mensagem copiada. Cole no WhatsApp do artista." + aviso); } catch (x) { diz("Link do álbum criado: " + linkApv(tok) + aviso); }
}
document.addEventListener("click", async e => {
  if (e.target.id === "apvAlbum" && S.canEdit && editId) { const f = S.faixas.find(x => x.id === editId); if (f?.projeto) enviaAlbumApv(f.projeto, $("apvMsg")); return; }
  const b = e.target.closest("[data-albapv]"); if (b && S.canEdit) { b.disabled = true; await enviaAlbumApv(b.dataset.albapv); b.disabled = false; return; }
  const ab = e.target.closest("[data-albabre]"); if (ab && S.canEdit) { abreAlbum(ab.dataset.albabre); return; }
  if (e.target.id === "addAlb" && S.canEdit) abreAlbum("");
});
const albSlug = p => norm(p || "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "album";
const albInfo = p => (S.albuns || {})[albSlug(p)] || {};
// ---------- Montar ou completar um álbum de uma vez: cada música com áudio e letra ----------
let ALB = null;
function albLinha(t, i) {
  const temAud = (t.arquivos || []).some(y => !["capa", "canvas"].includes(y.tipo));
  return `<div class="trk au" data-i="${i}"><div class="albord"><b class="albn">${i + 1}</b><button type="button" class="btn" data-albmv="-1" aria-label="Subir">Subir</button><button type="button" class="btn" data-albmv="1" aria-label="Descer">Descer</button></div><div class="f"><label>Título da música</label><input data-a="titulo" value="${esc(t.titulo || "")}"></div>
    <div class="f"><label>Áudio ${temAud ? "(já tem áudio, envie só se quiser trocar)" : "(master WAV ou MP3)"}</label><input type="file" data-a="audio" accept="audio/*,.wav,.mp3,.aif,.aiff"></div>
    <div class="f"><label>Letra</label><textarea data-a="letra" rows="4">${esc(t.letra || "")}</textarea><div class="trb"></div><span class="trm" style="color:var(--mut);font-size:14px"></span></div>
    <div class="decs"><button type="button" class="btn" data-albtr="${i}">Transcrever o áudio</button>${t.id ? `<button type="button" class="btn" data-albficha="${esc(t.id)}">Abrir a ficha completa</button>` : `<button type="button" class="btn" data-albrem="${i}">Tirar esta música</button>`}</div></div>`;
}
function abreAlbum(projeto) {
  const L = projeto ? S.faixas.filter(x => norm(x.projeto) === norm(projeto)).sort((a, b) => (+(a.meta || {}).faixaNum || 99) - (+(b.meta || {}).faixaNum || 99) || (a.titulo || "").localeCompare(b.titulo || "", "pt")) : [];
  const f0 = L[0] || {};
  ALB = { projeto, faixas: L.length ? L.map(f => ({ id: f.id, titulo: f.titulo, num: (f.meta || {}).faixaNum || "", letra: f.letra || "", arquivos: f.arquivos || [] })) : [{}, {}, {}] };
  const el = $("dadosSheet");
  el.innerHTML = `<form class="pane" id="albForm" novalidate><h3>${projeto ? "Álbum: " + esc(projeto) : "Novo álbum"}</h3><p class="dica" style="margin-top:0">A ordem das músicas é a ordem desta lista: use Subir e Descer para mudar. Aqui você coloca rápido o áudio e a letra de cada música. Os outros dados (compositores, ficha técnica, temas, ECAD, datas) ficam na ficha completa de cada uma: toque em <b>Abrir a ficha completa</b>, ou toque na música na lista de Faixas.</p>
    <div class="f"><label>Nome do álbum ou EP</label><input id="albNome" value="${esc(projeto || "")}"></div>
    <div class="two"><div class="f"><label>Artista</label><input id="albArt" value="${esc(f0.artista || "")}"></div><div class="f"><label>Frente</label><select id="albFr"><option value="">Sem frente</option>${FR().map(x => `<option value="${esc(x.id)}"${(f0.frente || S.fr) === x.id ? " selected" : ""}>${esc(x.nome)}</option>`).join("")}</select></div></div>
    <div class="f"><label>Capa do álbum (opcional)</label><input type="file" id="albCapa" accept="image/jpeg,image/png"></div>
    <div class="f"><label for="albRecado">Recado para o artista</label><textarea id="albRecado" rows="5" placeholder="Aparece no topo do link de aprovação do álbum">${esc(albInfo(projeto).recado || "")}</textarea></div>
    <div class="two"><div class="f"><label for="albData">Lançamento do álbum</label><input type="date" id="albData" value="${esc(albInfo(projeto).data || L.map(x => (x.meta || {}).albumData).find(Boolean) || "")}"></div><div class="f"></div></div>
    <div class="f"><label for="albPitch">Texto de apresentação do álbum (pitching)</label><textarea id="albPitch" rows="3">${esc(albInfo(projeto).pitch || "")}</textarea></div>
    <div id="albLista">${ALB.faixas.map(albLinha).join("")}</div>
    <button type="button" class="btn" id="albMais">+ Adicionar música</button>
    <p class="err" id="albErr"></p><p id="albMsg" style="color:var(--mut);font-size:14px"></p>
    <div class="acts" style="position:sticky;bottom:0;background:var(--bg);padding:10px 0"><button type="submit" class="btn pri">Salvar o álbum</button><button type="button" class="btn" id="dadosFecha">Fechar</button></div></form>`;
  el.classList.add("open"); el.scrollTop = 0;
}
const renumAlb = () => document.querySelectorAll("#albLista .trk").forEach((b, k) => { const n = b.querySelector(".albn"); if (n) n.textContent = k + 1; });
const lerAlbLinhas = () => [...document.querySelectorAll("#albLista .trk")].map((b, k) => ({ i: +b.dataset.i, num: String(k + 1), titulo: b.querySelector('[data-a="titulo"]').value.trim(), letra: b.querySelector('[data-a="letra"]').value.trim(), file: b.querySelector('[data-a="audio"]').files[0] }));
document.addEventListener("click", e => {
  if (e.target.id === "albMais" && ALB) { const L = lerAlbLinhas(); L.forEach(r => Object.assign(ALB.faixas[r.i], { titulo: r.titulo, num: r.num, letra: r.letra })); ALB.faixas.push({}); const box = $("albLista"); const d = document.createElement("div"); d.innerHTML = albLinha({}, ALB.faixas.length - 1); box.appendChild(d.firstElementChild); renumAlb(); return; }
  const r = e.target.closest("[data-albrem]"); if (r) { r.closest(".trk").remove(); renumAlb(); }
  const mv = e.target.closest("[data-albmv]"); if (mv) { const row = mv.closest(".trk"), d = +mv.dataset.albmv, alvo = d < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (alvo) { d < 0 ? alvo.before(row) : alvo.after(row); renumAlb(); row.scrollIntoView({ block: "nearest", behavior: "smooth" }); } return; }
  const fi = e.target.closest("[data-albficha]"); if (fi) { const f = S.faixas.find(x => x.id === fi.dataset.albficha); if (!f) return; $("dadosSheet").classList.remove("open"); $("dadosSheet").innerHTML = ""; ALB = null; openSheet(f); return; }
  const tb = e.target.closest("[data-albtr]"); if (tb && ALB) { (async () => {
    const row = tb.closest(".trk"), file = row.querySelector('[data-a="audio"]').files[0], t = ALB.faixas[+tb.dataset.albtr] || {};
    TR_ALVO = { box: row.querySelector(".trb"), letra: row.querySelector('[data-a="letra"]'), msg: row.querySelector(".trm") };
    try {
      if (file) return transcrever(await file.arrayBuffer());
      const A = (t.arquivos || []).filter(x => !["capa", "canvas"].includes(x.tipo)), a = A.find(x => x.tipo === "ouvir") || A[0];
      if (!a) { TR_ALVO.msg.textContent = "Escolha o áudio desta música primeiro."; TR_ALVO = null; return; }
      if (AUDIO_LOCAL[a.url]) return transcrever(await AUDIO_LOCAL[a.url].arrayBuffer());
      trProg("Buscando o áudio no app…", null); const res = await baixaArq(a.url); transcrever(await res.arrayBuffer());
    } catch (x) { trFim("Não consegui abrir o áudio: " + (x.message || x)); TR_ALVO = null; }
  })(); return; }
});
async function sobeArquivo(id, file, tipo, prog) {
  const path = "faixas/" + id + "/" + tipo + "/" + Date.now() + "-" + file.name.replace(/[^\w.\-]+/g, "_");
  const task = uploadBytesResumable(sref(st, path), file, { contentType: file.type || (tipo === "capa" ? "image/jpeg" : "audio/wav") });
  await new Promise((ok, no) => task.on("state_changed", s => prog && prog(s.bytesTransferred / s.totalBytes), no, ok));
  const url = await getDownloadURL(task.snapshot.ref); if (tipo !== "capa") AUDIO_LOCAL[url] = file;
  return { nome: file.name, tipo, path, url, tam: file.size };
}
document.addEventListener("submit", async e => {
  if (e.target.id !== "albForm" || !S.canEdit) return; e.preventDefault();
  const nome = $("albNome").value.trim(), art = $("albArt").value.trim(), fr = $("albFr").value, err = t => $("albErr").textContent = t, msg = t => $("albMsg").textContent = t;
  const L = lerAlbLinhas().filter(r => r.titulo || r.file || r.letra);
  if (!nome) return err("Escreva o nome do álbum.");
  if (!L.length) return err("Coloque pelo menos uma música.");
  if (L.some(r => !r.titulo)) return err("Toda música precisa de um título.");
  const b = e.target.querySelector("[type=submit]"); b.disabled = true; err("");
  try {
    const ids = [];
    for (const [k, r] of L.entries()) {
      const ex = ALB.faixas[r.i]?.id ? S.faixas.find(x => x.id === ALB.faixas[r.i].id) : null;
      msg("Salvando " + (k + 1) + " de " + L.length + ": " + r.titulo + "…");
      let id = ex?.id;
      if (ex) { await updateDoc(doc(fs, "faixas", id), { titulo: r.titulo, letra: r.letra, projeto: nome, artista: art || ex.artista || "", frente: fr || ex.frente || "", meta: { ...(ex.meta || {}), faixaNum: r.num, album: nome } }); Object.assign(ex, { titulo: r.titulo, letra: r.letra, projeto: nome }); }
      else { id = nid(); await setDoc(doc(fs, "faixas", id), { frente: fr, titulo: r.titulo, projeto: nome, artista: art, compositor: "", etapa: 1, direitos: 0, tipo: "Faixa de álbum", data: "", isrc: "", link: "", notas: "", letra: r.letra, temas: [], arquivos: [], videos: [], meta: { faixaNum: r.num, album: nome }, criado: Date.now(), fluxo: 2 }); }
      ids.push(id);
      const atualA = (S.faixas.find(x => x.id === id)?.arquivos || []), idxA = atualA.findIndex(x => !["capa", "canvas"].includes(x.tipo) && !x.de);
      if (r.file && idxA >= 0) { await trocaArquivo(id, idxA, r.file, $("albMsg")); }
      else if (r.file) { const a = await sobeArquivo(id, r.file, "master", p => msg("Enviando o áudio de " + r.titulo + "… " + Math.round(p * 100) + "%"));
        const atual = S.faixas.find(x => x.id === id)?.arquivos || []; await updateDoc(doc(fs, "faixas", id), { arquivos: [...atual, a] }); const fx = S.faixas.find(x => x.id === id); if (fx) { fx.arquivos = [...atual, a]; if (+fx.etapa === 0) await chegouArquivo(fx); }
        if (!/mp3|mpeg|aac|m4a/i.test(r.file.type + r.file.name)) { msg("Criando a versão leve de " + r.titulo + "…"); await geraLeve(id, r.file, a.path, $("albMsg")); } }
    }
    const capa = $("albCapa").files[0];
    if (capa) { msg("Enviando a capa…"); const a = await sobeArquivo(ids[0], capa, "capa");
      for (const id of ids) { const atual = (S.faixas.find(x => x.id === id)?.arquivos || []).filter(x => x.tipo !== "capa"); await updateDoc(doc(fs, "faixas", id), { arquivos: [...atual, a] }); } }
    await setDoc(doc(fs, "albuns", albSlug(nome)), { nome, recado: $("albRecado").value.trim(), data: $("albData").value, pitch: $("albPitch").value.trim(), em: Date.now() }, { merge: true });
    S.albuns = { ...(S.albuns || {}), [albSlug(nome)]: { ...albInfo(nome), nome, recado: $("albRecado").value.trim(), data: $("albData").value, pitch: $("albPitch").value.trim() } };
    for (const id of ids) await atualizaAprovs(id);
    logAuto("Álbum " + nome + " organizado no app (" + L.length + " músicas).");
    toast("Álbum salvo."); $("dadosSheet").classList.remove("open"); $("dadosSheet").innerHTML = ""; ALB = null;
  } catch (x) { b.disabled = false; err("Não deu certo: " + (x.code || x.message)); }
});
function aprovarAlbum(a) {
  const main = $("main"), fechada = a.status !== "enviado", F = a.faixas || [], R = { ...(a.respostas || {}) };
  let nomeGuard = ""; try { nomeGuard = localStorage.getItem("mqeNomeApv") || ""; } catch (x) {}
  const itens = [...F.map(t => ({ k: t.id || t.titulo, t })), ...((a.albumData || a.pitch) ? [{ k: "plano", t: null }] : [])];
  const respHTML = k => { const r = R[k]; if (!r) return ""; return `<div class="apv-r ${r.status}"><b>${r.status === "aprovado" ? "Aprovada" : "Ajustes pedidos"}</b>${r.texto ? `<span>${esc(r.texto)}</span>` : ""}</div>`; };
  const botoes = k => fechada ? respHTML(k) : `<div class="apv-box" data-k="${esc(k)}">${respHTML(k)}
    <div class="acts"><button type="button" class="btn pri" data-ok="${esc(k)}">${k === "plano" ? "Aprovar o plano" : "Aprovar esta música"}</button><button type="button" class="btn" data-aj="${esc(k)}">Pedir ajustes</button></div>
    <div class="apv-aj" hidden><textarea rows="3" placeholder="Quais são os ajustes?">${esc(R[k]?.status === "ajustes" ? R[k].texto || "" : "")}</textarea><div class="acts"><button type="button" class="btn pri" data-ajenv="${esc(k)}">Enviar os ajustes</button></div></div><p class="err" data-err="${esc(k)}"></p></div>`;
  const bloco = (t, i) => { const au = (t.audios || []).find(x => /^https:\/\//.test(x.url)), k = t.id || t.titulo;
    return `<section class="apv-s alb-f" data-i="${i}"><h2 class="frh">${t.num || i + 1}. ${esc(t.titulo)}</h2>
    ${au ? `<audio controls controlsList="nodownload" oncontextmenu="return false" preload="none" src="${esc(au.url)}" data-alb="${i}" style="width:100%"></audio>` : `<p class="dica">Áudio ainda não disponível.</p>`}
    ${(t.letra || "").trim() ? `<div class="alb-letra">${esc(t.letra)}</div>` : `<p class="dica">Letra ainda não cadastrada.</p>`}
    <details style="margin-top:8px"><summary>Créditos e dados</summary><div class="rel-l"><span>Intérprete</span><p>${esc(t.artista || "")}</p></div>${t.compositor ? `<div class="rel-l"><span>Compositor</span><p>${esc(t.compositor)}</p></div>` : ""}${t.isrc ? `<div class="rel-l"><span>ISRC</span><p>${esc(t.isrc)}</p></div>` : ""}${t.ficha ? `<div style="white-space:pre-wrap;line-height:1.6;margin-top:6px">${esc(t.ficha)}</div>` : ""}</details>
    ${botoes(k)}</section>`; };
  const resumo = () => { const M = itens.filter(x => x.k !== "plano"), tot = M.length, ap = M.filter(x => R[x.k]?.status === "aprovado").length, aj = M.filter(x => R[x.k]?.status === "ajustes").length, falta = tot - ap - aj, pc = tot ? Math.round(ap / tot * 100) : 0, pl = itens.find(x => x.k === "plano");
    return `<div class="apv-prog"><div class="apv-pc"><b>${pc}%</b> aprovado</div><div class="apv-bar"><div style="width:${pc}%"></div>${aj ? `<div class="aj" style="width:${tot ? aj / tot * 100 : 0}%"></div>` : ""}</div>
      <p><b>${ap} de ${tot}</b> ${tot === 1 ? "música aprovada" : "músicas aprovadas"}${aj ? ` · ${aj} com ajustes pedidos` : ""}${falta ? ` · ${falta === 1 ? "falta 1" : "faltam " + falta}` : ""}.</p>
      ${pl ? `<p>Plano de lançamento: ${R.plano ? (R.plano.status === "aprovado" ? "aprovado" : "ajustes pedidos") : "ainda sem resposta"}.</p>` : ""}
      ${!falta && (!pl || R.plano) ? `<p><b>Tudo respondido.</b> O selo já recebeu. Você ainda pode mudar uma resposta enquanto o link estiver aberto.</p>` : ""}</div>`; };
  main.innerHTML = `<div class="rel"><div class="rel-cab"><img src="logo.png" alt="Músicas que Evangelizam"><div><div class="rel-t">Aprovação do álbum</div><div>${esc(a.album || "")}</div></div></div>
  ${fechada ? `<div class="note" style="margin-top:14px"><b>Obrigada!</b> Este álbum já foi respondido${a.nomeResp ? " por " + esc(a.nomeResp) : ""}.</div>` : ""}
  ${(a.obs || "").trim() ? `<div class="note" style="margin-top:14px"><b>Observações do selo</b><p style="margin:4px 0 0;white-space:pre-wrap">${esc(a.obs)}</p></div>` : ""}
  ${a.capa && /^https:/.test(a.capa) ? `<img src="${esc(a.capa)}" alt="Capa" style="width:100%;max-width:320px;border-radius:12px;display:block;margin:14px auto 4px">` : ""}
  <p style="margin:14px 0">São ${F.length} músicas, uma embaixo da outra. Toque em <b>Ouvir o álbum inteiro</b> e elas tocam em sequência, com a letra de cada uma. Depois de cada música, aprove ou peça ajustes. Cada música é respondida separadamente.</p>
  ${fechada ? "" : `<div class="f"><label for="aNome">Seu nome</label><input id="aNome" autocomplete="name" value="${esc(a.nomeResp || nomeGuard)}"><p class="err" id="aErr"></p></div>`}
  <div class="acts" style="margin-bottom:8px"><button class="btn pri" id="albPlay">Ouvir o álbum inteiro</button></div>
  ${F.map(bloco).join("")}
  ${(a.albumData || a.pitch) ? `<section class="apv-s"><h2 class="frh">Plano de lançamento</h2>${a.albumData ? `<div class="rel-l"><span>Data</span><p>Lançamento do álbum previsto para ${fmt(a.albumData)}.</p></div>` : ""}${a.pitch ? `<div class="rel-l"><span>Texto de apresentação</span><p style="white-space:pre-wrap">${esc(a.pitch)}</p></div>` : ""}${botoes("plano")}</section>` : ""}
  <section class="apv-s"><h2 class="frh">Observações sobre o álbum</h2>
    ${fechada ? (R.geral?.texto ? `<p style="white-space:pre-wrap">${esc(R.geral.texto)}</p>` : `<p class="dica">Nenhuma observação geral.</p>`) : `<p class="dica" style="margin-top:0">Algo sobre o álbum como um todo: ordem das músicas, capa, nome, impressões gerais. É opcional.</p><textarea id="albGeral" rows="4">${esc(R.geral?.texto || "")}</textarea><div class="acts" style="margin-top:6px"><button type="button" class="btn pri" id="albGeralEnv">Enviar observação</button></div><p class="dica" id="albGeralMsg">${R.geral ? "Observação enviada." : ""}</p>`}</section>
  <div class="note" id="albResumo" style="margin-top:14px">${resumo()}</div>
  <div class="rel-pe">Selo Músicas que Evangelizam · TV Evangelizar</div></div>`;
  const aud = [...main.querySelectorAll("audio[data-alb]")];
  const toca = k => { const el = aud[k]; if (!el) return; aud.forEach(x => { if (x !== el) x.pause(); }); el.closest(".alb-f").scrollIntoView({ behavior: "smooth", block: "start" }); el.play().catch(() => {}); };
  aud.forEach((el, k) => { el.addEventListener("play", () => { aud.forEach(x => { if (x !== el) x.pause(); }); main.querySelectorAll(".alb-f").forEach(s => s.classList.toggle("tocando", s === el.closest(".alb-f"))); });
    el.addEventListener("ended", () => toca(k + 1)); });
  const boxDe = k => [...main.querySelectorAll(".apv-box")].find(b => b.dataset.k === k), errDe = k => boxDe(k)?.querySelector(".err");
  const responde = async (k, status, texto) => {
    const nome = ($("aNome")?.value || "").trim(), err = errDe(k);
    if (!nome) { $("aErr").textContent = "Escreva o seu nome antes de responder."; $("aNome").scrollIntoView({ behavior: "smooth", block: "center" }); $("aNome").focus(); return; }
    $("aErr").textContent = ""; try { localStorage.setItem("mqeNomeApv", nome); } catch (x) {}
    R[k] = { status, texto: (texto || "").slice(0, 2000), nome, em: Date.now() };
    try { await updateDoc(doc(fs, "aprovacoes", TOK), { respostas: R, nomeResp: nome }); }
    catch (x) { delete R[k]; if (err) err.textContent = "Não consegui enviar. Tente de novo em instantes."; return; }
    if (k === "geral") return;
    const box = boxDe(k); if (box) { box.querySelector(".apv-r")?.remove(); box.insertAdjacentHTML("afterbegin", respHTML(k)); box.querySelector(".apv-aj").hidden = true; }
    $("albResumo").innerHTML = resumo();
  };
  main.addEventListener("click", e => {
    if (e.target.id === "albPlay") { toca(0); return; }
    if (e.target.id === "albGeralEnv") { const txt = $("albGeral").value.trim(); if (!txt) { $("albGeralMsg").textContent = "Escreva a observação antes de enviar."; return; }
      responde("geral", "obs", txt).then(() => { if (R.geral) $("albGeralMsg").textContent = "Observação enviada. Se quiser, pode editar e enviar de novo."; }); return; }
    const ok = e.target.closest("[data-ok]"); if (ok) return responde(ok.dataset.ok, "aprovado", "");
    const aj = e.target.closest("[data-aj]"); if (aj) { const box = aj.closest(".apv-box"), w = box.querySelector(".apv-aj"); w.hidden = false; w.querySelector("textarea").focus(); return; }
    const env = e.target.closest("[data-ajenv]"); if (env) { const k = env.dataset.ajenv, txt = env.closest(".apv-aj").querySelector("textarea").value.trim();
      if (!txt) { errDe(k).textContent = "Escreva quais são os ajustes."; return; } return responde(k, "ajustes", txt); }
  });
}
if (TOK) modoAprovar();
if (TOKD) modoDados();


// ---------- Vídeos: clipes, ao vivo, sessões, cortes e Canvas (só links, nada de arquivo pesado no app) ----------
const VTIPOS = ["Clipe oficial", "Ao vivo / programa de TV", "Sessão de estúdio", "Lyric video", "Corte para redes", "Canvas (Spotify)"];
let fVideos = [];
function ytId(u) { const m = String(u || "").match(/(?:youtu\.be\/|v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/); return m ? m[1] : ""; }
function renderVid() {
  const el = $("fVid"); if (!el) return; const ro = S.canEdit ? "" : "disabled";
  el.innerHTML = fVideos.map((v, i) => `<div class="au"><div class="two">
    <div class="f"><label for="vt${i}">Tipo</label><select id="vt${i}" data-v="tipo" data-i="${i}" ${ro}>${VTIPOS.map(t => `<option${(v.tipo || VTIPOS[0]) === t ? " selected" : ""}>${t}</option>`).join("")}</select></div>
    <div class="f"><label for="vy${i}">Link do YouTube</label><input id="vy${i}" type="url" data-v="yt" data-i="${i}" value="${esc(v.yt || "")}" placeholder="https://youtu.be/…" ${ro}></div></div>
    <div class="f"><label for="vo${i}">Onde está o arquivo original</label><input id="vo${i}" data-v="onde" data-i="${i}" value="${esc(v.onde || "")}" placeholder="Link do Drive ou servidor da TV, pasta…" ${ro}></div>
    <div class="vck"><label class="chk"><input type="checkbox" data-v="pub" data-i="${i}" ${v.pub ? "checked" : ""} ${ro}> Público no YouTube</label><label class="chk"><input type="checkbox" data-v="cid" data-i="${i}" ${v.cid ? "checked" : ""} ${ro}> Content ID (ONErpm)</label><label class="chk"><input type="checkbox" data-v="spot" data-i="${i}" ${v.spot ? "checked" : ""} ${ro}> No Spotify</label></div>
    ${ytId(v.yt) ? `<div class="yt"><iframe src="https://www.youtube-nocookie.com/embed/${ytId(v.yt)}" title="Vídeo" allow="encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>` : ""}
    ${S.canEdit ? `<div class="acts"><button type="button" class="btn" data-vrm="${i}" style="color:#b0263b">Tirar este vídeo</button></div>` : ""}</div>`).join("") +
    (S.canEdit ? `<button type="button" class="btn" id="vAdd">Adicionar vídeo</button>` : fVideos.length ? "" : `<p style="color:var(--mut);margin:0;font-size:14px">Nenhum vídeo registrado.</p>`);
}
document.addEventListener("input", e => { const i = e.target.dataset?.i, k = e.target.dataset?.v; if (i === undefined || !k || !fVideos[+i] || e.target.type === "checkbox") return; fVideos[+i][k] = e.target.value; });
document.addEventListener("change", e => {
  const i = e.target.dataset?.i, k = e.target.dataset?.v; if (i === undefined || !k || !fVideos[+i]) return;
  fVideos[+i][k] = e.target.type === "checkbox" ? e.target.checked : e.target.value;
  if (k === "yt" || k === "tipo") renderVid();
});
document.addEventListener("click", e => {
  if (e.target.id === "vAdd" && S.canEdit) { fVideos.push({ tipo: VTIPOS[0], yt: "", onde: "", pub: false, cid: false, spot: false }); renderVid(); $("vy" + (fVideos.length - 1))?.focus(); }
  const r = e.target.closest("[data-vrm]"); if (r && S.canEdit) { fVideos.splice(+r.dataset.vrm, 1); renderVid(); }
  const fl = e.target.closest("[data-vf]"); if (fl) { S.vf = fl.dataset.vf; render(); }
});
const VFILTROS = { todos: "Todos", semyt: "Fora do YouTube", semcid: "Sem Content ID", semspot: "Fora do Spotify", semvideo: "Faixas lançadas sem vídeo" };
function videos() {
  const V = S.faixas.flatMap(f => (f.videos || []).map(v => ({ ...v, f })));
  const n = { total: V.length, yt: V.filter(v => v.pub).length, cid: V.filter(v => v.cid).length, spot: V.filter(v => v.spot).length };
  const semVideo = S.faixas.filter(f => +f.etapa === E_LANC && !(f.videos || []).length);
  const vf = S.vf || "todos";
  const L = vf === "semyt" ? V.filter(v => !v.pub) : vf === "semcid" ? V.filter(v => !v.cid && v.tipo !== "Canvas (Spotify)") : vf === "semspot" ? V.filter(v => !v.spot) : V;
  return `<div class="rel-kpi"><div><b>${n.total}</b><span>vídeos registrados</span></div><div><b>${n.yt}</b><span>públicos no YouTube</span></div><div><b>${n.cid}</b><span>com Content ID</span></div><div><b>${n.spot}</b><span>no Spotify</span></div></div>
  <div class="tm" style="margin-bottom:10px">${Object.entries(VFILTROS).map(([k, t]) => `<button type="button" data-vf="${k}" class="${vf === k ? "on" : ""}">${t}${k === "semvideo" ? " (" + semVideo.length + ")" : ""}</button>`).join("")}</div>
  <p style="color:var(--mut);margin:0 0 8px">Os vídeos entram pela faixa: abra a faixa e use Adicionar vídeo. Os arquivos ficam onde estão (Drive ou servidor da TV); aqui guardamos o link e o andamento.</p>` +
  (vf === "semvideo" ? (semVideo.map(f => `<button class="it" data-id="${esc(f.id)}"><div><div class="t">${esc(f.titulo)}</div><div class="m">${esc(f.artista || "")}</div></div></button>`).join("") || `<p class="empty">Todas as faixas lançadas têm vídeo registrado.</p>`) :
  (L.map(v => `<button class="it" data-id="${esc(v.f.id)}"><div><div class="t">${esc(v.f.titulo)}</div><div class="m">${esc([v.tipo, v.f.artista].filter(Boolean).join(" · "))}</div><div class="tg">${esc([v.pub ? "YouTube" : v.yt ? "YouTube não listado" : "Não publicado", v.cid ? "Content ID" : "", v.spot ? "Spotify" : ""].filter(Boolean).join(" · "))}</div></div></button>`).join("") || `<p class="empty">Nenhum vídeo ${vf === "todos" ? "registrado ainda" : "nesse filtro"}.</p>`));
}

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-apagast]"); if (!b || !S.canEdit) return;
  const todos = b.dataset.apagast === "*";
  if (b.dataset.arm !== "1") { b.dataset.arm = "1"; b.textContent = todos ? "Apagar tudo mesmo?" : "Apagar " + mesNome(b.dataset.apagast) + "?"; return; }
  const meses = todos ? S.streams.map(x => x.mes) : [b.dataset.apagast];
  try {
    for (const mes of meses) { await deleteDoc(doc(fs, "streams", mes)); await deleteDoc(doc(fs, "nums", "onerpm-" + mes)).catch(() => {}); }
    if (todos) for (const d of S.diario.filter(x => x.tipo === "auto" && /^Relatório da ONErpm importado/.test(x.texto || ""))) await deleteDoc(doc(fs, "diario", d.id)).catch(() => {});
    if (todos) for (const fx of S.faixas.filter(x => x.origem === "onerpm" && !(x.letra || "").trim() && !(x.temas || []).length && !(x.arquivos || []).length && !(x.videos || []).length)) { await deleteDoc(doc(fs, "faixas", fx.id)).catch(() => {}); await deleteDoc(doc(fs, "vitrine", fx.id)).catch(() => {}); }
    S.mesSt = null;
    toast(todos ? "Todos os relatórios da ONErpm foram apagados." : mesNome(meses[0]) + " apagado.");
  } catch (x) { toast("Não deu certo: " + (x.code || x.message)); }
});

document.addEventListener("click", e => { if (e.target.id === "verTodasSt") { S.verTodasSt = !S.verTodasSt; render(); } });

// Depois da importação: cada faixa do relatório que ainda não está no app entra no Catálogo (como lançada)
function separaCreditos(txt) {
  const per = [], wri = [], outros = [];
  String(txt || "").split(/\s*,\s*/).forEach(p => {
    const m = p.match(/^(.*?)\s*\(([^)]+)\)\s*$/); const nome = (m ? m[1] : p).trim(), papel = (m ? m[2] : "performer").trim().toLowerCase();
    if (!nome) return;
    if (/writer|composer|compositor|lyricist|autor/.test(papel)) wri.push(nome);
    else if (/performer|primary|main|featuring|interprete/.test(papel)) { if (norm(nome) !== "musicas que evangelizam") per.push(nome); }
    else outros.push(nome + " (" + ({ musician: "músico", producer: "produção", mixer: "mixagem", "mastering engineer": "masterização", engineer: "técnico", arranger: "arranjo" }[papel] || papel) + ")");
  });
  const uniq = a => [...new Set(a)];
  return { artista: uniq(per).join(", "), compositor: uniq(wri).join(", "), ficha: uniq(outros).join("\n") };
}
async function catalogoDoRelatorio(meses, arquivo) {
  const vistas = new Map();
  for (const M of meses) for (const x of Object.values(M.faixas || {})) { const k = x.isrc || chave(x.titulo); if (k && !vistas.has(k)) vistas.set(k, x); }
  let n = 0;
  for (const x of vistas.values()) {
    const ex = S.faixas.find(f => (x.isrc && f.isrc === x.isrc) || chave(f.titulo) === chave(x.titulo));
    const c = separaCreditos(x.artista);
    if (ex) { const up = {}; if (x.isrc && !ex.isrc) up.isrc = x.isrc; if (c.artista && !ex.artista) up.artista = c.artista; if (c.compositor && !ex.compositor) up.compositor = c.compositor; if (c.ficha && !ex.ficha) up.ficha = c.ficha;
      if (Object.keys(up).length) { await updateDoc(doc(fs, "faixas", ex.id), up).catch(() => {}); pubVitrine(ex.id, { ...ex, ...up }); } continue; }
    const data = { titulo: x.titulo || x.isrc, artista: c.artista, compositor: c.compositor, isrc: x.isrc || "", etapa: E_LANC, direitos: 2, frente: "", projeto: "Catálogo lançado",
      tipo: "A confirmar", data: "", link: "", drive: "", letra: "", temas: [], arquivos: [], videos: [], ficha: c.ficha, plays: null, playsData: "", vitrine: false,
      notas: "Entrou pelo relatório da ONErpm (" + arquivo + "). Completar data de lançamento, letra e temas.", origem: "onerpm", criado: Date.now() };
    const id = nid(); await setDoc(doc(fs, "faixas", id), data); pubVitrine(id, data); n++;
  }
  if (n) logAuto(n + (n === 1 ? " faixa entrou" : " faixas entraram") + " no Catálogo pelo relatório da ONErpm.");
  return n;
}

document.addEventListener("click", async e => {
  if (e.target.id !== "catSt" || !S.canEdit) return; e.target.disabled = true; e.target.textContent = "Conferindo…";
  try { const n = await catalogoDoRelatorio(S.streams, "relatórios importados"); toast(n ? n + (n === 1 ? " faixa nova entrou" : " faixas novas entraram") + " no Catálogo." : "Todas as faixas dos relatórios já estão no Catálogo."); }
  catch (x) { toast("Não deu certo: " + (x.code || x.message)); }
  e.target.disabled = false; e.target.textContent = "Levar as faixas dos relatórios para o Catálogo";
});
const VERSAO = "22/12 23h00";

function quando(ms) { const d = new Date(ms); return fmt(isoD(d)) + " às " + String(d.getHours()).padStart(2, "0") + "h" + String(d.getMinutes()).padStart(2, "0"); }

// Números ligados ao Catálogo: tocar numa faixa do relatório abre a faixa
document.addEventListener("click", e => {
  const b = e.target.closest(".stl"); if (!b) return;
  const isrc = b.dataset.st, t = chave(b.dataset.stt);
  const base = S.parceiro ? S.vitrine : S.faixas;
  const f = base.find(x => (isrc && x.isrc === isrc)) || base.find(x => chave(x.titulo) === t);
  if (!f) { toast("Essa faixa ainda não está no Catálogo. Toque em Levar as faixas dos relatórios para o Catálogo."); return; }
  if (S.parceiro) openVer(f.id); else openSheet(f);
});

document.addEventListener("change", e => { if (e.target.id === "platSt") { S.platSt = e.target.value; render(); } });
document.addEventListener("click", e => { const b = e.target.closest("[data-platst]"); if (b) { S.platSt = S.platSt === b.dataset.platst ? "" : b.dataset.platst; render(); document.getElementById("platSt")?.scrollIntoView({ block: "center", behavior: "smooth" }); } });

// Baixar o áudio (só quem edita): tenta salvar direto; se o navegador não deixar, abre o arquivo numa aba nova
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-baixar]"); if (!b || !S.canEdit || !editId) return;
  const a = (S.faixas.find(x => x.id === editId)?.arquivos || [])[+b.dataset.baixar]; if (!a || !/^https:\/\//.test(a.url)) return;
  const txt = b.textContent; b.textContent = "Baixando…";
  try {
    const r = await baixaArq(a.url); if (!r.ok) throw 0;
    const url = URL.createObjectURL(await r.blob()); const l = document.createElement("a"); l.href = url; l.download = a.nome || "audio"; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (x) { window.open(a.url, "_blank", "noopener"); }
  b.textContent = txt;
});

// Resumo do que o app registrou na semana, em poucas frases (no lugar da lista de cada movimento)
function resumoAuto(L) {
  const T = L.map(x => x.texto || ""), r = [];
  const conta = re => T.filter(t => re.test(t));
  const plural = (n, um, varios) => n + " " + (n === 1 ? um : varios);
  const lista = (arr, max = 4) => arr.slice(0, max).join(", ") + (arr.length > max ? " e outras" : "");
  const nomes = (arr, re) => [...new Set(arr.map(t => (t.match(re) || [])[1]).filter(Boolean))];
  const nov = conta(/^Nova faixa: /), catalogo = T.map(t => +(t.match(/^(\d+) faixas? entr/) || [])[1] || 0).reduce((a, b) => a + b, 0);
  if (nov.length) r.push(plural(nov.length, "faixa nova foi cadastrada", "faixas novas foram cadastradas") + ": " + lista(nomes(nov, /^Nova faixa: (.*?)(?: \(|$)/)) + ".");
  if (catalogo) r.push(plural(catalogo, "faixa entrou", "faixas entraram") + " no Catálogo pelo relatório da ONErpm.");
  const et = conta(/ passou para /);
  if (et.length) { const lanc = nomes(et, /^(.*) passou para Lançad[ao]/); r.push(plural(et.length, "faixa avançou", "faixas avançaram") + " de etapa" + (lanc.length ? ", e " + plural(lanc.length, "foi lançada", "foram lançadas") + ": " + lista(lanc) : "") + "."); }
  const dir = conta(/: direitos agora /); if (dir.length) r.push("Andamento nos direitos de " + plural(dir.length, "faixa", "faixas") + ".");
  const au = conta(/^Áudio enviado/); if (au.length) r.push(plural(au.length, "áudio foi enviado", "áudios foram enviados") + " para o app.");
  const vid = conta(/^Vídeo registrado/); if (vid.length) r.push(plural(vid.length, "vídeo foi registrado", "vídeos foram registrados") + " no acervo.");
  const env = conta(/^Enviada ao artista/); if (env.length) r.push(plural(env.length, "faixa foi enviada", "faixas foram enviadas") + " aos artistas para aprovação.");
  const apr = conta(/ aprovou /), aj = conta(/ pediu ajustes /);
  if (apr.length || aj.length) r.push([apr.length ? plural(apr.length, "aprovação recebida", "aprovações recebidas") : "", aj.length ? plural(aj.length, "pedido de ajuste", "pedidos de ajuste") : ""].filter(Boolean).join(" e ") + " dos artistas.");
  const pc = conta(/^Pendência concluída/); if (pc.length) r.push(plural(pc.length, "pendência concluída", "pendências concluídas") + ".");
  if (conta(/^Número registrado|^Números atualizados/).length) r.push("Números de Spotify, Instagram e YouTube atualizados.");
  if (conta(/^Relatório da ONErpm importado/).length) r.push("Relatório de streams da ONErpm importado.");
  const ac = conta(/^Acesso liberado/); if (ac.length) r.push(plural(ac.length, "pessoa ganhou", "pessoas ganharam") + " acesso ao app.");
  return r;
}
// Mais ouvidas nas plataformas de música, somando todos os relatórios importados
function maisOuvidas(n) {
  const T = {};
  for (const m of S.streams) for (const [k, f] of Object.entries(m.faixas || {})) { const F = T[k] ??= { titulo: f.titulo, art: separaCreditos(f.artista).artista, qtd: 0, sp: 0 }; F.qtd += f.qtd || 0; F.sp += (f.lojas || {}).Spotify || 0; }
  return Object.values(T).filter(f => f.qtd > 0).sort((a, b) => b.qtd - a.qtd).slice(0, n);
}


// ---------- Organizar o texto falado com o Gemini (Firebase AI Logic) ----------
let aiModel = null, textoAntes = "";
async function modeloIA() {
  if (aiModel) return aiModel;
  if (!appCheckSiteKey) throw new Error("A organização de texto ainda não foi ativada no Firebase. Avise a Janaine.");
  // App separado, na versão nova do Firebase, só para a IA: o resto do app continua na versão que já funciona
  const V = "https://www.gstatic.com/firebasejs/12.19.0/";
  const [{ initializeApp: iniApp }, { initializeAppCheck, ReCaptchaEnterpriseProvider }, { getAI, getGenerativeModel, GoogleAIBackend }] = await Promise.all([
    import(V + "firebase-app.js"), import(V + "firebase-app-check.js"), import(V + "firebase-ai.js")]);
  const fbIA = iniApp(firebaseConfig, "ia");
  initializeAppCheck(fbIA, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  const ai = getAI(fbIA, { backend: new GoogleAIBackend() });
  const nomes = [...new Set(S.faixas.flatMap(f => [f.artista, f.titulo, f.projeto]).filter(Boolean))].slice(0, 150).join("; ");
  aiModel = getGenerativeModel(ai, { model: "gemini-3.5-flash-lite", systemInstruction:
    "Você organiza anotações faladas (ditadas e transcritas automaticamente) da diretora artística do selo musical católico Músicas que Evangelizam, da TV Evangelizar. " +
    "Devolva o mesmo conteúdo em português do Brasil, bem escrito: pontuação, letras maiúsculas, frases curtas e parágrafos curtos; use itens com hífen quando ela listar várias coisas. " +
    "Corrija só erros óbvios de transcrição, principalmente de nomes próprios. Mantenha a primeira pessoa, o tom dela e todas as informações. Não invente, não resuma, não acrescente comentários, títulos ou conclusões. Não use travessões. " +
    "Responda apenas com o texto organizado. Nomes que podem aparecer: ONErpm, Spotify, Padre Reginaldo Manzotti, Danilo Dyba, TV Evangelizar, Evangelizar Play, VEM; " + nomes });
  return aiModel;
}
document.addEventListener("click", async e => {
  if (e.target.id === "dDesf") { $("dTexto").value = textoAntes; e.target.hidden = true; $("dMsg").textContent = "Texto original de volta."; return; }
  if (e.target.id !== "dOrg" || !S.canEdit) return;
  const T = $("dTexto"), txt = T.value.trim(); if (!txt) { $("dMsg").textContent = "Fale ou escreva alguma coisa antes."; return; }
  if (rec) rec.stop();
  const b = e.target; b.disabled = true; b.textContent = "Organizando…";
  try {
    const m = await modeloIA();
    const r = await m.generateContent(txt);
    const out = (r.response.text() || "").trim();
    if (out) { textoAntes = T.value; T.value = out; $("dDesf").hidden = false; $("dMsg").textContent = "Confira o texto. Se não gostar, toque em Desfazer. Depois toque em Salvar no diário."; }
  } catch (x) { $("dMsg").textContent = "Não consegui organizar: " + (x.message || x); }
  b.disabled = false; b.textContent = "Organizar texto";
});


// ---------- Pedido de dados ao produtor: link sem login para preencher os dados da faixa e mandar a master ----------
const CAMPOS = [
  ["titulo", "Título da música", 0, 1], ["versao", "Versão, se houver (ao vivo, acústica, remix…)", 0], ["interprete", "Intérprete principal", 0, 1],
  ["participacao", "Participações especiais (feat.)", 0], ["compositores", "Compositores: nome completo, um por linha (com a divisão em % se houver)", 1, 1],
  ["editora", "Editora das composições, se houver", 0], ["produtor", "Produção musical", 0, 1], ["arranjo", "Arranjo", 0],
  ["musicos", "Músicos: instrumento e nome, um por linha (ex.: Piano: Fulano de Tal)", 1, 1], ["gravacao", "Engenharia de gravação", 0], ["mixagem", "Mixagem", 0],
  ["master", "Masterização", 0], ["estudio", "Estúdio e cidade da gravação", 0], ["ano", "Ano da gravação", 0], ["idioma", "Idioma da letra", 0],
  ["isrc", "ISRC, se já tiver", 0], ["dataLanc", "Data de lançamento do single", 0], ["album", "Álbum", 0], ["letra", "Letra completa", 1],
  ["pitch", "Pitching: conte a história da música, como nasceu, o que ela diz e para quem ela fala (vai para as playlists editoriais)", 1], ["videos", "Links dos vídeos: clipe, lyric video, ao vivo, bastidores. Um por linha, com o que é antes (ex.: Clipe: https://youtu.be/...)", 1], ["obs", "Observações", 1]];
const pedDe = id => S.pedidos.filter(p => p.faixa === id).sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
const linkPed = t => location.origin + location.pathname + "?dados=" + t;
const msgPed = p => `Olá! Para o lançamento de "${p.titulo}" pelo selo Músicas que Evangelizam, preciso dos dados da faixa: compositores, músicos, ficha técnica, letra e os links dos vídeos. Por favor, preencha aqui e, se puder, envie a master, a capa e o Canvas pelo mesmo link:\n${linkPed(p.id)}`;
function fichaDe(r) {
  const L = [["Produção musical", r.produtor], ["Arranjo", r.arranjo], ["Gravação", r.gravacao], ["Mixagem", r.mixagem], ["Masterização", r.master], ["Estúdio", r.estudio], ["Ano da gravação", r.ano]].filter(x => (x[1] || "").trim()).map(([k, v]) => k + ": " + v.trim());
  return [(r.musicos || "").trim() ? "Músicos:\n" + r.musicos.trim() : "", L.join("\n")].filter(Boolean).join("\n");
}
// o que já se sabe da faixa, para preencher o formulário (meu ou do produtor)
function preDaFaixa(f) {
  const m = f.meta || {}, art = (f.artista || "").split(/\s+feat\.?\s+/i);
  return { titulo: f.titulo || "", interprete: art[0] || "", ...(art[1] ? { participacao: art[1], partTipo: "feat" } : {}), compositores: (f.compositor || "").split(/\s*,\s*/).filter(Boolean).join("\n"),
    letra: f.letra || "", isrc: f.isrc || "", idioma: "Português", pitch: f.pitch || "", dataLanc: f.data || "", ...(f.projeto ? { album: f.projeto, albumSit: "depois" } : {}),
    videos: (f.videos || []).map(v => (v.tipo ? v.tipo + ": " : "") + (v.yt || v.onde || "")).filter(x => /https:/.test(x)).join("\n"), ...m };
}
async function novoPedido(f) {
  const tok = novoToken();
  const pre = preDaFaixa(f);
  const p = { faixa: f.id, titulo: f.titulo || "", pre, status: "enviado", arquivos: [], criadoEm: Date.now(), criadoPor: (auth.currentUser?.email || "").toLowerCase(), visto: false, logado: false, aplicado: false };
  await setDoc(doc(fs, "pedidos", tok), p);
  logAuto("Dados pedidos ao produtor: " + p.titulo + ".");
  let copiou = false; try { await navigator.clipboard.writeText(msgPed({ ...p, id: tok })); copiou = true; } catch (x) {}
  return { tok, copiou };
}
function renderPed(f) {
  const el = $("ped"); if (!el) return;
  if (!f) { el.innerHTML = S.canEdit ? `<p style="color:var(--mut);margin:0;font-size:14px">Salve a faixa primeiro para pedir os dados ao produtor.</p>` : ""; return; }
  const L = pedDe(f.id);
  el.innerHTML = L.map(p => { const r = p.resposta || {};
    return `<div class="au"><div class="h"><b>${p.status === "respondido" ? (p.aplicado ? "Dados aplicados na faixa" : "Produtor respondeu") : "Aguardando o produtor"}</b><span style="color:var(--mut)">pedido em ${fmt(isoD(new Date(p.criadoEm || Date.now())))}</span></div>
    ${p.status === "respondido" ? `<p style="margin:6px 0 0">${esc(r.nomeResp || "")}${p.respondidoEm ? " em " + fmt(isoD(new Date(p.respondidoEm))) : ""}${(p.arquivos || []).length ? " · enviou " + (p.arquivos.length === 1 ? "1 arquivo" : p.arquivos.length + " arquivos") + " (" + [["master", "áudio"], ["capa", "capa"], ["canvas", "Canvas"]].map(([t, n]) => { const q = p.arquivos.filter(a => (a.tipo || "master") === t).length; return q ? q + " " + n + (q > 1 && t !== "canvas" ? "s" : "") : ""; }).filter(Boolean).join(", ") + ")" : ""}</p>
      <details style="margin-top:6px"><summary style="cursor:pointer;color:var(--mid);font-weight:600">Ver o que foi preenchido</summary>${CAMPOS.filter(([k]) => (r[k] || "").trim()).map(([k, t]) => `<div class="rel-l"><span>${esc(t.split(/[:(,]/)[0])}</span><p>${esc(r[k])}</p></div>`).join("")}</details>
      ${S.canEdit ? `<div class="acts"><button type="button" class="btn${p.aplicado ? "" : " pri"}" data-pedapl="${esc(p.id)}">${p.aplicado ? "Aplicar de novo" : "Aplicar na faixa"}</button></div>` : ""}` :
    `<div class="up" style="margin-top:6px"><button type="button" class="btn" data-pedcopia="${esc(p.id)}">Copiar mensagem com o link</button></div>`}</div>`; }).join("") +
    (S.canEdit ? `<div class="up"><button type="button" class="btn pri" id="dadosEu">Preencher os dados</button><button type="button" class="btn" id="pedEnviar">Pedir dados ao produtor</button><button type="button" class="btn" id="oneLista">Copiar dado por dado para a ONErpm</button><button type="button" class="btn" id="oneCopia">Copiar tudo de uma vez</button><button type="button" class="btn" data-zip="faixa">Baixar tudo (zip)</button>${(S.faixas.find(x => x.id === editId) || {}).projeto ? `<button type="button" class="btn" data-zip="album">Baixar o álbum inteiro (zip)</button>` : ""}<span id="pedMsg" style="color:var(--mut);font-size:14px"></span></div><div id="oneBox" hidden></div>` : "");
}
function vidsDe(txt, arqs, velhos = []) {
  const tipoDe = t => /lyric/i.test(t) ? "Lyric video" : /vivo|tv|programa/i.test(t) ? "Ao vivo / programa de TV" : /est[uú]dio|session|sess/i.test(t) ? "Sessão de estúdio" : /corte|reels?|redes|tiktok|short/i.test(t) ? "Corte para redes" : /canvas/i.test(t) ? "Canvas (Spotify)" : "Clipe oficial";
  const V = velhos.slice(), tem = u => V.some(v => v.yt === u || v.onde === u);
  for (const l of String(txt || "").split(/\n+/)) { const m = l.match(/https:\/\/\S+/); if (!m || tem(m[0])) continue; const rot = l.replace(m[0], "");
    V.push({ tipo: tipoDe(rot + " " + m[0]), yt: /youtu\.?be/.test(m[0]) ? m[0] : "", onde: /youtu\.?be/.test(m[0]) ? "" : m[0], pub: false, cid: false, spot: false }); }
  for (const a of arqs.filter(a => a.tipo === "canvas")) if (!V.some(v => v.tipo === "Canvas (Spotify)" && v.onde === "Arquivo no app: " + a.nome)) V.push({ tipo: "Canvas (Spotify)", yt: "", onde: "Arquivo no app: " + a.nome, pub: false, cid: false, spot: true });
  return V;
}
async function aplicaAlbum(p) {
  const r = p.resposta || {}, base = { ...r }; delete base.faixas; delete base.nomeResp;
  let n = 0;
  for (const [i, t] of (r.faixas || []).entries()) {
    if (!(t.titulo || "").trim()) continue;
    const meta = { ...base, ...Object.fromEntries(Object.entries(t).filter(([, v]) => (v || "").toString().trim())), album: r.album, albumSit: r.envio === "parte" ? "depois" : "ja", faixaNum: t.faixaNum || String(i + 1), musicos: [r.musicos, t.musicosExtra].filter(Boolean).join("\n") };
    if (!t.pitch) delete meta.pitch;
    const ex = S.faixas.find(f => chave(f.titulo) === chave(t.titulo) && (!f.projeto || norm(f.projeto) === norm(r.album))) || S.faixas.find(f => chave(f.titulo) === chave(t.titulo));
    const daFaixa = a => t.uid && a.uid ? a.uid === t.uid : a.faixaN === i + 1;
    const capaSgl = (p.arquivos || []).filter(a => a.tipo === "capa" && daFaixa(a)), capaAlb = (p.arquivos || []).filter(a => a.tipo === "capa" && !a.faixaN);
    const arqs = [...(p.arquivos || []).filter(a => a.tipo !== "capa" && daFaixa(a)), ...(capaSgl.length ? capaSgl : capaAlb)].map(a => ({ nome: a.nome, tipo: ["capa", "canvas"].includes(a.tipo) ? a.tipo : "master", path: a.path, url: a.url, tam: a.tam || 0 }));
    const data = (t.single === "sim" && t.dataLanc) ? t.dataLanc : (r.albumData || "");
    const up = { meta, titulo: t.titulo.trim(), projeto: r.album, artista: (r.interprete || "") + ((t.participacao || "").trim() ? (t.partTipo === "collab" ? ", " : " feat. ") + t.participacao.trim() : ""),
      compositor: (t.compositores || "").split(/\n+/).map(x => x.trim()).filter(Boolean).join(", "), ficha: fichaDe(meta), pitch: t.pitch || "", ...(data ? { data } : {}) };
    if ((t.letra || "").trim()) up.letra = t.letra.trim(); if ((t.isrc || "").trim()) up.isrc = t.isrc.toUpperCase().replace(/[^A-Z0-9]/g, "");
    up.videos = vidsDe(t.videos, arqs, ex ? ex.videos || [] : []);
    if (ex) { const novos = arqs.filter(a => !(ex.arquivos || []).some(x => x.url === a.url)); if (novos.length) up.arquivos = [...(ex.arquivos || []), ...novos]; await updateDoc(doc(fs, "faixas", ex.id), up); pubVitrine(ex.id, { ...ex, ...up }); }
    else { const id = nid(), f = { frente: S.fr || "", tipo: t.single === "sim" ? "Single" : "Faixa de álbum", etapa: 5, direitos: 0, data: "", notas: "Faixa do álbum " + r.album + ".", temas: [], videos: [], link: "", drive: "", vitrine: false, plays: null, playsData: "", criado: Date.now(), letra: "", isrc: "", arquivos: arqs, ...up };
      await setDoc(doc(fs, "faixas", id), f); }
    n++;
  }
  await updateDoc(doc(fs, "pedidos", p.id), { aplicado: true, visto: true });
  logAuto("Dados do álbum " + r.album + " aplicados: " + n + (n === 1 ? " música" : " músicas") + ".");
  toast(n + (n === 1 ? " música do álbum foi para as faixas." : " músicas do álbum foram para as faixas."));
}
async function aplicaPedido(p) {
  if (p.tipo === "album") return aplicaAlbum(p);
  const f = S.faixas.find(x => x.id === p.faixa); if (!f) return toast("A faixa deste pedido não existe mais.");
  const r = p.resposta || {}, up = { meta: r };
  if ((r.titulo || "").trim()) up.titulo = r.titulo.trim();
  if ((r.interprete || "").trim()) up.artista = r.interprete.trim() + ((r.participacao || "").trim() ? (r.partTipo === "collab" ? ", " : " feat. ") + r.participacao.trim() : "");
  if ((r.compositores || "").trim()) up.compositor = r.compositores.trim().split(/\n+/).map(x => x.trim()).filter(Boolean).join(", ");
  if ((r.letra || "").trim()) up.letra = r.letra.trim();
  if ((r.isrc || "").trim()) up.isrc = r.isrc.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fi = fichaDe(r); if (fi) up.ficha = fi;
  if ((r.pitch || "").trim()) up.pitch = r.pitch.trim();
  if ((r.album || "").trim() && !f.projeto) up.projeto = r.album.trim();
  if (r.dataLanc) up.data = r.dataLanc;
  const novos = (p.arquivos || []).filter(a => !(f.arquivos || []).some(x => x.url === a.url));
  if (novos.length) up.arquivos = [...(f.arquivos || []), ...novos.map(a => ({ nome: a.nome, tipo: ["capa", "canvas"].includes(a.tipo) ? a.tipo : "master", path: a.path, url: a.url, tam: a.tam || 0 }))];
  up.videos = vidsDe(r.videos, p.arquivos || [], f.videos || []);
  await updateDoc(doc(fs, "faixas", f.id), up);
  if (p.id) await updateDoc(doc(fs, "pedidos", p.id), { aplicado: true, visto: true });
  pubVitrine(f.id, { ...f, ...up });
  logAuto((p.id ? "Dados do produtor aplicados na faixa " : "Dados da faixa preenchidos: ") + (up.titulo || f.titulo) + ".");
  toast(p.id ? "Dados aplicados na faixa." : "Dados salvos na faixa."); const nf2 = S.faixas.find(x => x.id === f.id); if (nf2 && editId === f.id) openSheet({ ...nf2, ...up });
}
function camposONErpm(f) {
  const r = f.meta || {};
  return [["Título", f.titulo + (r.versao ? " (" + r.versao + ")" : "")], ["Intérprete principal", r.interprete || f.artista], [r.partTipo === "collab" ? "Outro artista principal (collab)" : "Participação especial (feat.)", r.participacao], ["Gravadora", "Associação Evangelizar"],
    ["Álbum ou EP", r.album ? r.album + (r.faixaNum ? " (faixa " + r.faixaNum + ")" : "") + (r.albumSit === "depois" ? ", sai depois" : "") : ""], ["Data do álbum", r.albumData ? fmt(r.albumData) : ""], ["Faixa oculta", r.oculta === "sim" ? "Sim" : ""], ["Sai como single antes do álbum", r.single === "sim" ? "Sim" : ""],
    ["Compositores", (r.compositores || f.compositor || "").split(/\n+/).map(x => x.trim()).filter(Boolean).join(", ")], ["Editora", r.editora], ["ISRC", f.isrc], ["Data de lançamento", f.data ? fmt(f.data) : ""], ["Idioma", r.idioma],
    ["Ano de gravação", r.ano], ["Produção musical", r.produtor], ["Arranjo", r.arranjo], ["Gravação", r.gravacao], ["Mixagem", r.mixagem], ["Masterização", r.master], ["Estúdio", r.estudio],
    ["Músicos", (r.musicos || "").trim()], ["Letra", (f.letra || "").trim()], ["Pitching", (f.pitch || r.pitch || "").trim()]].filter(x => (x[1] || "").toString().trim());
}
function textoONErpm(f) {
  const L = camposONErpm(f), longo = k => ["Músicos", "Letra", "Pitching"].includes(k);
  return L.filter(([k]) => !longo(k)).map(([k, v]) => k + ": " + v).join("\n") + L.filter(([k]) => longo(k)).map(([k, v]) => "\n\n" + k + ":\n" + v).join("");
}
function listaONErpm(f) {
  const L = camposONErpm(f);
  return `<p class="dica">Toque numa linha para copiar só aquele dado e cole no campo certo da ONErpm.</p>` + L.map(([k, v], i) => `<button type="button" class="one" data-onei="${i}"><span class="k">${esc(k)}</span><span class="v">${esc(v.length > 140 ? v.slice(0, 140) + "…" : v)}</span><span class="ok"></span></button>`).join("");
}
document.addEventListener("click", async e => {
  if (e.target.id === "pedEnviar" && S.canEdit && editId) {
    const f = S.faixas.find(x => x.id === editId); if (!f) return;
    try { const { tok, copiou } = await novoPedido(f); $("pedMsg").textContent = copiou ? "Link criado e mensagem copiada. Cole no WhatsApp ou no e-mail do produtor." : "Link criado: " + linkPed(tok); } catch (x) { $("pedMsg").textContent = "Não deu certo: " + x.code; }
    return;
  }
  if (e.target.id === "oneCopia" && editId) { const f = S.faixas.find(x => x.id === editId); if (!f) return; try { await navigator.clipboard.writeText(textoONErpm(f)); toast("Todos os dados copiados."); } catch (x) { toast("Não consegui copiar."); } return; }
  const c = e.target.closest("[data-pedcopia]"); if (c) { const p = S.pedidos.find(x => x.id === c.dataset.pedcopia); if (p) { try { await navigator.clipboard.writeText(msgPed(p)); toast("Mensagem com o link copiada."); } catch (x) { toast(linkPed(p.id)); } } return; }
  const a = e.target.closest("[data-pedapl]"); if (a && S.canEdit) { const p = S.pedidos.find(x => x.id === a.dataset.pedapl); if (p) { a.disabled = true; try { await aplicaPedido(p); } catch (x) { toast("Não deu certo: " + (x.code || x.message)); } a.disabled = false; } }
});
document.addEventListener("submit", async e => {
  if (e.target.id !== "pedNovo") return; e.preventDefault(); if (!S.canEdit) return;
  const titulo = $("pedTit").value.trim(); if (!titulo) return toast("Escreva o nome da música ou do álbum.");
  if ($("pedTipo").value === "album") {
    const tok = novoToken(); const ja = S.faixas.filter(f => norm(f.projeto) === norm(titulo));
    const p = { tipo: "album", faixa: "", titulo, pre: { album: titulo, idioma: "Português", faixas: ja.sort((a, b) => (+(a.meta || {}).faixaNum || 99) - (+(b.meta || {}).faixaNum || 99)).map(f => ({ titulo: f.titulo, compositores: (f.compositor || "").split(/\s*,\s*/).join("\n"), letra: f.letra || "", isrc: f.isrc || "", faixaNum: (f.meta || {}).faixaNum || "", single: (f.meta || {}).single || "", oculta: (f.meta || {}).oculta || "", dataLanc: (f.meta || {}).single === "sim" ? f.data || "" : "", pitch: f.pitch || "" })) },
      status: "enviado", arquivos: [], criadoEm: Date.now(), criadoPor: (auth.currentUser?.email || "").toLowerCase(), visto: false, logado: false, aplicado: false };
    try { await setDoc(doc(fs, "pedidos", tok), p); logAuto("Dados do álbum pedidos ao produtor: " + titulo + ".");
      const msg = `Olá! Para o lançamento do álbum "${titulo}" pelo selo Músicas que Evangelizam, preciso dos dados de todas as músicas: compositores, músicos, ficha técnica, letras, pitching e os links dos vídeos. Por favor, preencha aqui e envie as masters, as capas e os Canvas pelo mesmo link:\n${linkPed(tok)}`;
      try { await navigator.clipboard.writeText(msg); toast("Pedido do álbum criado e mensagem copiada. Cole no WhatsApp do produtor."); } catch (x) { toast("Pedido criado. Link: " + linkPed(tok)); } $("pedTit").value = ""; } catch (x) { toast("Não deu certo: " + (x.code || x.message)); }
    return;
  }
  const id = nid(); const f = { titulo, projeto: "", frente: S.fr || "", artista: "", compositor: "", tipo: "A confirmar", etapa: 5, direitos: 0, data: "", notas: "Faixa criada para pedir os dados ao produtor.", letra: "", temas: [], arquivos: [], videos: [], ficha: "", isrc: "", link: "", drive: "", vitrine: false, plays: null, playsData: "", criado: Date.now() };
  try { await setDoc(doc(fs, "faixas", id), f); logAuto("Nova faixa: " + titulo); const { tok, copiou } = await novoPedido({ ...f, id });
    toast(copiou ? "Faixa criada e mensagem com o link copiada. Cole no WhatsApp do produtor." : "Faixa criada. Link: " + linkPed(tok)); $("pedTit").value = ""; } catch (x) { toast("Não deu certo: " + (x.code || x.message)); }
});
const pedAvisados = new Set();
function processaPedidos() {
  if (!S.canEdit) return;
  for (const p of S.pedidos) if (p.status === "respondido" && !p.logado && !pedAvisados.has(p.id)) {
    pedAvisados.add(p.id); const t = ((p.resposta || {}).nomeResp || "O produtor") + " preencheu os dados de " + p.titulo + ".";
    toast(t); logAuto(t); updateDoc(doc(fs, "pedidos", p.id), { logado: true }).catch(() => {});
  }
}

// Página do produtor (abre pelo link, sem conta)
async function modoDados() {
  document.body.classList.add("out", "apvmode"); const main = $("main"); main.innerHTML = `<p class="empty">Abrindo…</p>`;
  let p; try { const d = await getDoc(doc(fs, "pedidos", TOKD)); if (!d.exists()) throw 0; p = d.data(); }
  catch (x) { main.innerHTML = `<div class="gate"><h2>Link não encontrado</h2><p>Este link não existe ou foi apagado. Fale com o selo.</p></div>`; return; }
  const alb = p.tipo === "album", rotulo = alb ? "Dados do álbum" : "Dados da faixa";
  const cab = `<div class="rel-cab"><img src="logo.png" alt="Músicas que Evangelizam"><div><div class="rel-t">${rotulo}</div><div>${esc(p.titulo)}</div></div></div>`;
  if (p.status !== "enviado") { main.innerHTML = `<div class="rel">${cab}<div class="note" style="margin-top:14px"><b>Obrigada!</b> Estes dados já foram enviados. Se precisar corrigir algo, fale com a Janaine.</div></div>`; return; }
  const pre = p.pre || {}; let arquivos = (p.arquivos || []).slice();
  main.innerHTML = `<div class="rel">${cab}
  <p style="margin:14px 0">Estes dados vão para o cadastro ${alb ? "das músicas" : "da música"} nas plataformas digitais. Confira o que já está preenchido e complete o que você tiver. Nada é obrigatório: o que faltar, a gente completa junto.</p>
  <form id="dForm">${alb ? albumFormHTML(pre) : formDadosHTML(pre) + upHTML("capa", "Capa do single (JPG ou PNG, 3000 x 3000)") + upHTML("canvas", "Canvas do Spotify (vídeo vertical curto, de 3 a 8 segundos, sem som)") + upHTML("master", "Master (WAV) e outros áudios, se tiver")}
  <div class="f"><label for="c_nomeResp">Seu nome *</label><input id="c_nomeResp" autocomplete="name"></div>
  <p class="err" id="dErr"></p><div class="acts"><button class="btn pri">Enviar dados</button></div></form>
  <div class="rel-pe">Selo Músicas que Evangelizam · TV Evangelizar</div></div>`;
  const sobe = (file, faixaN, msg, depois, tipo, uid) => {
    const path = "pedidos/" + TOKD + "/" + Date.now() + "-" + file.name.replace(/[^\w.\-]+/g, "_");
    const task = uploadBytesResumable(sref(st, path), file, { contentType: file.type || (tipo === "capa" ? "image/jpeg" : tipo === "canvas" ? "video/mp4" : "audio/wav") });
    task.on("state_changed", s => { msg.textContent = "Enviando… " + Math.round(s.bytesTransferred / s.totalBytes * 100) + "%"; },
      err => { msg.textContent = "Não consegui enviar o arquivo (" + err.code + "). Tente de novo ou mande pelo WhatsApp."; },
      async () => { const url = await getDownloadURL(task.snapshot.ref); arquivos.push({ nome: file.name, path, url, tam: file.size, tipo, ...(faixaN ? { faixaN } : {}), ...(uid ? { uid } : {}) });
        try { await updateDoc(doc(fs, "pedidos", TOKD), { arquivos }); msg.textContent = file.name + " enviado."; } catch (x) { msg.textContent = "O arquivo subiu, mas não consegui registrar. Avise a Janaine."; } depois && depois(); });
  };
  main.addEventListener("change", ev => { if (!ev.target.matches("[data-up]")) return; const file = ev.target.files[0]; if (!file) return;
    const tipo = ev.target.dataset.up, b = ev.target.closest(".trk"), msg = ev.target.closest(".f").querySelector(".upmsg");
    if (tipo === "capa" && !/^image\//.test(file.type)) { msg.textContent = "A capa precisa ser uma imagem JPG ou PNG."; return; }
    if (tipo === "canvas" && !/^video\//.test(file.type)) { msg.textContent = "O Canvas precisa ser um vídeo MP4 ou MOV."; return; }
    sobe(file, b ? +b.dataset.n : 0, msg, null, tipo, b ? b.dataset.uid : ""); });
  $("dForm").addEventListener("submit", async ev => {
    ev.preventDefault(); const r = alb ? lerAlbum() : lerFormDados(); r.nomeResp = $("c_nomeResp").value.trim().slice(0, 120);
    const falta = [];
    if (!r.nomeResp) falta.push("Seu nome");
    if (falta.length) { $("dErr").textContent = "Falta preencher: " + falta.join(", ") + "."; return; }
    try { await updateDoc(doc(fs, "pedidos", TOKD), { status: "respondido", resposta: r, respondidoEm: Date.now(), arquivos }); }
    catch (x) { $("dErr").textContent = "Não consegui enviar. Tente de novo em instantes."; return; }
    const txt = `Olá, Janaine! Aqui é ${r.nomeResp}. Preenchi os dados ${alb ? "do álbum \"" + r.album + "\"" : "da faixa \"" + r.titulo + "\""} no app do selo.`;
    main.innerHTML = `<div class="gate"><h2>Dados enviados</h2><p>Obrigada, ${esc(r.nomeResp)}! O selo já recebeu tudo no app.</p><div class="acts"><a class="btn pri" style="text-decoration:none;display:inline-flex;align-items:center" href="https://wa.me/${WHATS}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">Avisar a Janaine no WhatsApp</a></div></div>`;
    try { scrollTo(0, 0); } catch (x) {}
  });
}

// Formulário de dados da faixa (usado pelo produtor no link e por quem edita dentro do app)
const INSTR = ["Piano", "Teclados", "Violão", "Guitarra", "Baixo", "Bateria", "Percussão"];
function musGrid(id, texto, titulo = "Músicos", dica = "Preencha o nome de quem tocou cada instrumento. Deixe em branco o que não teve.") {
  const linhas = String(texto || "").split(/\n+/).map(l => l.match(/^\s*([^:]+?)\s*:\s*(.+)$/)).filter(Boolean).map(m => [m[1].trim(), m[2].trim()]);
  const val = inst => { const i = linhas.findIndex(([k]) => norm(k) === norm(inst)); return i >= 0 ? linhas.splice(i, 1)[0][1] : ""; };
  const fixos = INSTR.map(i => [i, val(i)]), coro = val("Coro") || val("Vocal de apoio"), outros = linhas.length ? linhas : [["", ""]];
  return `<div class="f musg" id="${id}"><label>${titulo}</label><p class="dica" style="margin-top:0">${dica}</p>
    <div class="mus">${fixos.map(([i, v]) => `<label class="mi"><span>${i}</span><input data-mi="${i}" value="${esc(v)}" placeholder="Nome"></label>`).join("")}
    <label class="mi"><span>Coro</span><input data-mi="Coro" value="${esc(coro)}" placeholder="Nomes, separados por vírgula"></label></div>
    <p class="dica">Outros instrumentos</p><div class="musOut">${outros.map(([i, v]) => `<div class="mo"><input data-mo="i" value="${esc(i)}" placeholder="Instrumento (ex.: Violino)"><input data-mo="n" value="${esc(v)}" placeholder="Nome"></div>`).join("")}</div>
    <button type="button" class="btn" data-musadd style="margin-top:6px">+ Adicionar outro instrumento</button></div>`;
}
function lerMus(box) {
  if (!box) return "";
  const M = [...box.querySelectorAll("[data-mi]")].map(x => [x.dataset.mi, x.value.trim()]).filter(x => x[1]);
  box.querySelectorAll(".musOut .mo").forEach(d => { const i = d.querySelector('[data-mo="i"]').value.trim(), n = d.querySelector('[data-mo="n"]').value.trim(); if (n) M.push([i || "Outro", n]); });
  return M.map(([i, n]) => i + ": " + n).join("\n");
}
function partHTML(pre, sfx = "") {
  const tipo = pre.partTipo || ((pre.participacao || "").trim() ? "feat" : "");
  return `<div class="f"><label>Participação de outro artista</label>
    <select data-k="partTipo" class="self parttipo"><option value=""${!tipo ? " selected" : ""}>Não tem</option><option value="feat"${tipo === "feat" ? " selected" : ""}>Participação especial (feat.)</option><option value="collab"${tipo === "collab" ? " selected" : ""}>Collab: os dois como artistas principais</option></select>
    <input data-k="participacao" class="partnome" value="${esc(pre.participacao || "")}" placeholder="Nome do artista convidado" style="margin-top:6px"${tipo ? "" : " hidden"}>
    <p class="dica">No feat., o convidado aparece como participação, ao lado do título. Na collab, a música aparece no perfil dos dois artistas como principais.</p></div>`;
}
const upHTML = (tipo, rot) => `<div class="f"><label>${rot}</label><div class="up"><label class="btn">Escolher arquivo<input type="file" data-up="${tipo}" accept="${tipo === "capa" ? "image/jpeg,image/png" : tipo === "canvas" ? "video/mp4,video/quicktime,.mp4,.mov" : "audio/*,.wav,.aif,.aiff,.mp3"}" hidden></label><span class="upmsg" style="color:var(--mut);font-size:14px"></span></div></div>`;
const dataHTML = (k, t, v, dica) => `<div class="f"><label>${esc(t)}</label><input type="date" data-k="${k}" value="${esc(v || "")}">${dica ? `<p class="dica">${dica}</p>` : ""}</div>`;
const chkHTML = (k, t, v, cls = "") => `<label class="chk ${cls}"><input type="checkbox" data-k="${k}"${v === "sim" ? " checked" : ""}> ${t}</label>`;
function albSitHTML(pre) {
  const sit = pre.albumSit || ((pre.album || "").trim() ? "depois" : "nao");
  return `<div class="f"><label>Este single faz parte de um álbum ou EP?</label>
    <select data-k="albumSit" class="self albsit"><option value="nao"${sit === "nao" ? " selected" : ""}>Não, é só o single</option><option value="depois"${sit === "depois" ? " selected" : ""}>Sim, vai entrar num álbum que sai depois</option><option value="ja"${sit === "ja" ? " selected" : ""}>Sim, sai junto com o álbum</option></select>
    <div class="albcampos"${sit === "nao" ? " hidden" : ""}><input data-k="album" value="${esc(pre.album || "")}" placeholder="Nome do álbum ou EP" style="margin-top:6px"><input data-k="faixaNum" value="${esc(pre.faixaNum || "")}" placeholder="Número da faixa no álbum, se já souber" style="margin-top:6px"><input type="date" data-k="albumData" value="${esc(pre.albumData || "")}" style="margin-top:6px" aria-label="Data de lançamento do álbum"><p class="dica">A data acima é a do álbum. Deixe em branco se ainda não tem.</p></div></div>`;
}
const valK = x => x.type === "checkbox" ? (x.checked ? "sim" : "") : (x.value || "").trim().slice(0, 8000);
const campoHTML = (k, t, area, obr, v) => `<div class="f"><label>${esc(t)}</label>${area ? `<textarea data-k="${k}" ${k === "letra" ? 'class="letra"' : ""}>${esc(v || "")}</textarea>` : `<input data-k="${k}" value="${esc(v || "")}">`}</div>`;
function formDadosHTML(pre) {
  return CAMPOS.map(([k, t, area, obr]) => k === "participacao" ? partHTML(pre) : k === "musicos" ? musGrid("musS", pre.musicos) : k === "album" ? albSitHTML(pre) : k === "dataLanc" ? dataHTML(k, t, pre[k], "Deixe em branco se ainda não tem data.") : campoHTML(k, t, area, obr, pre[k])).join("");
}
function lerFormDados() { const f = $("dForm"); const r = {}; f.querySelectorAll("[data-k]").forEach(x => { if (!x.closest(".trk")) r[x.dataset.k] = valK(x); }); if (!r.partTipo) r.participacao = ""; if (r.albumSit === "nao") { r.album = ""; r.faixaNum = ""; r.albumData = ""; } r.musicos = lerMus($("musS")); return r; }
// Álbum inteiro: dados comuns em cima, um bloco por música embaixo
const ALB_TOPO = [["album", "Nome do álbum ou EP", 0, 1], ["interprete", "Intérprete principal", 0, 1], ["ano", "Ano da gravação", 0], ["idioma", "Idioma", 0], ["produtor", "Produção musical", 0, 1], ["arranjo", "Arranjo", 0],
  ["gravacao", "Engenharia de gravação", 0], ["mixagem", "Mixagem", 0], ["master", "Masterização", 0], ["estudio", "Estúdio e cidade da gravação", 0], ["editora", "Editora das composições, se for a mesma para todas", 0]];
const ALB_FAIXA = [["titulo", "Título da música", 0, 1], ["versao", "Versão, se houver", 0], ["compositores", "Compositores: nome completo, um por linha (com a divisão em % se houver)", 1, 1], ["editora", "Editora, se for diferente", 0],
  ["musicosExtra", "Músicos diferentes ou a mais nesta faixa (ex.: Violino: Fulano)", 1], ["isrc", "ISRC, se já tiver", 0], ["faixaNum", "Número da faixa no álbum", 0], ["letra", "Letra completa", 1], ["pitch", "Pitching desta música (a história dela)", 1], ["videos", "Links dos vídeos: clipe, lyric video, ao vivo, bastidores. Um por linha, com o que é antes (ex.: Clipe: https://youtu.be/...)", 1], ["obs", "Observações", 1]];
function trkHTML(n, t = {}) {
  const uid = t.uid || Math.random().toString(36).slice(2, 9);
  return `<div class="trk au" data-n="${n}" data-uid="${uid}"><input type="hidden" data-k="uid" value="${uid}"><div class="h"><b>Música ${n}</b><button type="button" class="x" data-trkrm aria-label="Tirar a música ${n}">✕</button></div>
    ${ALB_FAIXA.slice(0, 2).map(([k, tt, a, o]) => campoHTML(k, tt, a, o, t[k])).join("")}${partHTML(t)}${ALB_FAIXA.slice(2).map(([k, tt, a, o]) => campoHTML(k, tt, a, o, k === "faixaNum" ? (t[k] || String(n)) : t[k])).join("")}
    <div class="f opc">${chkHTML("single", "Sai como single antes do álbum", t.single, "sgl")}
      <div class="sglcampos"${t.single === "sim" ? "" : " hidden"}>${dataHTML("dataLanc", "Data de lançamento do single", t.dataLanc, "Deixe em branco se ainda não tem.")}${upHTML("capa", "Capa do single")}</div>
      ${chkHTML("oculta", "Faixa oculta (não aparece na lista do álbum)", t.oculta)}</div>
    ${upHTML("canvas", "Canvas do Spotify desta música (vídeo vertical curto)")}${upHTML("master", "Master desta música")}</div>`;
}
function albumFormHTML(pre) {
  const tr = (pre.faixas && pre.faixas.length) ? pre.faixas : [{}];
  return `<h2 class="frh">Dados do álbum</h2><p class="dica">Valem para todas as músicas.</p>
    <div class="f"><label>Tipo</label><select data-k="albTipo" class="self"><option${pre.albTipo === "EP" ? "" : " selected"}>Álbum</option><option${pre.albTipo === "EP" ? " selected" : ""}>EP</option></select></div>
    <div class="f"><label>O que você está mandando agora?</label><select data-k="envio" class="self"><option value="todas"${pre.envio === "parte" ? "" : " selected"}>Todas as músicas do álbum</option><option value="parte"${pre.envio === "parte" ? " selected" : ""}>Só uma parte (um ou mais singles). O resto vem depois</option></select>
      <p class="dica">Se mandar só uma parte, depois o selo te manda um novo link do mesmo álbum, já com o que você enviou agora, para completar.</p></div>
    ${ALB_TOPO.slice(0, 2).map(([k, t, a, o]) => campoHTML(k, t, a, o, pre[k])).join("")}${dataHTML("albumData", "Data de lançamento do álbum", pre.albumData, "Deixe em branco se ainda não tem.")}${upHTML("capa", "Capa do álbum (JPG ou PNG, 3000 x 3000)")}
    ${ALB_TOPO.slice(2).map(([k, t, a, o]) => campoHTML(k, t, a, o, pre[k])).join("")}${musGrid("musA", pre.musicos, "Músicos do álbum", "Quem tocou na maior parte das músicas. Diferenças de cada faixa vão no bloco da música.")}
    ${campoHTML("pitch", "Pitching do álbum: a história do projeto, o conceito e para quem ele fala", 1, 0, pre.pitch)}
    <h2 class="frh">Músicas</h2><div id="trks">${tr.map((t, i) => trkHTML(i + 1, t)).join("")}</div>
    <button type="button" class="btn" id="trkAdd">+ Adicionar música</button>`;
}
function lerAlbum() {
  const f = $("dForm"), r = { tipo: "album", faixas: [] };
  f.querySelectorAll("[data-k]").forEach(x => { if (!x.closest(".trk")) r[x.dataset.k] = valK(x); });
  r.musicos = lerMus($("musA"));
  f.querySelectorAll(".trk").forEach(b => { const t = {}; b.querySelectorAll("[data-k]").forEach(x => t[x.dataset.k] = valK(x)); if (!t.single) t.dataLanc = ""; if (!t.partTipo) t.participacao = ""; r.faixas.push(t); });
  return r;
}
document.addEventListener("change", e => {
  if (e.target.classList?.contains("albsit")) { const c = e.target.parentElement.querySelector(".albcampos"); if (c) c.hidden = e.target.value === "nao"; }
  if (e.target.closest?.(".sgl")) { const c = e.target.closest(".opc").querySelector(".sglcampos"); if (c) c.hidden = !e.target.checked; }
  if (e.target.classList?.contains("parttipo")) { const p = e.target.parentElement.querySelector(".partnome"); if (p) { p.hidden = !e.target.value; if (e.target.value) p.focus(); } } });
document.addEventListener("click", e => {
  const ma = e.target.closest("[data-musadd]"); if (ma) { const d = document.createElement("div"); d.className = "mo"; d.innerHTML = `<input data-mo="i" placeholder="Instrumento (ex.: Violino)"><input data-mo="n" placeholder="Nome">`; ma.parentElement.querySelector(".musOut").appendChild(d); d.querySelector("input").focus(); }
  if (e.target.id === "trkAdd") { const n = document.querySelectorAll(".trk").length + 1; $("trks").insertAdjacentHTML("beforeend", trkHTML(n)); document.querySelector(`.trk[data-n="${n}"] input`)?.focus(); }
  const rm = e.target.closest("[data-trkrm]"); if (rm && document.querySelectorAll(".trk").length > 1) { rm.closest(".trk").remove(); document.querySelectorAll(".trk").forEach((b, i) => { b.dataset.n = i + 1; b.querySelector(".h b").textContent = "Música " + (i + 1); }); }
});

// ---------- Backup: baixa tudo de uma faixa ou de um álbum num zip (dados escritos, masters, áudios e capas) ----------
let JSZIP;
const carregaZip = () => JSZIP ? Promise.resolve(JSZIP) : new Promise((ok, erro) => { const sc = document.createElement("script"); sc.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"; sc.onload = () => ok(JSZIP = window.JSZip); sc.onerror = erro; document.head.appendChild(sc); });
const nomeArq = t => String(t || "sem nome").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 90);
function textoBackup(f) {
  const r = f.meta || {};
  const ext = [["Projeto", f.projeto], ["Etapa", ETAPAS[f.etapa] || ""], ["Link da música", f.link], ["Pasta no Drive", f.drive], ["Temas", (f.temas || []).join(", ")]].filter(x => (x[1] || "").toString().trim()).map(([k, v]) => k + ": " + v).join("\n");
  const vid = (f.videos || []).filter(v => v.yt || v.onde).map(v => "- " + (v.tipo || "Vídeo") + ": " + (v.yt || v.onde)).join("\n");
  return ["Selo Músicas que Evangelizam · TV Evangelizar", "Backup gerado em " + new Date().toLocaleString("pt-BR"), "", textoONErpm(f), ext ? "\n" + ext : "", (f.ficha || "").trim() ? "\nFicha técnica:\n" + f.ficha.trim() : "", vid ? "\nVídeos:\n" + vid : "", (f.notas || "").trim() ? "\nNotas:\n" + f.notas.trim() : ""].filter(x => x !== "").join("\n");
}
async function baixaZip(lista, nomeZip, msg) {
  const diz = t => { if (msg) msg.textContent = t; };
  try { diz("Preparando o zip…"); const Z = await carregaZip(); const zip = new Z(); let falhas = 0;
    const total = lista.reduce((n, f) => n + (f.arquivos || []).length, 0); let feito = 0;
    for (const [i, f] of lista.entries()) {
      const r = f.meta || {}, num = r.faixaNum || String(i + 1);
      const pasta = lista.length > 1 ? zip.folder(num.padStart(2, "0") + " - " + nomeArq(f.titulo)) : zip;
      pasta.file("Dados - " + nomeArq(f.titulo) + ".txt", textoBackup(f));
      if ((f.letra || "").trim()) pasta.file("Letra - " + nomeArq(f.titulo) + ".txt", f.letra.trim());
      const usados = new Set();
      for (const a of (f.arquivos || [])) {
        feito++; diz("Baixando " + feito + " de " + total + ": " + a.nome);
        let nome = (TIPO[a.tipo] || "Arquivo") + " - " + nomeArq(a.nome); while (usados.has(nome)) nome = "1 " + nome; usados.add(nome);
        try { const res = await baixaArq(a.url); if (!res.ok) throw 0; pasta.file(nome, await res.blob(), { binary: true }); } catch (x) { falhas++; }
      }
    }
    diz("Montando o zip…");
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    const el = document.createElement("a"); el.href = URL.createObjectURL(blob); el.download = nomeArq(nomeZip) + ".zip"; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(el.href), 60000);
    diz(falhas ? "Zip baixado, mas " + falhas + (falhas === 1 ? " arquivo não veio" : " arquivos não vieram") + ". Falta liberar o download no Storage (CORS)." : "Zip baixado. Agora é só subir no Google Drive.");
  } catch (x) { diz("Não consegui montar o zip: " + (x.message || x)); }
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-zip]"); if (!b || !S.canEdit || !editId) return;
  const f = S.faixas.find(x => x.id === editId); if (!f) return;
  if (b.dataset.zip === "faixa") return baixaZip([f], f.titulo, $("pedMsg"));
  const lista = S.faixas.filter(x => norm(x.projeto) === norm(f.projeto)).sort((a, c) => (+(a.meta || {}).faixaNum || 99) - (+(c.meta || {}).faixaNum || 99) || (a.titulo || "").localeCompare(c.titulo || ""));
  baixaZip(lista, f.projeto, $("pedMsg"));
});

document.addEventListener("click", async e => {
  if (e.target.id === "oneLista" && editId) { const f = S.faixas.find(x => x.id === editId); const b = $("oneBox"); if (!f || !b) return; b.hidden = !b.hidden; if (!b.hidden) b.innerHTML = listaONErpm(f); return; }
  const l = e.target.closest("[data-onei]"); if (!l || !editId) return;
  const f = S.faixas.find(x => x.id === editId); const item = f && camposONErpm(f)[+l.dataset.onei]; if (!item) return;
  try { await navigator.clipboard.writeText(item[1]); document.querySelectorAll(".one.feito .ok").forEach(x => x.textContent = ""); document.querySelectorAll(".one").forEach(x => x.classList.remove("ultimo"));
    l.classList.add("feito", "ultimo"); l.querySelector(".ok").textContent = "Copiado"; } catch (x) { toast("Não consegui copiar."); }
});

// ---------- Crescimento a partir dos relatórios da ONErpm ----------
const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
const pctTxt = p => p === null ? "" : `<i class="${p >= 0 ? "up" : "dn"}">${p >= 300 ? Math.round(p / 100 + 1) + " vezes mais" : (p >= 0 ? "+" : "") + p + "%"}</i>`;
const chaveSt = x => x.isrc || chave(x.titulo);
// séries por mês: total, por plataforma e por faixa
function serieSt() {
  const M = S.streams.filter(x => x.mes && x.mes !== "*").slice().sort((a, b) => a.mes.localeCompare(b.mes));
  return M;
}
function faixaDoSt(x) { const k = chave(x.titulo); return S.faixas.find(f => x.isrc && f.isrc === x.isrc) || S.faixas.find(f => chave(f.titulo) === k); }
function barrasSVG(L, opts = {}) { // L = [{r: rótulo, v: valor, fraco: bool}]
  if (!L.length) return "";
  const W = 600, H = opts.h || 150, pb = 22, pt = 18, max = Math.max(...L.map(x => x.v), 1), bw = W / L.length;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="${esc(opts.rot || "Evolução por mês")}">` +
    L.map((x, i) => { const h = (H - pb - pt) * x.v / max, y = H - pb - h;
      return `<rect x="${(i * bw + bw * .15).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * .7).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${x.fraco ? "#C9DDBF" : "#5BAA3C"}"><title>${esc(x.r)}: ${nf(Math.round(x.v))}</title></rect>` +
        ((i % Math.ceil(L.length / 8) === 0 || i === L.length - 1) ? `<text x="${(i === L.length - 1 ? W - 2 : i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="${i === L.length - 1 ? "end" : "middle"}" font-size="12" fill="currentColor" opacity=".6">${esc(x.r)}</text>` : ""); }).join("") +
    (opts.valorUlt !== false ? `<text x="${W - 2}" y="12" text-anchor="end" font-size="13" font-weight="600" fill="currentColor">${nf(Math.round(L[L.length - 1].v))}</text>` : "") + `</svg>`;
}
const mesCurto = k => { const [y, m] = k.split("-"); return ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"][+m - 1] + "/" + y.slice(2); };
function crescimento() {
  const M = serieSt(); if (M.length < 2) return "";
  const comp = M.slice(0, -1); // o último mês importado costuma vir incompleto
  const ult = comp[comp.length - 1], ant = comp[comp.length - 2];
  const anoAnt = M.find(x => x.mes === (+ult.mes.slice(0, 4) - 1) + ult.mes.slice(4));
  const L = M.slice(-24).map((x, i, a) => ({ r: mesCurto(x.mes), v: x.total || 0, fraco: i === a.length - 1 }));
  // tendência por faixa: 3 meses completos mais recentes contra os 3 anteriores
  const rec = comp.slice(-3), prev = comp.slice(-6, -3), soma = (lista, k) => lista.reduce((t, m) => t + ((m.faixas || {})[k]?.qtd || 0), 0);
  const F = {}; for (const m of M) for (const x of Object.values(m.faixas || {})) { const k = chaveSt(x); F[k] ??= { ...x, k, primeiro: m.mes, total: 0 }; F[k].total += x.qtd || 0; }
  const keyNoMes = (m, k) => Object.keys(m.faixas || {}).find(kk => chaveSt(m.faixas[kk]) === k);
  const somaK = (lista, k) => lista.reduce((t, m) => { const kk = keyNoMes(m, k); return t + (kk ? m.faixas[kk].qtd || 0 : 0); }, 0);
  const T = Object.values(F).map(f => ({ ...f, a: somaK(rec, f.k), b: somaK(prev, f.k) })).map(f => ({ ...f, d: f.a - f.b, p: pct(f.a, f.b) }));
  const estreias = T.filter(f => rec.some(m => m.mes === f.primeiro)).sort((x, y) => y.a - x.a).slice(0, 5);
  const alta = T.filter(f => f.b > 0 && f.d > 0 && !estreias.includes(f)).sort((x, y) => y.d - x.d).slice(0, 5);
  const queda = T.filter(f => f.d < 0).sort((x, y) => x.d - y.d).slice(0, 5);
  const linha = (f, val) => `<button class="pd stl" data-st="${esc(f.isrc || "")}" data-stt="${esc(f.titulo || "")}"><div style="flex:1"><div class="t">${esc(f.titulo)}</div><div style="color:var(--mut);font-size:13px">${nf(Math.round(f.b))} → ${nf(Math.round(f.a))} streams</div></div><b>${val}</b></button>`;
  // concentração e plataformas
  const totRec = rec.reduce((t, m) => t + (m.total || 0), 0), totPrev = prev.reduce((t, m) => t + (m.total || 0), 0);
  const top5 = T.slice().sort((x, y) => y.a - x.a).slice(0, 5).reduce((t, f) => t + f.a, 0);
  const lojas = {}; for (const m of rec) for (const [l, q] of Object.entries(m.lojas || {})) (lojas[l] ??= { a: 0, b: 0 }).a += q; for (const m of prev) for (const [l, q] of Object.entries(m.lojas || {})) (lojas[l] ??= { a: 0, b: 0 }).b += q;
  const lojaL = Object.entries(lojas).filter(([, v]) => v.a + v.b > 0).sort((x, y) => y[1].a - x[1].a).slice(0, 6);
  // por tema e por frente (últimos 12 meses completos), a partir das faixas do app
  const ano = comp.slice(-12), porTema = {}, porFr = {};
  for (const f of T) { const q = somaK(ano, f.k); if (!q) continue; const fx = faixaDoSt(f);
    for (const t of (fx?.temas?.length ? fx.temas : ["Sem tema marcado"])) porTema[t] = (porTema[t] || 0) + q;
    const fr = fx ? frNome(fx.frente || "") : "Fora do app"; porFr[fr] = (porFr[fr] || 0) + q; }
  const barrasH = (O, rot) => { const E = Object.entries(O).sort((a, b) => b[1] - a[1]).slice(0, 8), mx = E[0]?.[1] || 1;
    return E.length ? `<p style="color:var(--mut);margin:14px 0 2px;font-weight:600">${rot}</p>` + E.map(([l, q]) => `<div style="margin:6px 0"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${esc(l)}</span><b>${nf(Math.round(q))}</b></div><div style="height:8px;background:var(--line);border-radius:6px"><div style="height:100%;width:${(q / mx * 100).toFixed(1)}%;background:var(--mid);border-radius:6px"></div></div></div>`).join("") : ""; };
  return `<h2 class="frh">Crescimento (ONErpm)</h2>
  <div class="mg">
    <div class="mc"><span class="mn">${esc(mesNome(ult.mes))}</span><b>${nf(Math.round(ult.total || 0))}</b><span class="md">contra ${mesCurto(ant.mes)}: ${pctTxt(pct(ult.total, ant.total))}${anoAnt ? ` · contra ${mesCurto(anoAnt.mes)}: ${pctTxt(pct(ult.total, anoAnt.total))}` : ""}</span></div>
    ${prev.length === 3 ? `<div class="mc"><span class="mn">Últimos 3 meses</span><b>${nf(Math.round(totRec))}</b><span class="md">contra os 3 anteriores: ${pctTxt(pct(totRec, totPrev))}</span></div>` : ""}
    ${totRec ? `<div class="mc"><span class="mn">Peso das 5 mais ouvidas</span><b>${Math.round(top5 / totRec * 100)}%</b><span class="md">dos streams dos últimos 3 meses</span></div>` : ""}
  </div>
  <div style="background:var(--card);border-radius:12px;padding:10px;margin:8px 0">${barrasSVG(L, { rot: "Streams de música por mês" })}<p style="color:var(--mut);font-size:13px;margin:4px 0 0">Streams de música por mês. A barra clara é o último mês importado, que costuma vir incompleto, por isso a comparação usa o mês anterior a ele.</p></div>
  ${prev.length ? `<p style="color:var(--mut);margin:12px 0 2px;font-weight:600">Plataformas: últimos 3 meses contra os 3 anteriores</p>${lojaL.map(([l, v]) => `<div class="pd" style="padding:6px 0"><div style="flex:1">${esc(l)}</div><span style="color:var(--mut);font-size:13px;margin-right:8px">${nf(Math.round(v.a))}</span><b style="min-width:56px;text-align:right">${pctTxt(pct(v.a, v.b)) || "nova"}</b></div>`).join("")}` : ""}
  ${alta.length ? `<p style="color:var(--mut);margin:14px 0 2px;font-weight:600">Em alta (últimos 3 meses contra os 3 anteriores)</p>${alta.map(f => linha(f, pctTxt(f.p))).join("")}` : ""}
  ${queda.length ? `<p style="color:var(--mut);margin:14px 0 2px;font-weight:600">Perdendo força</p>${queda.map(f => linha(f, pctTxt(f.p))).join("")}` : ""}
  ${estreias.length ? `<p style="color:var(--mut);margin:14px 0 2px;font-weight:600">Estreias recentes</p>${estreias.map(f => linha({ ...f, b: 0 }, nf(Math.round(f.a)))).join("")}` : ""}
  ${barrasH(porTema, "Streams por tema, nos últimos 12 meses (bom para pitching temático)")}
  ${barrasH(porFr, "Streams por frente, nos últimos 12 meses")}
  ${analises(M, comp, T, somaK)}`;
}
function analises(M, comp, T, somaK) {
  if (S.parceiro) return "";
  const idx = Object.fromEntries(M.map((m, i) => [m.mes, i]));
  const sec = (tit, sub, corpo, aberto) => corpo ? `<details class="an"${aberto ? " open" : ""}><summary><b>${tit}</b><span>${sub}</span></summary>${corpo}</details>` : "";
  const lin = (f, dir, dirTxt) => `<button class="pd stl" data-st="${esc(f.isrc || "")}" data-stt="${esc(f.titulo || "")}"><div style="flex:1"><div class="t">${esc(f.titulo)}</div><div style="color:var(--mut);font-size:13px">${dir}</div></div><b>${dirTxt}</b></button>`;
  const serieK = k => M.map(m => { const kk = Object.keys(m.faixas || {}).find(x => chaveSt(m.faixas[x]) === k); return kk ? m.faixas[kk] : null; });
  // 6. Meta mensal
  const meta = +(S.metas?.mensal?.v || 0), ult = comp[comp.length - 1], anoAtual = comp.filter(m => m.mes.startsWith(ult.mes.slice(0, 4)));
  const media = anoAtual.length ? anoAtual.reduce((t, m) => t + (m.total || 0), 0) / anoAtual.length : 0;
  const metaHTML = `<div class="bar ed" style="margin:6px 0"><input id="metaV" type="number" min="0" placeholder="Meta de streams por mês" value="${meta || ""}" aria-label="Meta mensal" style="flex:0 1 220px"><button class="btn" id="metaSalva">Salvar meta</button></div>` +
    (meta ? `<p style="margin:6px 0 2px;font-size:14px">${esc(mesNome(ult.mes))}: <b>${nf(Math.round(ult.total || 0))}</b> de ${nf(meta)} (${Math.round((ult.total || 0) / meta * 100)}%)</p><div style="height:12px;background:var(--line);border-radius:8px"><div style="height:100%;width:${Math.min(100, (ult.total || 0) / meta * 100).toFixed(1)}%;background:var(--ocre);border-radius:8px"></div></div><p style="color:var(--mut);font-size:13px;margin:6px 0 0">Média de ${ult.mes.slice(0, 4)} até agora: ${nf(Math.round(media))} por mês. ${media >= meta ? "Acima da meta." : "Faltam " + nf(Math.round(meta - media)) + " por mês, em média."}</p>` : `<p class="dica">Defina quantos streams de música por mês o selo quer alcançar.</p>`);
  // 1. Efeito do lançamento: primeiro mês e três primeiros meses de cada faixa
  const lanc = T.map(f => { const sr = serieK(f.k), i0 = sr.findIndex(x => x && x.qtd > 0); if (i0 < 0 || i0 < 1) return null; // ignora as que já estavam no primeiro relatório
      const m1 = sr[i0]?.qtd || 0, m3 = [0, 1, 2].reduce((t, j) => t + (sr[i0 + j]?.qtd || 0), 0), cheio = i0 + 2 < M.length - 1;
      return { ...f, ini: M[i0].mes, m1, m3, cheio }; }).filter(Boolean).sort((a, b) => b.ini.localeCompare(a.ini)).slice(0, 10);
  const medLanc = lanc.filter(x => x.cheio); const med3 = medLanc.length ? medLanc.reduce((t, x) => t + x.m3, 0) / medLanc.length : 0;
  const lancHTML = lanc.length ? `<p class="dica">Os relatórios são mensais, então "primeiro mês" é o mês em que a faixa apareceu.${med3 ? " Média dos 3 primeiros meses: " + nf(Math.round(med3)) + " streams." : ""}</p>` + lanc.map(f => lin(f, `Saiu em ${mesCurto(f.ini)} · 1º mês: ${nf(Math.round(f.m1))}${f.cheio ? "" : " · ainda não completou 3 meses"}`, nf(Math.round(f.m3)) + (med3 && f.cheio ? (f.m3 >= med3 ? " ↑" : " ↓") : ""))).join("") : "";
  // 2. Catálogo que acorda: faixas com mais de 12 meses que subiram no último mês completo
  const acorda = T.map(f => { const sr = serieK(f.k), i0 = sr.findIndex(x => x && x.qtd > 0), iu = idx[ult.mes]; if (i0 < 0 || iu - i0 < 12) return null;
      const ant = sr.slice(iu - 6, iu).map(x => x?.qtd || 0), med = ant.reduce((a, b) => a + b, 0) / 6, agora = sr[iu]?.qtd || 0;
      return agora >= 50 && agora > med * 1.5 ? { ...f, agora, med } : null; }).filter(Boolean).sort((a, b) => b.agora / (b.med || 1) - a.agora / (a.med || 1)).slice(0, 8);
  const acordaHTML = acorda.length ? `<p class="dica">Faixas com mais de um ano que, em ${esc(mesNome(ult.mes))}, tocaram bem mais que a média dos 6 meses anteriores. Boas para repitching.</p>` + acorda.map(f => lin(f, `Média de ${nf(Math.round(f.med))} por mês, agora ${nf(Math.round(f.agora))}`, f.med ? (f.agora / f.med).toFixed(1).replace(".", ",") + "x" : "novo")).join("") : `<p class="dica">Nenhuma faixa antiga subiu de forma fora do normal em ${esc(mesNome(ult.mes))}.</p>`;
  // 3. Temas ao longo do ano (calendário litúrgico)
  const MES12 = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"], porTM = {};
  for (const f of T) { const fx = faixaDoSt(f); if (!fx?.temas?.length) continue; const sr = serieK(f.k);
    sr.forEach((x, i) => { if (!x?.qtd || i === M.length - 1) return; const mm = +M[i].mes.slice(5) - 1; for (const t of fx.temas) { (porTM[t] ??= Array(12).fill(0))[mm] += x.qtd; } }); }
  const temasT = Object.entries(porTM).sort((a, b) => b[1].reduce((x, y) => x + y) - a[1].reduce((x, y) => x + y)).slice(0, 8);
  const calHTML = temasT.length ? `<p class="dica">Em que meses cada tema mais toca, somando todos os anos. A cor mais forte é o pico do tema.</p><div class="heat"><span></span>${MES12.map(m => `<span class="h">${m}</span>`).join("")}${temasT.map(([t, a]) => { const mx = Math.max(...a, 1); return `<span class="tn">${esc(t)}</span>` + a.map((v, i) => `<span class="c" title="${esc(t)}, ${["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"][i]}: ${nf(Math.round(v))}" style="background:rgba(91,170,60,${(0.08 + 0.92 * v / mx).toFixed(2)})"></span>`).join(""); }).join("")}</div>` : `<p class="dica">Marque os temas das faixas para ver em que época cada tema toca mais.</p>`;
  // 4. Redes contra streaming
  const redes = T.map(f => { const sr = serieK(f.k); const r = sr.reduce((t, x) => t + (x?.redes || 0), 0), q = sr.reduce((t, x) => t + (x?.qtd || 0), 0); return { ...f, r, q }; })
    .filter(f => f.r >= 1000).sort((a, b) => b.r / (b.q || 1) - a.r / (a.q || 1)).slice(0, 8);
  const redesHTML = redes.length ? `<p class="dica">Músicas muito usadas em vídeos no Instagram, Facebook e TikTok em comparação com o quanto são ouvidas nas plataformas. Potencial para levar esse público para o Spotify.</p>` + redes.map(f => lin(f, `${nf(Math.round(f.r))} em vídeos · ${nf(Math.round(f.q))} streams`, f.q ? Math.round(f.r / f.q) + "x" : "só redes")).join("") : "";
  // 5. Por artista, nos últimos 12 meses
  const ano = comp.slice(-12), porArt = {};
  for (const f of T) { const q = somaK(ano, f.k); if (!q) continue; const a = (separaCreditos(f.artista || "").artista || f.artista || "Sem artista").split(/\s*(?:,|&| feat\.? | e )\s*/i)[0].trim() || "Sem artista"; porArt[a] = (porArt[a] || 0) + q; }
  const AR = Object.entries(porArt).sort((a, b) => b[1] - a[1]).slice(0, 10), mxA = AR[0]?.[1] || 1, totA = AR.reduce((t, x) => t + x[1], 0) || 1;
  const artHTML = AR.map(([a, q]) => `<div style="margin:6px 0"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${esc(a)}</span><b>${nf(Math.round(q))} · ${Math.round(q / totA * 100)}%</b></div><div style="height:8px;background:var(--line);border-radius:6px"><div style="height:100%;width:${(q / mxA * 100).toFixed(1)}%;background:var(--mid);border-radius:6px"></div></div></div>`).join("");
  return `<h2 class="frh" style="margin-top:22px">Análises</h2>` +
    sec("Meta do mês", meta ? Math.round((ult.total || 0) / meta * 100) + "% em " + mesCurto(ult.mes) : "defina uma meta", metaHTML, true) +
    sec("Efeito do lançamento", "primeiro mês e 3 primeiros meses", lancHTML) +
    sec("Catálogo que acorda", acorda.length ? acorda.length + (acorda.length === 1 ? " faixa" : " faixas") : "nada fora do normal", acordaHTML) +
    sec("Temas ao longo do ano", "para planejar pelo calendário litúrgico", calHTML) +
    sec("Redes contra streaming", "potencial escondido", redesHTML) +
    sec("Por artista", "últimos 12 meses", artHTML);
}
document.addEventListener("click", async e => { if (e.target.id !== "metaSalva" || !S.canEdit) return; const v = Math.max(0, Math.round(+$("metaV").value || 0));
  try { await setDoc(doc(fs, "metas", "mensal"), { v, por: auth.currentUser?.email || "", em: Date.now() }); toast(v ? "Meta salva: " + nf(v) + " streams por mês." : "Meta apagada."); } catch (x) { toast("Não deu certo: " + (x.code || x.message)); } });
// Números dentro da ficha de cada faixa
function numerosDaFaixa(f) {
  const M = serieSt(); if (!f || !M.length) return `<p class="dica">Os números aparecem aqui quando a faixa estiver nos relatórios da ONErpm importados.</p>`;
  const casa = x => (f.isrc && x.isrc === f.isrc) || chave(x.titulo) === chave(f.titulo);
  const L = M.map(m => { const x = Object.values(m.faixas || {}).find(casa); return { mes: m.mes, v: x?.qtd || 0, redes: x?.redes || 0, lojas: x?.lojas || {} }; });
  const ini = L.findIndex(x => x.v || x.redes); if (ini < 0) return `<p class="dica">Essa faixa ainda não aparece nos relatórios da ONErpm importados. Se o título estiver diferente no relatório, preencha o ISRC para ligar os dois.</p>`;
  const V = L.slice(ini), tot = V.reduce((t, x) => t + x.v, 0), redes = V.reduce((t, x) => t + x.redes, 0), comp = V.slice(0, -1);
  const melhor = comp.length ? comp.reduce((a, b) => b.v > a.v ? b : a) : V[0];
  const r3 = comp.slice(-3).reduce((t, x) => t + x.v, 0), p3 = comp.slice(-6, -3).reduce((t, x) => t + x.v, 0);
  const lojas = {}; for (const x of V) for (const [l, q] of Object.entries(x.lojas)) lojas[l] = (lojas[l] || 0) + q;
  const lj = Object.entries(lojas).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, q]) => esc(l) + " " + Math.round(q / (tot || 1) * 100) + "%").join(" · ");
  return `<div style="background:var(--bg);border-radius:10px;padding:8px">${barrasSVG(V.slice(-24).map((x, i, a) => ({ r: mesCurto(x.mes), v: x.v, fraco: i === a.length - 1 })), { h: 120, rot: "Streams desta faixa por mês" })}</div>
  <p style="margin:6px 0 0;font-size:14px"><b>${nf(Math.round(tot))}</b> streams desde ${esc(mesNome(V[0].mes))}${redes ? ` · ${nf(Math.round(redes))} em vídeos nas redes` : ""}</p>
  <p style="margin:2px 0 0;font-size:14px;color:var(--mut)">Melhor mês: ${esc(mesNome(melhor.mes))} (${nf(Math.round(melhor.v))})${p3 ? ` · últimos 3 meses contra os 3 anteriores: ${pctTxt(pct(r3, p3))}` : ""}${lj ? `<br>${lj}` : ""}</p>`;
}

// ---------- Direitos da obra a partir do print do ECAD ----------
function lerECAD(txt) {
  const L = txt.split(/\n+/).map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean), T = L.join("\n");
  const iswc = (T.match(/T[-\s.]?\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s.]?\d/i) || [""])[0].toUpperCase().replace(/\s/g, "");
  const ecad = ((T.match(/c[oó]d(?:igo)?\.?\s*(?:ecad|da obra|obra)?\s*[:\-nº°.]*\s*(\d{4,})/i) || [])[1]) || "";
  const tit = ((T.match(/t[ií]tulo(?: da obra)?\s*[:\-]\s*(.+)/i) || [])[1] || "").trim();
  // Formato da consulta de obras do ECAD: em "Titularidade do cadastro", cada titular tem o nome numa linha
  // e, na mesma linha ou na seguinte, "Original/Derivado", a associação (UBC, ABRAMUS...) e as categorias
  const ASSOC = "UBC|ABRAMUS|AMAR|SBACEM|SICAM|SOCINPRO|ASSIM|ABRAC|ANACIM|SADEMBRA|ECAD";
  const reTit = new RegExp("^(.*?)\\s*\\b(Original|Derivado|Subeditor|Cession[aá]rio)\\s+(" + ASSOC + ")\\b\\s*(.*)$", "i");
  const limpaNome = t => t.replace(/[\(\[\{][^\)\]\}]{0,3}[\)\]\}]?\s*$/, "").replace(/[‘’'"`´«»|©®@]+/g, "").replace(/\s+\(?\d?\s*$/, "").replace(/\s+/g, " ").trim();
  const iniT = L.findIndex(l => /titularidade|titulares/i.test(l)), fimT = L.findIndex((l, i) => i > iniT && /relacionamento|fonogramas encontrados/i.test(l));
  if (iniT >= 0) {
    const A = [], E = [], bloco = L.slice(iniT + 1, fimT > 0 ? fimT : undefined);
    bloco.forEach((l, i) => { const m = l.match(reTit); if (!m) return;
      let nome = limpaNome(m[1]); if (!nome || nome.length < 3) nome = limpaNome(bloco[i - 1] || ""); if (!nome || /titulares|tipo de titular/i.test(nome)) nome = limpaNome(bloco[i + 1] || "");
      if (!nome) return; const cat = m[4] || "", ext = m[2].toLowerCase() === "derivado" ? "" : "";
      const linha = nome + (cat ? " (" + cat.trim() + ", " + m[3].toUpperCase() + ")" : " (" + m[3].toUpperCase() + ")") + ext;
      if (/editor/i.test(cat)) E.push(linha); else A.push(linha); });
    if (A.length || E.length) return { iswc, ecad, titulo: tit || L[0] || "", autores: [...new Set(A)].join("\n"), editoras: [...new Set(E)].join("\n"), texto: L.join("\n") };
  }
  const autores = [], editoras = [];
  const ED = /editor|edi[cç][oõ]es|edi[cç][aã]o|publish|music(al)?\b|ltda|s\/a|\bme\b|eireli|records|produ[cç][oõ]es|subedit/i, AU = /autor|compositor|versionista|adaptador|\bca\b|\bc\/a\b|\ba\b|\bc\b/i;
  for (const l of L) {
    const p = (l.match(/(\d{1,3}(?:[.,]\d{1,4})?)\s*%/) || [])[1];
    if (!p && !/autor|compositor|editor|versionista/i.test(l)) continue;
    let nome = l.replace(/(\d{1,3}(?:[.,]\d{1,4})?)\s*%/g, "").replace(/\b\d{3,}\b/g, "").replace(/^\s*(?:autor(?:a|es)?|compositor(?:a|es)?|editor(?:a|as)?|sub-?editor(?:a)?|versionista|adaptador|titular|ca|c\/a)\s*[:\-]\s*/i, "").replace(/\s+(?:autor(?:a|es)?|compositor(?:a|es)?|editor(?:a|as)?|sub-?editor(?:a)?|versionista|adaptador|titular|ca|c\/a)\s*$/i, "").replace(/\s+(?:autor(?:a|es)?|compositor(?:a|es)?|editor(?:a|as)?|sub-?editor(?:a)?|versionista|adaptador|titular|ca|c\/a)\s*$/i, "").replace(/\b\d{3,}\b/g, "").replace(/[|:;]+/g, " ").replace(/\s+/g, " ").trim();
    if (nome.length < 3 || /^(nome|titular|categoria|percentual)/i.test(nome)) continue;
    const linha = nome + (p ? " (" + p.replace(".", ",") + "%)" : "");
    if (ED.test(l)) editoras.push(linha); else if (AU.test(l) || p) autores.push(linha);
  }
  return { iswc, ecad, titulo: tit, autores: [...new Set(autores)].join("\n"), editoras: [...new Set(editoras)].join("\n"), texto: L.join("\n") };
}
function renderEcad(f) {
  const b = $("ecadBox"); if (!b) return;
  if (!f) { b.innerHTML = `<p class="dica">Salve a faixa primeiro para guardar os direitos da obra.</p>`; return; }
  const d = S.ecadRes || f.obra || null, ed = S.canEdit;
  const campo = (k, rot, v, area) => area ? `<label class="mini">${rot}</label><textarea data-ek="${k}" rows="3"${ed ? "" : " readonly"}>${esc(v || "")}</textarea>` : `<label class="mini">${rot}</label><input data-ek="${k}" value="${esc(v || "")}"${ed ? "" : " readonly"}>`;
  const onde = d ? (d.editoras || "").trim() ? "Pedir autorização às editoras: " + d.editoras.split("\n").map(x => x.replace(/\s*\(.*\)$/, "")).join(", ") + "." : (d.autores || "").trim() ? "Sem editora no ECAD. Pedir autorização direto aos autores: " + d.autores.split("\n").map(x => x.replace(/\s*\(.*\)$/, "")).join(", ") + "." : "" : "";
  b.innerHTML = (ed ? `<label class="drop" id="eDrop" style="margin-top:0"><b>Arraste o print do ECAD para cá</b><span>ou cole com Ctrl+V, ou toque para escolher</span><input type="file" id="eFile" accept="image/*" hidden></label><span id="eMsg" style="color:var(--mut);font-size:14px"></span>` : "") +
    (d ? `<div class="ecad${S.ecadRes ? " novo" : ""}">${S.ecadRes ? `<p class="dica" style="margin-top:0">Confira o que o app leu e corrija se precisar. Depois toque em Salvar direitos.</p>` : ""}
      <div class="two"><div>${campo("iswc", "ISWC", d.iswc)}</div><div>${campo("ecad", "Código ECAD da obra", d.ecad)}</div></div>
      ${campo("autores", "Autores e compositores (um por linha, com a porcentagem)", d.autores, 1)}${campo("editoras", "Editoras (um por linha, com a porcentagem)", d.editoras, 1)}
      ${onde ? `<p class="onde">${esc(onde)}</p>` : ""}
      ${d.print ? `<a href="${esc(d.print)}" target="_blank" rel="noopener" style="font-size:14px">Ver o print do ECAD</a>` : ""}
      ${ed ? `<div class="bar" style="margin-top:8px"><button type="button" class="btn pri" id="eSalva">Salvar direitos</button>${S.ecadRes ? `<button type="button" class="btn" id="eCancela">Cancelar</button>` : ""}</div>` : ""}</div>` : (ed ? "" : `<p class="dica">Ainda sem os direitos da obra.</p>`));
}
async function lerPrintEcad(file) {
  if (!S.canEdit || !editId || !file || !/^image\//.test(file.type)) return;
  const msg = t => { const el = $("eMsg"); if (el) el.textContent = t; };
  try {
    msg("Lendo o print do ECAD…");
    if (!ocrP) ocrP = new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
    await ocrP;
    const r = await window.Tesseract.recognize(file, "por+eng");
    S.ecadRes = { ...lerECAD(r.data.text || ""), arquivo: file }; renderEcad(S.faixas.find(x => x.id === editId));
    if (!S.ecadRes.autores && !S.ecadRes.editoras) msg("Não consegui separar autores e editoras. Preencha à mão nos campos abaixo.");
  } catch (x) { ocrP = null; msg("Não consegui ler o print: " + (x.message || x)); }
}
document.addEventListener("change", e => { if (e.target.id === "eFile") { const f = e.target.files[0]; if (f) lerPrintEcad(f); } });
document.addEventListener("dragover", e => { if (!$("sheet").classList.contains("open") || !e.target.closest?.("#eDrop") || !temArquivo(e)) return; e.preventDefault(); $("eDrop").classList.add("on"); });
document.addEventListener("drop", e => { if (!$("sheet").classList.contains("open") || !e.target.closest?.("#eDrop")) return; e.preventDefault(); $("eDrop")?.classList.remove("on"); const f = [...(e.dataTransfer?.files || [])].find(x => /^image\//.test(x.type)); if (f) lerPrintEcad(f); });
document.addEventListener("paste", e => { if (!$("sheet").classList.contains("open") || !S.canEdit || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return; const it = [...(e.clipboardData?.items || [])].find(x => /^image\//.test(x.type)); if (!it) return; e.preventDefault(); $("eDrop")?.scrollIntoView({ block: "center", behavior: "smooth" }); lerPrintEcad(it.getAsFile()); });
document.addEventListener("click", async e => {
  if (e.target.id === "eCancela") { S.ecadRes = null; renderEcad(S.faixas.find(x => x.id === editId)); return; }
  if (e.target.id !== "eSalva" || !S.canEdit || !editId) return;
  const f = S.faixas.find(x => x.id === editId); if (!f) return;
  const o = { ...(f.obra || {}) }; document.querySelectorAll("#ecadBox [data-ek]").forEach(x => o[x.dataset.ek] = x.value.trim());
  const b = e.target; b.disabled = true; b.textContent = "Salvando…";
  try {
    const arq = S.ecadRes?.arquivo;
    if (arq) { const path = "faixas/" + f.id + "/ecad/" + Date.now() + "-" + arq.name.replace(/[^\w.\-]+/g, "_"); const snap = await uploadBytesResumable(sref(st, path), arq, { contentType: arq.type || "image/png" }); o.print = await getDownloadURL(snap.ref); o.printPath = path; }
    if (S.ecadRes?.texto) o.texto = S.ecadRes.texto;
    o.em = Date.now();
    const up = { obra: o };
    const nomes = (o.autores || "").split("\n").map(x => x.replace(/\s*\(.*\)$/, "").trim()).filter(Boolean);
    if (nomes.length && !(f.compositor || "").trim()) { up.compositor = nomes.join(", "); const c = $("fCompositor"); if (c && !c.value.trim()) c.value = up.compositor; }
    if ((o.editoras || "").trim() && !((f.meta || {}).editora || "").trim()) up.meta = { ...(f.meta || {}), editora: o.editoras.split("\n").map(x => x.replace(/\s*\(.*\)$/, "").trim()).filter(Boolean).join(", ") };
    await updateDoc(doc(fs, "faixas", f.id), up); Object.assign(f, up); S.ecadRes = null; renderEcad(f);
    logAuto("Direitos da obra registrados: " + f.titulo + "."); toast("Direitos da obra salvos.");
  } catch (x) { b.disabled = false; b.textContent = "Salvar direitos"; toast("Não deu certo: " + (x.code || x.message)); }
});

// ---------- Versão leve (MP3) criada no navegador a partir da master ----------
let lameP = null;
const carregaLame = () => lameP ??= new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js"; sc.onload = () => ok(window.lamejs); sc.onerror = e => { lameP = null; no(e); }; document.head.appendChild(sc); });
async function geraLeve(id, file, masterPath, msgEl) {
  const msg = t => { const el = msgEl && document.body.contains(msgEl) ? msgEl : $("upMsg"); if (el) el.textContent = t; };
  try {
    msg("Criando a versão leve para ouvir… 0%");
    const lame = await carregaLame();
    const C = window.AudioContext || window.webkitAudioContext, ctx = new C({ sampleRate: 44100 });
    const ab = await ctx.decodeAudioData(await file.arrayBuffer()); ctx.close?.();
    const ch = Math.min(2, ab.numberOfChannels), conv = d => { const o = new Int16Array(d.length); for (let i = 0; i < d.length; i++) { const v = Math.max(-1, Math.min(1, d[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; } return o; };
    const Lc = conv(ab.getChannelData(0)), Rc = ch > 1 ? conv(ab.getChannelData(1)) : null;
    const enc = new lame.Mp3Encoder(ch, 44100, 160), partes = [], bloco = 1152;
    for (let i = 0; i < Lc.length; i += bloco) {
      const b = ch > 1 ? enc.encodeBuffer(Lc.subarray(i, i + bloco), Rc.subarray(i, i + bloco)) : enc.encodeBuffer(Lc.subarray(i, i + bloco));
      if (b.length) partes.push(new Uint8Array(b));
      if (i % (bloco * 400) === 0) { msg("Criando a versão leve para ouvir… " + Math.round(i / Lc.length * 100) + "%"); await new Promise(r => setTimeout(r)); }
    }
    const fim = enc.flush(); if (fim.length) partes.push(new Uint8Array(fim));
    const mp3 = new Blob(partes, { type: "audio/mpeg" }), nome = file.name.replace(/\.[^.]+$/, "") + " (para ouvir).mp3";
    const path = "faixas/" + id + "/ouvir/" + Date.now() + "-" + nome.replace(/[^\w.\-]+/g, "_");
    msg("Enviando a versão leve…");
    const snap = await uploadBytesResumable(sref(st, path), mp3, { contentType: "audio/mpeg" });
    const url = await getDownloadURL(snap.ref); AUDIO_LOCAL[url] = new File([mp3], nome, { type: "audio/mpeg" });
    const f = S.faixas.find(x => x.id === id);
    const arquivos = [...(f?.arquivos || []), { nome, tipo: "ouvir", path, url, tam: mp3.size, de: masterPath }];
    await updateDoc(doc(fs, "faixas", id), { arquivos }); if (f) { f.arquivos = arquivos; pubVitrine(id, f); atualizaAprovs(id); if (editId === id) { renderArq(f); renderTr(); } }
    msg(""); toast("Versão leve pronta: " + tam(mp3.size) + ", no lugar de " + tam(file.size) + ".");
  } catch (x) { msg("Não consegui criar a versão leve: " + (x.message || x) + ". A master foi salva normalmente."); }
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-leve]"); if (!b || !S.canEdit || !editId) return;
  const f = S.faixas.find(x => x.id === editId), a = (f?.arquivos || [])[+b.dataset.leve]; if (!a) return;
  b.disabled = true; b.textContent = "Criando…";
  try { let file = AUDIO_LOCAL[a.url]; if (!file) { const r = await baixaArq(a.url); if (!r.ok) throw 0; file = new File([await r.blob()], a.nome, { type: "audio/wav" }); } await geraLeve(f.id, file, a.path, $("upMsg")); }
  catch (x) { b.disabled = false; b.textContent = "Criar versão leve"; toast("Não consegui abrir a master guardada: " + (x.message || x)); }
});

// ---------- Preencher os dados da faixa dentro do app (o mesmo formulário do produtor) ----------
function abreDados(f) {
  const el = $("dadosSheet"); if (!el || !f) return;
  el.innerHTML = `<form class="pane" id="dForm" novalidate><h3>Dados da faixa</h3><p class="dica" style="margin-top:0">${esc(f.titulo || "")}. Preencha o que você já tem. Quando pedir os dados ao produtor, ele verá tudo isto preenchido e só completa ou corrige.</p>${formDadosHTML(preDaFaixa(f))}
    <div class="acts" style="position:sticky;bottom:0;background:var(--bg);padding:10px 0"><button type="submit" class="btn pri">Salvar dados</button><button type="button" class="btn" id="dadosFecha">Cancelar</button></div></form>`;
  el.classList.add("open"); el.scrollTop = 0;
}
document.addEventListener("click", e => {
  if (e.target.id === "dadosEu" && S.canEdit && editId) { abreDados(S.faixas.find(x => x.id === editId)); return; }
  if (e.target.id === "dadosFecha") { $("dadosSheet").classList.remove("open"); $("dadosSheet").innerHTML = ""; }
});
document.addEventListener("submit", async e => {
  if (e.target.id !== "dForm" || !$("dadosSheet")?.contains(e.target)) return; e.preventDefault();
  const f = S.faixas.find(x => x.id === editId); if (!f || !S.canEdit) return;
  const r = lerFormDados(); const b = e.target.querySelector("[type=submit]"); b.disabled = true; b.textContent = "Salvando…";
  try { await aplicaPedido({ faixa: f.id, resposta: r, arquivos: [] }); $("dadosSheet").classList.remove("open"); $("dadosSheet").innerHTML = ""; }
  catch (x) { b.disabled = false; b.textContent = "Salvar dados"; toast("Não deu certo: " + (x.code || x.message)); }
});

// ---------- Andamento: anotações de cada música (o que ouvi, o que precisa mudar, o que foi feito) ----------
// decisões de cada etapa: [rótulo, etapa de destino, extras]
function decisoes(f) {
  const e = +f.etapa || 0, depoisAprov = f.topou === "sim" ? 5 : 4;
  return ({
    0: [["Arquivos recebidos: vai para a Curadoria", 1]],
    1: [["Vai para pós-produção", 2], ["Aprovada sem ajustes", depoisAprov], ["Reter: não aprovada", E_RET, { motivo: "audio" }]],
    2: [["Pós-produção pronta: ouvir de novo", 3]],
    3: [["Aprovada", depoisAprov], ["Precisa de mais ajustes", 2], ["Reter: não ficou boa", E_RET, { motivo: "audio" }]],
    4: [["Artista topou lançar", 5, { topou: "sim" }], ["Artista não topou", E_RET, { motivo: "artista", topou: "nao" }]],
    5: [["Mandar para o artista aprovar tudo", 6]],
    6: [["Artista aprovou: enviar à ONErpm", E_ONE], ["Artista pediu ajuste no áudio", 2], ["Artista pediu ajuste no lançamento", 5]],
    7: [["Já está no ar", E_LANC]],
    9: [["Tentar de novo: volta para pós-produção", 2], ["Retomar a conversa com o artista", 4]]
  })[e] || [];
}
function renderHist(f) {
  const el = $("hist"); if (!el) return;
  if (!f) { el.innerHTML = `<p class="dica">Salve a faixa primeiro para escrever as anotações.</p>`; return; }
  const H = (f.historico || []).slice().sort((a, b) => (b.em || 0) - (a.em || 0)), D = decisoes(f), r = f.retida || {};
  el.innerHTML = (+f.etapa === E_RET ? `<div class="ajb"><b>Retida${r.motivo === "artista" ? ": o artista não topou" : r.motivo === "audio" ? ": áudio não aprovado" : ""}</b><span>Separada das músicas em trabalho${r.em ? " desde " + fmt(isoD(new Date(r.em))) : ""}${r.de != null ? ", vinha de " + esc(ETAPAS[r.de] || "") : ""}.${r.texto ? " " + esc(r.texto.length > 160 ? r.texto.slice(0, 160) + "…" : r.texto) : ""}</span></div>` : "") +
    (S.canEdit ? `<p class="dica" style="margin:0 0 4px">Etapa atual: <b>${esc(ETAPAS[+f.etapa] || "")}</b>. Escreva o que aconteceu, se quiser, e toque na decisão.</p><textarea id="hTxt" rows="3" placeholder="Como está a música: o que você ouviu, o que precisa mudar, o que foi feito…"></textarea>
    <div class="decs">${D.map(([t, para, x], k) => `<button type="button" class="btn${k === 0 ? " pri" : ""}${para === E_RET ? " ret" : ""}" data-dec="${k}">${esc(t)}</button>`).join("")}<button type="button" class="btn" data-dec="nota">Só anotar</button></div>
    <label class="chk" style="margin-top:4px"><input type="checkbox" id="hDiario" checked> Registrar também no Diário</label>` : "") +
    (H.length ? H.map(h => `<div class="hist${h.auto ? " auto" : ""}"><div class="hh"><b>${fmt(isoD(new Date(h.em)))}</b> às ${String(new Date(h.em).getHours()).padStart(2, "0")}h${String(new Date(h.em).getMinutes()).padStart(2, "0")}${h.de != null && h.para != null ? `<span class="pill${h.para === E_RET ? " aj" : ""}">${esc(ETAPAS[h.de] || "")} → ${esc(ETAPAS[h.para] || "")}</span>` : ""}${h.ajuste ? `<span class="pill ${h.ajuste === "marcado" ? "aj" : ""}">${h.ajuste === "marcado" ? "Retida" : "Liberada"}</span>` : ""}${h.autor ? `<span style="color:var(--mut)">${esc(h.autor.split("@")[0])}</span>` : ""}</div>${h.texto ? `<p>${esc(h.texto)}</p>` : ""}</div>`).join("") : `<p class="dica">Nenhuma anotação ainda.</p>`);
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-dec]"); if (!b || !S.canEdit || !editId) return;
  const f = S.faixas.find(x => x.id === editId); if (!f) return;
  const texto = ($("hTxt").value || "").trim(), dec = b.dataset.dec === "nota" ? null : decisoes(f)[+b.dataset.dec];
  if (!dec && !texto) { toast("Escreva a anotação antes."); return; }
  const de = +f.etapa, para = dec ? dec[1] : null, x = dec?.[2] || {};
  const h = { em: Date.now(), autor: (auth.currentUser?.email || "").toLowerCase(), texto, ...(para !== null && para !== de ? { de, para } : {}) };
  const up = { historico: [...(f.historico || []), h] };
  if (para !== null) { up.etapa = para;
    if (para === E_RET) up.retida = { em: Date.now(), de, motivo: x.motivo || "", texto };
    if (para === E_ONE && !f.enviado) up.enviado = hoje();
    if (para === E_LANC && !f.data) up.data = hoje();
    if (x.topou) up.topou = x.topou; }
  document.querySelectorAll("[data-dec]").forEach(y => y.disabled = true);
  try {
    await updateDoc(doc(fs, "faixas", f.id), up); Object.assign(f, up);
    if (para !== null) { pubVitrine(f.id, f); $("fEtapa").value = para; if (x.topou) $("fTopou").value = x.topou; }
    if ($("hDiario")?.checked || (para !== null && para !== de)) logAuto(f.titulo + (para !== null && para !== de ? " passou para " + ETAPAS[para] + (dec ? " (" + dec[0].split(":")[0].toLowerCase() + ")" : "") : "") + (texto ? (para !== null ? ". " : ": ") + texto : "") + (texto && /[.!?]$/.test(texto) ? "" : "."));
    renderHist(f); render(); toast(para !== null && para !== de ? "Foi para " + ETAPAS[para] + "." : "Anotação salva.");
  } catch (y) { document.querySelectorAll("[data-dec]").forEach(z => z.disabled = false); toast("Não deu certo: " + (y.code || y.message)); }
});
// ---------- Migração para o fluxo novo (uma vez por faixa) ----------
// antigo: 0 Origem, 1 Curadoria, 2 Pós, 3 Aprovação, 4 Preparação (enviado = ONErpm), 5 Lançado, e a marca "ajuste"
async function migraFluxo() {
  const L = S.faixas.filter(f => f.fluxo !== 2); if (!L.length) { render(); return; }
  for (const f of L) {
    const e = +f.etapa || 0; let n = e === 5 ? E_LANC : e === 4 ? (f.enviado ? E_ONE : 5) : e === 3 ? 3 : Math.max(1, e);
    const up = { etapa: n, fluxo: 2 };
    if (f.ajuste) { up.etapa = E_RET; up.retida = { em: f.ajuste.em || Date.now(), de: n, motivo: "audio", texto: f.ajuste.texto || "" }; up.ajuste = null; }
    try { await updateDoc(doc(fs, "faixas", f.id), up); Object.assign(f, up); pubVitrine(f.id, f); } catch (x) { console.warn("migração", f.id, x); }
  }
  render();
}
let histAntes = "";
document.addEventListener("click", async e => {
  if (e.target.id === "hDesf") { $("hTxt").value = histAntes; e.target.hidden = true; $("hMsg").textContent = "Texto original de volta."; return; }
  if (e.target.id !== "hOrg" || !S.canEdit) return;
  const T = $("hTxt"), txt = T.value.trim(); if (!txt) { $("hMsg").textContent = "Escreva ou dite alguma coisa antes."; return; }
  const b = e.target; b.disabled = true; b.textContent = "Organizando…";
  try { const m = await modeloIA(); const r = await m.generateContent(txt); const out = (r.response.text() || "").trim();
    if (out) { histAntes = T.value; T.value = out; $("hDesf").hidden = false; $("hMsg").textContent = "Confira. Se não gostar, toque em Desfazer."; } }
  catch (x) { $("hMsg").textContent = "Não consegui organizar: " + (x.message || x); }
  b.disabled = false; b.textContent = "Organizar texto";
});



// ---------- Trocar um arquivo já enviado (o antigo e a versão leve dele saem) ----------
async function trocaArquivo(id, idx, file, msgEl) {
  const diz = t => { const el = msgEl && document.body.contains(msgEl) ? msgEl : $("upMsg"); if (el) el.textContent = t; };
  const f = S.faixas.find(x => x.id === id); if (!f) return;
  const L = f.arquivos || [], velho = L[idx]; if (!velho) return;
  const tipo = velho.tipo || "master";
  const novo = await sobeArquivo(id, file, tipo, p => diz("Enviando o novo arquivo… " + Math.round(p * 100) + "%"));
  const sai = L.filter((x, k) => k === idx || (velho.path && x.de === velho.path));
  const arquivos = L.filter(x => !sai.includes(x)); arquivos.splice(Math.min(idx, arquivos.length), 0, novo);
  await updateDoc(doc(fs, "faixas", id), { arquivos }); f.arquivos = arquivos;
  sai.forEach(x => { if (x.path) deleteObject(sref(st, x.path)).catch(() => {}); });
  pubVitrine(id, f); if (editId === id) { renderArq(f); renderTr(); } atualizaAprovs(id);
  logAuto((TIPO[tipo] || "Arquivo") + " trocado: " + f.titulo + ".");
  diz(""); toast((TIPO[tipo] || "Arquivo") + " trocado.");
  if (tipo === "master" && !/mp3|mpeg|aac|m4a/i.test(file.type + file.name)) geraLeve(id, file, novo.path, msgEl);
}
document.addEventListener("change", async e => {
  const inp = e.target.closest?.("[data-troca]"); if (!inp || !S.canEdit || !editId) return;
  const file = inp.files[0]; if (!file) return;
  try { await trocaArquivo(editId, +inp.dataset.troca, file, $("upMsg")); } catch (x) { toast("Não deu certo: " + (x.code || x.message)); }
});

// a música que esperava arquivos vai sozinha para a Curadoria quando chega o primeiro áudio
async function chegouArquivo(f) {
  const h = { em: Date.now(), autor: (auth.currentUser?.email || "").toLowerCase(), texto: "Áudio recebido.", de: 0, para: 1, auto: true };
  try { await updateDoc(doc(fs, "faixas", f.id), { etapa: 1, historico: [...(f.historico || []), h] }); f.etapa = 1; if (editId === f.id) { $("fEtapa").value = 1; renderHist(f); } logAuto(f.titulo + " passou para Curadoria (áudio recebido)."); } catch (x) {}
}
