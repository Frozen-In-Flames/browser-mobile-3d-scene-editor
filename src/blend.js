// .blend file subset parser (clean-room, from the documented block/SDNA format).
// Coverage: file version, block inventory, Object names/types/transforms,
// Mesh names and vertex/face counts when the struct exposes them, Material,
// Camera and Light names. It does NOT reconstruct geometry, modifiers, nodes,
// animation, or packed data. See README coverage table.
const TYPE_SIZES={char:1,uchar:1,short:2,ushort:2,int:4,uint:4,long:8,ulong:8,
  int64_t:8,uint64_t:8,float:4,double:8,void:0};

export function parseBlend(bytes){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const magic=new TextDecoder().decode(bytes.subarray(0,7));
  if(magic!=='BLENDER')throw new Error('Not a .blend file (bad magic)');
  const ptrSize=bytes[7]===0x2D?8:4; // '-' = 64-bit, '_' = 32-bit
  const little=bytes[8]===0x76; // 'v' little-endian, 'V' big-endian
  const version=new TextDecoder().decode(bytes.subarray(9,12));
  const u32=o=>dv.getUint32(o,little),i32=o=>dv.getInt32(o,little);
  const blocks=[];let off=12;
  while(off+16<=bytes.length){
    const code=new TextDecoder().decode(bytes.subarray(off,off+4)).replace(/\0/g,'');
    const size=u32(off+4);
    const headerLen=16+ptrSize; // code,size,old-address(ptr),sdna-index,count
    const sdnaIndex=u32(off+8+ptrSize),count=u32(off+12+ptrSize);
    blocks.push({code,size,sdnaIndex,count,dataOffset:off+headerLen});
    off+=headerLen+size;
    if(code==='ENDB')break;
  }
  // Parse SDNA from DNA1 block
  const dna=blocks.find(b=>b.code==='DNA1');
  if(!dna)throw new Error('.blend has no DNA1 block');
  let p=dna.dataOffset;
  const tag=()=>new TextDecoder().decode(bytes.subarray(p,p+4));
  if(tag()!=='SDNA')throw new Error('Malformed DNA1 block');
  p+=4;
  const readNames=()=>{ // expects NAME/TYPE tag, count, null-terminated strings, 4-align
    const t=tag();p+=4;const n=u32(p);p+=4;const names=[];
    for(let i=0;i<n;i++){let end=p;while(bytes[end]!==0)end++;
      names.push(new TextDecoder().decode(bytes.subarray(p,end)));p=end+1;}
    p=Math.ceil(p/4)*4;return {t,names};};
  const names=readNames().names;
  const types=readNames().names;
  if(tag()!=='TLEN')throw new Error('Malformed SDNA: expected TLEN');
  p+=4;const typeLens=types.map(()=>{const v=dv.getUint16(p,little);p+=2;return v;});
  p=Math.ceil(p/4)*4;
  if(tag()!=='STRC')throw new Error('Malformed SDNA: expected STRC');
  p+=4;const structCount=u32(p);p+=4;
  const structs=[];
  for(let i=0;i<structCount;i++){
    const typeIdx=dv.getUint16(p,little),fieldCount=dv.getUint16(p+2,little);p+=4;
    const fields=[];
    for(let f=0;f<fieldCount;f++){
      const ft=dv.getUint16(p,little),fn=dv.getUint16(p+2,little);p+=4;
      fields.push({type:types[ft],name:names[fn]});
    }
    structs.push({type:types[typeIdx],fields});
  }
  const fieldSize=(f)=>{
    if(f.name.startsWith('*')||f.name.includes('(*'))return ptrSize;
    let arr=1;const m=f.name.match(/\[(\d+)\](?:\[(\d+)\])?/);
    if(m)arr=+m[1]*(m[2]?+m[2]:1);
    const base=TYPE_SIZES[f.type]??typeLens[types.indexOf(f.type)]??ptrSize;
    return base*arr;};
  const fieldOffsets=(struct)=>{
    const map=new Map();let o=0;
    for(const f of struct.fields){map.set(f.name.replace(/\[.*\]/,''),{offset:o,field:f});o+=fieldSize(f);}
    return map;};
  const readString=(o,max)=>{let end=o;while(end<o+max&&bytes[end]!==0)end++;
    return new TextDecoder().decode(bytes.subarray(o,end));};
  // ID name offset derived from the file's own SDNA ID struct definition
  const idStruct=structs.find(s=>s.type==='ID');
  const idNameOffset=idStruct?fieldOffsets(idStruct).get('name')?.offset??ptrSize*2:ptrSize*2;
  const idName=(blockData)=>readString(blockData+idNameOffset,66).replace(/^[A-Z][A-Z]/,'');
  const result={version,ptrSize,littleEndian:little,blocks:blocks.length,
    blockCodes:{},objects:[],meshes:[],materials:[],cameras:[],lights:[]};
  for(const b of blocks)result.blockCodes[b.code]=(result.blockCodes[b.code]||0)+1;
  const OBJECT_TYPES={0:'empty',1:'mesh',2:'curve',3:'surface',4:'meta',5:'font',
    6:'armature',7:'lattice',10:'light',11:'camera',12:'speaker',13:'lightprobe',14:'gpencil'};
  for(const b of blocks){
    const struct=structs[b.sdnaIndex];if(!struct)continue;
    const fields=fieldOffsets(struct);
    const structSize=typeLens[types.indexOf(struct.type)]||0;
    for(let i=0;i<b.count;i++){
      const base=b.dataOffset+i*structSize;
      if(struct.type==='Object'){
        const get=(name)=>fields.get(name);
        const f32arr=(name,n)=>{const f=get(name);if(!f)return null;
          return Array.from({length:n},(_,k)=>dv.getFloat32(base+f.offset+k*4,little));};
        const typeField=get('type');
        result.objects.push({name:idName(base),
          type:typeField?OBJECT_TYPES[dv.getInt16(base+typeField.offset,little)]||'unknown':'unknown',
          location:f32arr('loc',3),rotation:f32arr('rot',3),
          scale:f32arr('scale',3)||f32arr('size',3)});
      }else if(struct.type==='Mesh'){
        const countField=['totvert','verts_num'].map(n=>fields.get(n)).find(Boolean);
        const faceField=['totface','totpoly','faces_num'].map(n=>fields.get(n)).find(Boolean);
        result.meshes.push({name:idName(base),
          vertexCount:countField?i32(base+countField.offset):null,
          faceCount:faceField?i32(base+faceField.offset):null,
          countFieldUsed:countField?countField.field.name:null});
      }else if(struct.type==='Material')result.materials.push({name:idName(base)});
      else if(struct.type==='Camera')result.cameras.push({name:idName(base)});
      else if(struct.type==='Lamp'||struct.type==='Light')result.lights.push({name:idName(base)});
    }
  }
  return result;
}
