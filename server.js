const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const rooms = new Map();
const SUITS = ["♠", "♥", "♦", "♣"];
const VALUES = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];

function makeDeck() {
  const deck = [];
  // رزمـتان عاديتان، مع جوكرين فقط بالمجموع
  for (let pack=0; pack<2; pack++) {
    for (const suit of SUITS) for (const value of VALUES) {
      deck.push({id: crypto.randomUUID(), suit, value, joker:false});
    }
  }
  deck.push({id: crypto.randomUUID(), joker:true, value:"JOKER"});
  deck.push({id: crypto.randomUUID(), joker:true, value:"JOKER"});
  return shuffle(deck);
}
function shuffle(a) {
  for (let i=a.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
  return a;
}
function points(card) {
  if (card.joker) return 0;
  if (card.value==="A") return 1;
  if (["J","Q","K"].includes(card.value)) return 10;
  return Number(card.value);
}
function publicState(room) {
  return {
    code: room.code, hostId: room.hostId, status: room.status, mode: room.mode,
    round: room.round, maxRounds: 6, direction: "right",
    players: room.players.map(p=>({id:p.id,name:p.name,team:p.team,handCount:p.hand.length,score:p.score,wins:p.wins,won:p.won})),
    turnId: room.turnId, discardTop: room.discard[room.discard.length-1] || null,
    drawCount: room.draw.length, table: room.table, message: room.message
  };
}
function emitRoom(room) {
  for (const p of room.players) {
    io.to(p.id).emit("state", {...publicState(room), myHand: p.hand});
  }
}
function sendError(socket, msg) { socket.emit("notice", msg); }
function getRoom(socket) {
  const code = socket.data.roomCode;
  return code ? rooms.get(code) : null;
}
function validMeld(cards) {
  if (!Array.isArray(cards) || cards.length < 3) return false;
  const real = cards.filter(c=>!c.joker);
  if (!real.length) return false;
  const sameRank = real.every(c=>c.value===real[0].value) &&
    new Set(real.map(c=>c.suit)).size===real.length && cards.length<=4;
  if (sameRank) return true;
  const suit = real[0].suit;
  if (!real.every(c=>c.suit===suit)) return false;
  const vals = real.map(c=>c.value);
  const order = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];
  const idx = vals.map(v=>order.indexOf(v)).sort((a,b)=>a-b);
  // joker(s) may fill gaps; A may be low or high. Exact run validation is done by
  // checking that the smallest possible span can contain every card.
  if (idx.some(x=>x<0) || new Set(idx).size!==idx.length) return false;
  const jokers = cards.length-real.length;
  const span = idx[idx.length-1]-idx[0]+1;
  return span <= cards.length && (cards.length-span) <= jokers;
}
function handValue(hand) { return hand.reduce((s,c)=>s+points(c),0); }
function startRound(room) {
  const deck = makeDeck();
  room.table = [];
  room.discard = [];
  room.draw = deck;
  room.players.forEach((p,i)=>{ p.hand=[]; p.won=false; });
  // 14 each, dealer gets 15
  const dealer = room.dealerIndex || 0;
  for (let n=0;n<14;n++) for (let k=0;k<room.players.length;k++) room.players[(dealer+k)%room.players.length].hand.push(room.draw.pop());
  room.players[dealer].hand.push(room.draw.pop());
  room.discard.push(room.draw.pop());
  room.turnId = room.players[dealer].id;
  room.phase = "draw";
  room.status = "playing";
  room.message = `بدأت الجولة ${room.round}`;
}
function endRound(room, winner) {
  room.status = "roundover";
  room.players.forEach(p=>{
    if (p.id===winner.id) { p.wins++; p.won=true; }
    else {
      const hasMelded = p.melded;
      p.score += hasMelded ? handValue(p.hand) : 200;
    }
  });
  room.message = `${winner.name} فاز بالجولة`;
  room.dealerIndex = room.players.findIndex(p=>p.id===winner.id);
  emitRoom(room);
}
function nextPlayer(room) {
  const i=room.players.findIndex(p=>p.id===room.turnId);
  room.turnId=room.players[(i+1)%room.players.length].id;
  room.phase="draw";
}
io.on("connection", socket=>{
  socket.on("createRoom", ({name, mode="normal"})=>{
    const code = Math.random().toString(36).slice(2,7).toUpperCase();
    const player={id:socket.id,name:(name||"لاعب").slice(0,20),team:null,hand:[],score:0,wins:0,won:false,melded:false};
    const room={code,hostId:socket.id,players:[player],status:"lobby",mode,round:1,draw:[],discard:[],table:[],turnId:null,phase:"draw",dealerIndex:0,message:"بانتظار الأصدقاء"};
    rooms.set(code,room); socket.join(code); socket.data.roomCode=code;
    socket.emit("joined",{code,host:true}); emitRoom(room);
  });
  socket.on("joinRoom", ({code,name})=>{
    const room=rooms.get(String(code||"").toUpperCase());
    if(!room) return sendError(socket,"رمز الغرفة غير صحيح");
    if(room.status!=="lobby") return sendError(socket,"المباراة بدأت بالفعل");
    if(room.players.length>=4) return sendError(socket,"الغرفة مكتملة");
    room.players.push({id:socket.id,name:(name||"لاعب").slice(0,20),team:null,hand:[],score:0,wins:0,won:false,melded:false});
    socket.join(room.code); socket.data.roomCode=room.code;
    socket.emit("joined",{code:room.code,host:false}); emitRoom(room);
  });
  socket.on("setTeam", team=>{
    const room=getRoom(socket); if(!room||room.status!=="lobby") return;
    const p=room.players.find(x=>x.id===socket.id); if(p) p.team=team==="B"?"B":"A";
    emitRoom(room);
  });
  socket.on("startGame",()=>{
    const room=getRoom(socket); if(!room||room.hostId!==socket.id) return;
    if(room.players.length<2) return sendError(socket,"تحتاج لاعبين على الأقل");
    if(room.players.length===4 && room.players.some(p=>!p.team)) return sendError(socket,"اختاروا الفرق أولاً");
    room.round=1; room.players.forEach(p=>{p.score=0;p.wins=0;p.melded=false;});
    startRound(room); emitRoom(room);
  });
  socket.on("draw", source=>{
    const room=getRoom(socket); if(!room||room.status!=="playing"||room.turnId!==socket.id||room.phase!=="draw") return;
    let card;
    if(source==="discard") card=room.discard.pop();
    else card=room.draw.pop();
    if(!card) return sendError(socket,"ماكو ورق متاح للسحب");
    const p=room.players.find(x=>x.id===socket.id); p.hand.push(card); room.phase="play"; emitRoom(room);
  });
  socket.on("discard", cardId=>{
    const room=getRoom(socket); if(!room||room.status!=="playing"||room.turnId!==socket.id||room.phase!=="play") return;
    const p=room.players.find(x=>x.id===socket.id);
    const index=p.hand.findIndex(c=>c.id===cardId); if(index<0) return;
    const [card]=p.hand.splice(index,1); room.discard.push(card);
    if(p.hand.length===0) { endRound(room,p); return; }
    nextPlayer(room); emitRoom(room);
  });
  socket.on("meld", ids=>{
    const room=getRoom(socket); if(!room||room.status!=="playing"||room.turnId!==socket.id||room.phase!=="play") return;
    const p=room.players.find(x=>x.id===socket.id);
    const cards=ids.map(id=>p.hand.find(c=>c.id===id));
    if(cards.some(c=>!c)||!validMeld(cards)) return sendError(socket,"النزلة غير مطابقة للقواعد");
    const value=cards.reduce((s,c)=>s+points(c),0);
    const required=room.mode==="evil"?71:51;
    if(!p.melded && value<required) return sendError(socket,`لازم مجموع النزلة يكون ${required} أو أكثر`);
    cards.forEach(c=>p.hand.splice(p.hand.findIndex(x=>x.id===c.id),1));
    room.table.push({owner:p.id,cards, value}); p.melded=true;
    emitRoom(room);
  });
  socket.on("chat", message=>{
    const room=getRoom(socket); if(!room) return;
    const p=room.players.find(x=>x.id===socket.id);
    io.to(room.code).emit("chat",{name:p.name,message:String(message||"").slice(0,300)});
  });
  socket.on("kick", playerId=>{
    const room=getRoom(socket); if(!room||room.hostId!==socket.id) return;
    if(playerId===room.hostId) return;
    const target=room.players.find(p=>p.id===playerId); if(!target) return;
    io.to(playerId).emit("kicked"); io.sockets.sockets.get(playerId)?.leave(room.code);
    room.players=room.players.filter(p=>p.id!==playerId); emitRoom(room);
  });
  socket.on("disconnect",()=>{
    const room=getRoom(socket); if(!room) return;
    room.players=room.players.filter(p=>p.id!==socket.id);
    if(room.hostId===socket.id && room.players.length) room.hostId=room.players[0].id;
    if(!room.players.length) rooms.delete(room.code); else emitRoom(room);
  });
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`لعبة الورق تعمل على المنفذ ${PORT}`));
