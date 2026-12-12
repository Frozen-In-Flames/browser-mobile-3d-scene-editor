// Minimal 3D math: vectors, matrices (column-major, WebGL convention).
export const V = {
  add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],
  sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],
  scale:(a,s)=>[a[0]*s,a[1]*s,a[2]*s],
  dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
  cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
  len:a=>Math.hypot(a[0],a[1],a[2]),
  norm:a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return[a[0]/l,a[1]/l,a[2]/l];},
  lerp:(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t],
};
export function matIdentity(){return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);}
export function matMul(a,b){const o=new Float32Array(16);
  for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;}
export function matPerspective(fovy,aspect,near,far){const f=1/Math.tan(fovy/2),o=new Float32Array(16);
  o[0]=f/aspect;o[5]=f;o[10]=(far+near)/(near-far);o[11]=-1;o[14]=2*far*near/(near-far);return o;}
export function matLookAt(eye,target,up){const z=V.norm(V.sub(eye,target)),x=V.norm(V.cross(up,z)),y=V.cross(z,x);
  const o=matIdentity();o[0]=x[0];o[4]=x[1];o[8]=x[2];o[1]=y[0];o[5]=y[1];o[9]=y[2];o[2]=z[0];o[6]=z[1];o[10]=z[2];
  o[12]=-V.dot(x,eye);o[13]=-V.dot(y,eye);o[14]=-V.dot(z,eye);return o;}
export function matTRS(pos,rot,scale){ // rot: euler XYZ radians
  const cx=Math.cos(rot[0]),sx=Math.sin(rot[0]),cy=Math.cos(rot[1]),sy=Math.sin(rot[1]),cz=Math.cos(rot[2]),sz=Math.sin(rot[2]);
  const rx=new Float32Array([1,0,0,0, 0,cx,sx,0, 0,-sx,cx,0, 0,0,0,1]);
  const ry=new Float32Array([cy,0,-sy,0, 0,1,0,0, sy,0,cy,0, 0,0,0,1]);
  const rz=new Float32Array([cz,sz,0,0, -sz,cz,0,0, 0,0,1,0, 0,0,0,1]);
  let m=matMul(rz,matMul(ry,rx));
  for(let c=0;c<3;c++)for(let r=0;r<3;r++)m[c*4+r]*=scale[c];
  m[12]=pos[0];m[13]=pos[1];m[14]=pos[2];return m;}
export function matNormal(m){ // inverse-transpose of upper 3x3, returned as mat4
  const a=m[0],b=m[4],c=m[8],d=m[1],e=m[5],f=m[9],g=m[2],h=m[6],i=m[10];
  const A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C||1;
  const o=matIdentity();
  o[0]=A/det;o[4]=-(b*i-c*h)/det;o[8]=(b*f-c*e)/det;
  o[1]=B/det;o[5]=(a*i-c*g)/det;o[9]=-(a*f-c*d)/det;
  o[2]=C/det;o[6]=-(a*h-b*g)/det;o[10]=(a*e-b*d)/det;return o;}
export function transformPoint(m,p){return[
  m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12],
  m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13],
  m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]];}
export function quatToEuler(q){ // [x,y,z,w] -> XYZ euler
  const [x,y,z,w]=q;
  const m00=1-2*(y*y+z*z),m10=2*(x*y+z*w),m20=2*(x*z-y*w),m21=2*(y*z+x*w),m22=1-2*(x*x+y*y);
  return [Math.atan2(m21,m22),Math.asin(Math.max(-1,Math.min(1,-m20))),Math.atan2(m10,m00)];}
