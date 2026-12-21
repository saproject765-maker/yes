// Tiny pixel-art studio. Every coordinate is in the room's native pixel grid.
const themes=[
 ['#50304b','#96604e','#ffca67','#bb7653','#783c52'],
 ['#30325d','#4e538a','#a898ff','#655582','#433375'],
 ['#1e354f','#32587b','#65dbff','#496381','#263f66'],
 ['#20414b','#336666','#63edbd','#4e7472','#245666'],
 ['#633c62','#a5597d','#ff9aca','#b47078','#753b71'],
 ['#4c2e47','#814458','#ffab79','#95504b','#673050'],
 ['#43375c','#725775','#ffbe65','#956456','#604050'],
 ['#43315a','#774373','#ff87a4','#806080','#553055'],
 ['#294249','#477063','#ffd673','#9b7155','#315953'],
 ['#333468','#655090','#c1a1ff','#77567a','#52377c'],
 ['#232c59','#3d4886','#7bb8ff','#49568a','#28386b']
]
const ink='#111329',night='#1a1b34',shadow='#15112978',cream='#ffdfad',gold='#ffbd52',white='#f4edff'
let ctx,seed
function target(canvas){ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false}
function rect(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(Math.floor(x),Math.floor(y),w,h)}
function edge(x,y,w,h,c,outline=ink){rect(x-1,y-1,w+2,h+2,outline);rect(x,y,w,h,c)}
function step(x,y,w,h,c){rect(x+2,y,w-4,h,c);rect(x,y+2,w,h-4,c);rect(x+1,y+1,w-2,h-2,c)}
function disc(x,y,rx,ry,c){
 for(let j=-ry;j<=ry;j++){const d=Math.round(rx*Math.sqrt(1-j*j/(ry*ry)));rect(x-d,y+j,2*d+1,1,c)}
}
function light(x,y,r,c){
 const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,c+'65');g.addColorStop(1,c+'00');rect(x-r,y-r,r*2,r*2,g)
}
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
function sprite(x,y,rows,pal,s=1){
 rows.forEach((row,j)=>[...row].forEach((b,i)=>{if(pal[b])rect(x+i*s,y+j*s,s,s,pal[b])}))
}
const symbols=[
 ['a...a...a','aa.aaa.aa','aaaaaaaaa','.aaaaaaa.','.abacaba.','.aaaaaaa.','.........','.bbbbbbb.'],
 ['.aaa.aaa.','aaaaaaaaa','aacaaabaa','acccaaaca','aacaaabaa','aaa...aaa','aa.....aa'],
 ['.....aa..','..a..a.a.','.a..aa..a','a...a...a','.a.aa..a.','..aa..a..','..a......'],
 ['....a....','...aaa...','.aaaaaaa.','a.......a','a.bb.bb.a','a.......a','.aaaaaaa.','..a...a..'],
 ['.....aaa.','....aaaaa','...aaaab.','..aaaab..','...aab...','.cc......','acc......','aa.......'],
 ['aaaa.aaaa','abbaaabba','aaabaaaba','abbaaabba','aaabaaaba','abbaaabba','aaaa.aaaa','....a....'],
 ['...aaa...','.aaaaaaa.','.aa...aa.','aaa.b.aaa','aaa...aaa','.aaaaaaa.','.aa.a.aa.','...aaa...'],
 ['..a...a..','...aaa...','a.aaaaa.a','.aaabaa..','aaaabaaaa','.aaabaa..','a.aaaaa.a','...aaa...'],
 ['..aaaaa..','.aabbbaa.','aabbabbaa','aabababaa','aabababaa','aabbabbaa','.aabbbaa.','..aaaaa..'],
 ['.......aa','....aaaaa','.aaaaaaba','aaaabaaba','.aaaaaaba','..aa.aaaa','..aa...aa','...aa....'],
 ['......aaa','....aaaba','...aabbaa','.aaaaaaa.','aaa.aaa..','...a.a...','.bb..a...','bb.......']
]
function symbol(i,x,y,s=1){sprite(x,y,symbols[i],{a:themes[i][2],b:ink,c:white},s)}
function backdrop(i,w){
 const [wall,trim,accent,floor,rug]=themes[i]
 seed=733+i*9
 rect(0,0,w,84,wall)
 // Panelled back wall, ceiling trim, baseboards and staggered floorboards
 for(let x=1;x<w;x+=16){
   rect(x,2,1,36,shadow);rect(x+1,3,1,34,'#ffffff0d')
   rect(x+3,5,12,30,'#ffffff05')
 }
 rect(0,0,w,4,night);rect(0,4,w,2,trim);rect(0,6,w,2,shadow)
 rect(0,37,w,6,night);rect(0,37,w,2,trim);rect(0,42,w,42,floor)
 const tile=[2,3,7,10].includes(i)
 for(let y=42;y<83;y+=tile?10:6){
   rect(0,y,w,1,'#170f2f6b')
   for(let x=tile?0:rand(24)-24;x<w;x+=tile?18:25){
     rect(x,y+1,1,tile?10:6,'#170d2c55')
     rect(x+1,y+1,tile?17:24,1,'#ffdab922')
     if(rand(3)===0)rect(x+1,y+1,tile?17:24,tile?9:5,'#2013341c')
     if(!tile)rect(x+2+rand(8),y+2+rand(3),5+rand(9),1,'#40153530')
   }
 }
 rect(0,42,w,3,shadow)
 rect(1,1,3,82,night);rect(w-4,1,3,82,night)
 rect(4,3,1,76,trim);rect(w-5,3,1,76,trim)
 rect(0,80,w,4,night);rect(1,80,w-2,1,trim)
 rect(2,2,w-4,8,'#090c2338')
 const x=w/2-34
 step(x,50,68,27,shadow);step(x,49,68,27,rug)
 rect(x+2,51,64,1,accent+'70');rect(x+2,73,64,1,accent+'70')
 for(const a of [x+2,x+65])rect(a,52,1,21,accent+'70')
 for(let j=0;j<10;j++){rect(x-1,53+j*2,1,1,accent+'80');rect(x+68,53+j*2,1,1,accent+'80')}
 for(let j=0;j<6;j++)rect(x+7+j*10,71,3,1,accent+'65')
}
function windowView(x,y,w,h,day=false){
 edge(x-1,y-1,w+2,h+2,'#5a5375')
 const colors=day?['#86488a','#c56396','#ff997a','#ffd995']:['#262451','#433e96','#7064bd','#e7829e']
 for(let j=0;j<4;j++)rect(x,y+Math.floor(h*j/4),w,Math.ceil(h/4),colors[j])
 for(let k=0;k<w/3;k++)rect(x+rand(w),y+rand(9),1,1,'#ffffff95')
 disc(x+w-8,y+6,3,3,day?'#ffed98':'#ffe7cc')
 if(!day)disc(x+w-6,y+5,2,2,colors[0])
 for(let j=0;j<w-5;j+=5){
   const v=3+rand(9)
   rect(x+j,y+h-v,6,v,'#292652')
   for(let t=0;t<v-1;t+=3)for(let p=1;p<=3;p+=2)rect(x+j+p,y+h-v+1+t,1,1,rand(2)?'#ffcf75':'#6ca0da')
 }
 for(let j=x+10;j<x+w;j+=12)rect(j,y,2,h,night)
 rect(x,y+8,w,1,night);rect(x-2,y+h,w+4,2,'#a28b95');rect(x-2,y+h+2,w+4,1,ink)
 light(x+w/2,y+11,19,day?'#ff9161':'#8094ff')
}
function plant(x,y,s=1){
 ctx.save();ctx.translate(x,y);ctx.scale(s,s)
 disc(0,0,8,2,shadow)
 edge(-4,-8,9,8,'#ab5261');rect(-3,-6,5,6,'#f38f68');rect(-5,-9,11,2,cream)
 sprite(-8,-24,['.......ggg.......','...gg..glg.......','..glgg.glg...gg..','..gllgggmg..glgg.','...gmggmmg.gllg..','...gmmgmmggllgg..','gg..gmgmmgmmgg...','glgg.gggmgmg..ggg','ggllggggggggggllg','.gmmlgggmgmlllmg.','...gmmggmgmmggg..','..ggggggggggg....','.glmmgggmggllgg..','ggggg..ggg.gmllg.','.......gg....ggg.'],{g:'#23505a',m:'#37a278',l:'#91de86'})
 ctx.restore()
}
function books(x,y,w=19,n=3){
 edge(x,y,w,n*9+2,'#573041')
 const colors=['#e2826a','#6f9dbc','#cf5d73','#e5b468','#9284b2','#54ad9a']
 for(let j=0;j<n;j++){
   const top=y+j*9+1
   rect(x+1,top,w-2,8,'#312239')
   for(let t=2;t<w-3;t+=3){
     const h=4+rand(4)
     rect(x+t,top+8-h,2,h,colors[rand(colors.length)])
     rect(x+t,top+9-h,2,1,'#fff0a970')
   }
   rect(x,top+8,w,1,'#c67952')
 }
 rect(x-1,y-1,w+2,2,'#e5a472')
}
function lamp(x,y){
 disc(x,y,5,1,shadow);rect(x-1,y-22,2,22,ink);rect(x-3,y-1,6,1,'#bc8070')
 rect(x-4,y-26,9,4,'#f1ab53');rect(x-5,y-23,11,5,'#ffd56f');rect(x-5,y-19,11,2,'#fff3bc')
 light(x,y-19,19,'#ffac35')
}
function chart(x,y,w=24,h=15){
 edge(x,y,w,h,'#e6bc85');rect(x+1,y+1,w-2,h-2,'#f4dec2')
 for(let j=0;j<4;j++){const a=x+3+j*5;rect(a,y+h-5-j*2,3,3+j*2,['#db6166','#e5965e','#5b9c98','#508e79'][j])}
 rect(x+2,y+h-2,w-4,1,'#8a6556')
}
function picture(i,x,y){
 edge(x,y,15,15,'#aa8268');rect(x+1,y+1,13,13,night);symbol(i,x+3,y+4)
}
function easel(x,y){
 rect(x+3,y-24,2,24,ink);rect(x+16,y-24,2,24,ink)
 edge(x,y-26,21,21,'#f7d7a0')
 rect(x+1,y-25,19,19,'#f28a87');rect(x+1,y-25,19,6,'#b169a3');disc(x+14,y-17,3,3,'#ffe69a')
 for(let j=0;j<19;j++){
   const h=Math.max(2,10-Math.abs(j-6),8-Math.abs(j-16))
   rect(x+1+j,y-6-h,1,h,'#685287');rect(x+1+j,y-6-Math.ceil(h/2),1,Math.ceil(h/2),'#34375e')
 }
 edge(x-2,y-5,25,2,'#ba704d')
}
function rack(x,y,w=15){
 edge(x,y,w,31,'#505678')
 for(let j=0;j<5;j++){
  rect(x+1,y+2+j*6,w-2,5,ink);rect(x+2,y+3+j*6,w-8,1,'#424567')
  rect(x+w-5,y+3+j*6,2,1,j%2?'#59ffd2':'#33bfff');rect(x+3,y+5+j*6,6,1,'#323960')
 }
 light(x+w-3,y+15,10,'#2289e9')
}
function plinth(x,y,w){
 rect(x-1,y+5,w+3,4,shadow);edge(x,y,w,7,'#414263');rect(x-1,y-1,w+2,3,'#9691ac')
 rect(x+2,y+3,w-4,1,'#282743')
}
function arcade(x,y){
 edge(x+2,y,15,30,'#312447');edge(x,y,19,5,'#b95897');rect(x+2,y+1,15,2,'#ffce70')
 edge(x+3,y+7,13,10,'#242150')
 sprite(x+6,y+9,['.x...x.','..xxx..','.xxxxx.','xx.x.xx','xxxxxxx','.x...x.'],{x:'#55e1d2'})
 edge(x,y+18,19,4,'#635297');rect(x+4,y+16,2,4,ink);rect(x+3,y+15,3,3,'#ff6860')
 rect(x+12,y+19,2,1,'#fb8b77');rect(x+15,y+19,2,1,gold);rect(x+8,y+25,3,2,'#e58370')
}
function sofa(x,y,c){
 disc(x+15,y+3,17,4,shadow)
 edge(x,y-13,31,16,c);rect(x+2,y-12,27,2,'#ffca9e60')
 rect(x+2,y-5,27,2,shadow);rect(x+2,y-3,27,4,'#ffc8c735')
 edge(x-1,y-7,4,10,c);edge(x+27,y-7,4,10,c);rect(x+15,y-12,1,13,shadow)
 edge(x+5,y-9,6,5,'#ebac65');rect(x+6,y-8,4,1,cream)
}
function decorate(i,w){
 const a=themes[i][2]
 if(i===0){
   windowView(37,10,57,24);windowView(163,10,57,24)
   books(9,19,20,3);books(227,11,20,4)
   plant(33,52);plant(221,52)
   sofa(51,54,'#995067');lamp(91,52)
   disc(65,67,15,4,shadow);disc(65,64,14,4,ink);disc(65,62,14,4,'#df9756')
   rect(60,60,6,3,cream);rect(70,60,3,3,'#fffded')
   chart(103,21,24,13);picture(0,136,16)
   for(const k of [100,156]){rect(k,6,1,10,ink);rect(k-3,15,7,3,gold);rect(k-2,18,5,1,cream);light(k,18,14,gold)}
   plinth(180,54,24);rect(183,47,18,8,'#855759');rect(183,47,18,2,'#c88464')
   sprite(187,36,['gggggggggg','g.gggggg.g','g.ggwwgg.g','gggggggggg','..gggggg..','...gggg...','....gg....','....gg....','...gggg...','..bbbbbb..'],{g:gold,w:white,b:ink})
   plant(170,66);plant(20,73);plant(239,73)
 }else if(i===1){
   arcade(10,21);picture(1,33,19);windowView(85,11,28,21);plant(111,58)
   edge(9,60,17,9,'#d38360');rect(10,61,15,2,cream);rect(14,65,7,1,night)
   plinth(96,65,20);sprite(99,57,['.aaaa....aaaa.','aaaaaaaaaaaaaa','aabaaabbaaaaba','abbbaabbaaabaa','aabaaabbaabaaa','aaaa......aaaa'],{a:'#e6e5f5',b:ink})
 }else if(i===2){
   rack(9,17);rack(26,21,12);rack(100,10,18)
   edge(49,20,31,14,night)
   for(let j=0;j<5;j++){rect(51+j%3*3,22+j*2,6+rand(11),1,j%2?a:'#e586dc')}
   for(let j=0;j<3;j++){rect(8,56+j*3,13+j*3,1,'#2d2c4e');rect(21+j*3,53,1,4+j*3,'#2d2c4e')}
   plant(110,68)
 }else if(i===3){
   picture(3,30,19);windowView(82,10,24,21)
   for(const x of [10,99]){
     plinth(x,48,18);edge(x+2,21,14,25,'#194050')
     rect(x+3,22,12,23,'#328e8d');rect(x+4,23,2,21,'#8effe2')
     symbol(3,x+5,29);rect(x+1,19,16,3,'#7e9caa')
     for(let j=0;j<7;j++)rect(x+4+rand(9),25+rand(19),1,1,'#afffec')
     light(x+9,35,16,'#5fe2b5')
   }
   plant(26,70)
 }else if(i===4){
   windowView(38,14,38,20,true);easel(94,53)
   books(9,22,19,2);plant(18,65)
   for(let j=0;j<4;j++){const x=93+j*6;edge(x,60-j%2*3,4,6,['#71dcfc','#ff9065',gold,'#c78aff'][j]);rect(x,60-j%2*3,4,1,cream)}
   for(let j=0;j<4;j++){rect(80+j%2*5,18+Math.floor(j/2)*6,4,5,['#ffdc7c','#c5ffe3','#aef','#fe88bf'][j])}
 }else if(i===5){
   books(8,18,28,4);books(90,9,29,5);windowView(46,18,32,16,true)
   plant(19,73);lamp(82,43)
   for(let j=0;j<5;j++){edge(97+j%2*3,66-j*3,12,2,j%2?'#bb5d61':'#7a6395');rect(98+j%2*3,67-j*3,10,1,cream)}
 }else if(i===6){
   edge(10,19,26,19,'#583c55')
   for(const x of [13,21,29]){rect(x,22,4,4,a);rect(x+2,26,1,7,cream);rect(x-1,32,6,3,'#ff8275')}
   plinth(93,48,24);picture(6,53,19)
   for(let t=0;t<2;t++){
    const x=101+t*9,y=30+t*9
    for(let j=0;j<8;j++)rect(x+Math.round(6*Math.cos(j*.785))-1,y+Math.round(6*Math.sin(j*.785))-1,3,3,gold)
    disc(x,y,5,5,gold);disc(x,y,2,2,ink)
   }
   plant(17,65);plant(108,71)
 }else if(i===7){
   picture(7,31,19);arcade(9,20);windowView(82,9,29,19,true)
   plinth(93,50,24)
   for(let j=0;j<3;j++){
    const x=96+j*7
    edge(x,32,4,16,'#b0cddb');rect(x,39+j,4,9-j,['#fe7a98','#89f2a7','#ffc368'][j]);rect(x-1,31,6,2,white)
   }
   plant(108,74)
 }else if(i===8){
   chart(79,14,29,18)
   edge(10,23,24,27,'#344658');edge(12,25,20,22,'#75848a');disc(22,36,7,7,ink);disc(22,36,5,5,'#c0c4ad');rect(21,30,2,12,ink);rect(16,35,12,2,ink)
   for(let j=0;j<6;j++){
    const x=j<3?12+j*6:78+j*6,y=j<3?64:56
    for(let k=0;k<2+j%3;k++){rect(x,y-k*3,6,3,'#ad632f');rect(x,y-k*3,6,2,gold);rect(x+1,y-k*3,3,1,'#fff7a5')}
   }
   plant(90,45)
 }else if(i===9){
   windowView(43,13,40,20);picture(9,14,19);sofa(9,55,'#564778')
   edge(91,11,25,9,'#742147');rect(93,13,21,5,'#cc3b63')
   sprite(95,13,['x...xxx.x.x.xxx','x....x..x.x.x..','x....x..x.x.xx.','x....x..x.x.x..','xxx.xxx..x..xxx'],{x:'#ffe1d8'})
   light(102,15,14,'#ff4f8a')
   edge(99,29,10,10,'#c894a2');disc(104,34,4,4,ink);disc(104,34,2,2,a)
   rect(103,40,2,18,ink);for(let j=0;j<8;j++){rect(103-j,54+j,2,2,ink);rect(104+j,54+j,2,2,ink)}
   plant(20,74)
 }else{
   windowView(9,13,34,24);rack(47,18,12);rack(109,15,9)
   plinth(82,51,23)
   sprite(86,21,['...r...','..rrr..','..www..','..wbw..','.wbbbw.','.wwwww.','.wwwww.','rrwwwrr','r.www.r','r.bbb.r','..yyy..','...y...'],{r:'#ff646a',w:white,b:'#325583',y:gold},2)
   light(93,44,12,'#ff9f53');plant(18,65)
 }
}
// Original rear-view desk and matching pixel portrait.
function avatar(a){
 const c=node('canvas',undefined,'avatar')
 c.width=c.height=24
 target(c)
 const i=Math.max(0,officeOf(a)),accent=themes[i][2]
 const skin=['#ffc28c','#db926a','#efad80'][(i+(a.variant||0))%3]
 rect(0,0,24,24,themes[i][0])
 rect(0,17,24,7,themes[i][1])
 sprite(1,1,[
  '........kkkkkk........',
  '......kkhhhlhhkk......',
  '.....khhllhhhhhhk.....',
  '....khllllhhhhhhhk....',
  '...khhhhhhhhhhhhhhk...',
  '...khhhhhhhhhhshhhk...',
  '...khhhhhhssshsshhk...',
  '..kkhhhsssssssssshkk..',
  '..kahhssssssssssshak..',
  '..kahssskksssskkssak..',
  '..kahssskksssskkssak..',
  '..kkhssssssssssssskk..',
  '....kssbbssssssbbsk...',
  '.....kssssskksssskk...',
  '......kkssssssskk.....',
  '.....kaakkssskkaak....',
  '....kaaawkkkkkwaaak...',
  '...kaaaaawwwwwaaaaak..',
  '..kaakaaawwwwwaaakaak.',
  '..kaakaaawwwwwaaakaak.',
  '..kaakaaawwwwwaaakaak.',
  '..kaakaaawwwwwaaakaak.'],{k:ink,h:['#884556','#484266','#ab583c'][(i+(a.variant||0))%3],l:'#f09676',a:accent,s:skin,b:'#e98370',w:white})
 return c
}
function workstation(cx,y,i,person,frame){
 const accent=themes[i][2],work=person?.state==='Working',phase=frame%4
 const x=cx-21
 disc(cx,y+18,23,5,shadow)
 edge(x+1,y+5,5,14,'#5e3943');edge(x+36,y+5,5,14,'#5e3943')
 edge(x,y,42,10,'#ac6051');rect(x,y,42,7,'#efab70');rect(x,y,42,1,'#ffe4a6')
 rect(x+2,y+9,38,1,'#7c4148')
 // Monitor and illuminated keyboard
 rect(cx-9,y+2,11,2,ink);rect(cx-5,y-2,3,5,ink)
 edge(cx-16,y-14,23,15,'#46455f');rect(cx-15,y-13,21,12,ink)
 rect(cx-14,y-12,19,10,work?'#184956':'#252e54')
 for(let j=0;j<4;j++)rect(cx-13+(j%2)*2,y-11+j*2,4+(j*3+(work?phase:0))%10,1,work?['#8effcb','#50e3fc','#ffd886','#8effcb'][j]:accent+'85')
 rect(cx+3,y,2,1,work?'#8effcf':accent)
 edge(cx+9,y-8,9,12,'#393955');rect(cx+10,y-7,7,10,night);rect(cx+11,y-6,5,1,accent)
 disc(cx+13,y-2,2,2,accent);rect(cx+12,y-3,3,3,'#272e53')
 edge(cx-11,y+5,15,3,night);for(let j=0;j<7;j++)rect(cx-10+j*2,y+6,1,1,'#8b8eab')
 rect(cx-20,y+2,4,4,white);rect(cx-20,y+2,4,1,'#785543')
 if(work)light(cx-5,y-7,19,'#42ffde')
 // Desk chair
 disc(cx+2,y+23,10,2,shadow);rect(cx+1,y+14,2,9,ink);rect(cx-4,y+22,13,1,ink)
 for(let j=-4;j<=8;j+=6)rect(cx+j,y+22,2,2,ink)
 step(cx-6,y+13,17,6,ink)
 if(person){
   const variant=i+(person.variant||0)
   const bob=work&&phase===2?1:0
   const hair=['#71374a','#393461','#ba6746','#513366'][variant%4]
   const skin=['#ffba84','#c37a5c','#f5b07f'][variant%3]
   edge(cx-5,y+5,14,11,accent)
   for(let hand=0;hand<2;hand++){
     const dx=cx+(hand?8:-10),dy=y+5+(work?(phase+hand)%2:4)
     edge(dx,dy,5,5,accent);rect(dx,dy-1,4,3,skin)
   }
   const h=y-7-bob
   step(cx-8,h,19,16,ink);step(cx-7,h+1,17,14,hair)
   rect(cx-8,h+8,3,5,skin);rect(cx-6,h+10,3,4,skin);rect(cx-7,h+8,1,2,ink)
   rect(cx-5,h+2,8,2,'#ffffff30');rect(cx+2,h-1,4,3,hair)
   rect(cx-4,h,11,2,night);rect(cx-4,h+1,2,9,night);rect(cx-4,h+1,1,8,accent)
   edge(cx-5,h+7,5,6,ink);rect(cx-4,h+8,3,4,accent)
 }
 step(cx-4,y+11,14,10,ink);rect(cx-2,y+12,10,7,'#424768');rect(cx-1,y+12,8,1,accent)
 rect(cx-1,y+15,8,3,'#292f50');rect(cx-7,y+14,3,2,ink);rect(cx+10,y+14,3,2,ink)
}

const spriteBuffer=document.createElement('canvas')
spriteBuffer.width=48;spriteBuffer.height=42
function drawDesk(i,a,x,y,scale){
 const dest=ctx
 target(spriteBuffer)
 ctx.clearRect(0,0,48,42)
 workstation(24,16,i,a?.state==='Open'?null:a,tick)
 ctx=dest
 ctx.drawImage(spriteBuffer,Math.round(x-24*scale),Math.round(y-16*scale),Math.round(48*scale),Math.round(42*scale))
}
const deskLayout={
 1:[[64,45]],
 2:[[34,44],[94,44]],
 3:[[23,47],[64,43],[105,47]],
 4:[[29,29],[88,29],[43,55],[101,55]],
 5:[[42,29],[86,29],[22,55],[64,55],[106,55]]
}
themes.push(['#233955','#447078','#86e6ed','#4c556e','#315953'])
symbols.push(symbols[0])
