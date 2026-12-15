const fs=require("node:fs"),http=require("node:http"),host="127.0.0.1";
const server=http.createServer((q,s)=>{
 if(q.headers.host!==host+":"+server.address().port||!["GET","HEAD"].includes(q.method)){s.writeHead(403);return s.end()}
 if(q.url==="/favicon.ico"){s.writeHead(204);return s.end()}
 if(!["/Crescent-Bay.html","/"].includes(q.url)){s.writeHead(404);return s.end()}
 s.writeHead(200,{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store"})
 fs.createReadStream(__dirname+"/../Crescent-Bay.html").pipe(s)
})
server.listen(0,host,()=>console.log("http://"+host+":"+server.address().port+"/Crescent-Bay.html#5"))
