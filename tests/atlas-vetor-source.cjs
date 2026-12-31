const fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../css/integro-atlas-vetor-base.css"),"utf8");
const section=name=>{const start="/* AV-BASE:BEGIN "+name+" */",end="/* AV-BASE:END "+name+" */";if(source.indexOf(start)<0||source.indexOf(end)<0)throw Error("Seção Atlas + Vetor ausente: "+name);return source.split(start)[1].split(end)[0];};
module.exports={source,section};
