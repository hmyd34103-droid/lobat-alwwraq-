const socket=io();let state=null,myHand=[],selected=new Set(),isHost=false;
const $=id=>document.getElementById(id);
function notice(t){$("notice").textContent=t;setTimeout(()=>{if($("notice").textContent===t)$("notice").textContent=""},3500)}
function name(){return $("name").value.trim()||"لاعب"}
$("create").onclick=()=>socket.emit("createRoom",{name:name(),mode:$("mode").value});
$("join").onclick=()=>socket.emit("joinRoom",{name:name(),code:$("code").value.trim()});
$("copy").onclick=()=>navigator.clipboard?.writeText(state.code).then(()=>notice("تم نسخ الرمز"));
$("start").onclick=()=>socket.emit("startGame");
$("drawDeck").onclick=()=>socket.emit("draw","deck");
$("drawDiscard").onclick=()=>socket.emit("draw","discard");
$("meld").onclick=()=>socket.emit("meld",[...selected]);
$("discard").onclick=()=>{if(selected.size!==1)return notice("اختار ورقة واحدة للرمي");socket.emit("discard",[...selected][0]);selected.clear()};
$("send").onclick=sendChat;$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter")sendChat()});
function sendChat(){const v=$("chatInput").value.trim();if(v){socket.emit("chat",v);$("chatInput").value=""}}
document.querySelectorAll("[data-team]").forEach(b=>b.onclick=()=>socket.emit("setTeam",b.dataset.team));
socket.on("joined",d=>{isHost=d.host;$("entry").classList.add("hidden");$("room").classList.remove("hidden");$("roomCode").textContent=d.code;notice("دخلت الغرفة بنجاح")});
socket.on("notice",notice);socket.on("kicked",()=>{notice("تم إخراجك من الغرفة");location.reload()});
socket.on("chat",m=>{const el=document.createElement("div");el.className="msg";const b=document.createElement("b");b.textContent=m.name+": ";el.append(b,document.createTextNode(m.message));$("messages").append(el);$("messages").scrollTop=$("messages").scrollHeight});
socket.on("state",s=>{state=s;myHand=s.myHand||[];$("roomCode").textContent=s.code;$("status").textContent=s.status==="playing"?`الجولة ${s.round} — ${s.mode==="evil"?"خبيثة":"عادية"}`:s.message;
$("teams").classList.toggle("hidden",s.players.length!==4||s.status!=="lobby");$("start").classList.toggle("hidden",!isHost||s.status!=="lobby");
$("players").innerHTML="";s.players.forEach(p=>{const row=document.createElement("div");row.className="player";const label=document.createElement("span");label.textContent=`${p.name} ${p.id===s.hostId?"👑":""} — ${p.team||"بدون فريق"} — أوراق: ${p.handCount} — نقاط: ${p.score} — فوز: ${p.wins}`;row.append(label);if(isHost&&p.id!==s.hostId&&s.status==="lobby"){const k=document.createElement("button");k.textContent="طرد";k.onclick=()=>socket.emit("kick",p.id);row.append(k)}$("players").append(row)});
$("game").classList.toggle("hidden",s.status!=="playing");$("drawCount").textContent=`${s.drawCount} ورقة`;
$("topDiscard").textContent=s.discardTop?(s.discardTop.joker?"🃏":s.discardTop.value+s.discardTop.suit):"—";
$("table").innerHTML="";(s.table||[]).forEach(g=>{const box=document.createElement("div");box.className="meldgroup";g.cards.forEach(c=>{const span=document.createElement("span");span.textContent=c.joker?"🃏":c.value+c.suit;box.append(span)});$("table").append(box)});
renderHand();
});
function renderHand(){$("hand").innerHTML="";myHand.forEach(c=>{const el=document.createElement("div");el.className="card"+(["♥","♦"].includes(c.suit)?" red":"")+(selected.has(c.id)?" selected":"");const top=document.createElement("span");top.textContent=c.joker?"🃏":c.value;const big=document.createElement("span");big.className="big";big.textContent=c.joker?"★":c.suit;el.append(top,big);el.onclick=()=>{selected.has(c.id)?selected.delete(c.id):selected.add(c.id);renderHand()};$("hand").append(el)})}
