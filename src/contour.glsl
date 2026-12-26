#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D ids,info,details,curves;
uniform int hasDetails,transparentSea,finalOutput;
uniform sampler2D paint;
uniform vec2 extent,origin,tileOffset;
uniform float height,scale,px;
uniform ivec4 flags, selectId;
out vec4 pixel;
ivec2 uv(int i){return ivec2(i&255,i>>8);}
int wrapX(int x){int w=int(extent.x);return (x+w)%w;}
uint segment(ivec2 c){
 if(c.y<0||c.y>=int(extent.y)-1)return 0u;
 if(flags.w==0&&(c.x<0||c.x>=int(extent.x)-1))return 0u;
 return texelFetch(curves,ivec2(wrapX(c.x),c.y),0).r;
}
uvec4 at(ivec2 p){
 if(p.y<0||p.y>=int(extent.y))return uvec4(0);
 if(p.x<0||p.x>=int(extent.x)){
   if(flags.w==0)return uvec4(0);p.x=wrapX(p.x);
 }
 uint id=texelFetch(ids,p,0).r;
 uvec4 a=uvec4(id,texelFetch(info,uv(int(id)),0).rgb);
 if(hasDetails!=0){uint v=texelFetch(details,p,0).r;if(v!=0u)a.w=v-1u;}
 if(selectId.z==3)a.x=uint(1+p.y*int(extent.x)+p.x);
 return a;
}
// Keep intersections and half-open cell ownership in sync with contour.ts.
vec2 transform(uint code,vec2 z,out vec4 h,out vec2 flip,out float run) {
 uint type=code&15u;
 vec2 ab=vec2((code>>4)&127u,(code>>11)&127u)/128.;
 vec2 m=(vec2((code>>18)&127u,(code>>25)&127u)-64.)/32.;
 flip=vec2((type&1u)!=0u?-1.:1.,(type&2u)!=0u?-1.:1.);
 run=1.;
 if(type>=4u){
   z=.5+flip*(z-.5);
   ab=.5+flip.yx*(ab-.5);
   m*=flip.x*flip.y;
   run=ab.x+ab.y;
   m=vec2(run,-run)*(1.+m)/(1.-m);
   z=vec2((z.x-z.y+ab.x)/run,z.x+z.y);
 }else if(type==2u)z=z.yx;
 float delta=ab.y-ab.x;
 h=vec4(ab.x,m.x,3.*delta-2.*m.x-m.y,-2.*delta+m.x+m.y);
 return z;
}
float cubic(vec4 h,float t){return h.x+t*(h.y+t*(h.z+t*h.w));}
vec4 arms(uint code){
 uvec4 v=uvec4(code>>4,code>>11,code>>18,code>>25)&127u;
 return (vec4(max(v,uvec4(1u)))-64.)/64.*vec4(notEqual(v,uvec4(0)));
}
ivec2 resolveCell(vec2 q) {
 ivec2 c=ivec2(floor(q-.5));
 uint code=segment(c);
 if(code==0u)return ivec2(floor(q));
 vec2 d=q-.5-vec2(c),flip;vec4 h;float run;
 if((code&15u)==3u){
   vec4 m=arms(code);
   vec2 z=d-.5;
   return c+ivec2(z.x>=abs(z.y)*(z.y<0.?m.x:m.z),z.y>=abs(z.x)*(z.x<0.?m.w:m.y));
 }
 vec2 r=transform(code,d,h,flip,run);
 bool side=r.y>=cubic(h,r.x);
 uint type=code&15u;
 if(type==1u)return c+ivec2(d.x>=.5,side);
 if(type==2u)return c+ivec2(side,d.y>=.5);
 vec2 z=.5+flip*(d-.5),bit=vec2(0.);
 if(r.x<=0.||r.x>=1.||side)
   bit=vec2(z.x>=.5||z.x>=z.y,z.y>=.5||z.y>z.x);
 return c+ivec2(.5+flip*(bit-.5));
}
uvec4 sampleId(vec2 q){return at(resolveCell(q));}
bool focused(uvec4 a,int id){
 if(id<=0||a.z!=1u)return false;
 if(selectId.z==1)return int(a.y)==id;
 if(selectId.z==2)return int(texelFetch(info,uv(int(a.x)),0).a)==id;
 return int(a.x)==id;
}
// Ignore province seams within the same territory.
float rim(vec2 q,uint territory){
 float zoom=scale/px;
 float radius=mix(1.25,4.05,smoothstep(.18,1.65,zoom));
 float strength=0.,hits=0.;
 for(int i=0;i<12;i++){
   float angle=float(i)*.5235987756;
   vec2 dir=vec2(cos(angle),sin(angle))/zoom;
   uvec4 edge=sampleId(q+dir*(radius+.48));
   if(edge.z==1u&&edge.w==territory)continue;
   hits+=1.;
   float lo=radius-.52,hi=radius+.48;
   if(strength<.95){
     for(int j=0;j<3;j++){
       float mid=(lo+hi)*.5;
       uvec4 other=sampleId(q+dir*mid);
       if(other.z==1u&&other.w==territory)lo=mid;else hi=mid;
     }
     strength=max(strength,clamp(radius+.48-(lo+hi)*.5,0.,1.));
   }
 }
 return strength*(1.-.5*smoothstep(6.,12.,hits));
}
vec4 fillColor(uvec4 a,float shore,float strip){
 bool land=a.z==1u;
 if(!land && transparentSea!=0)return vec4(0.);
 int index=land?int(a.w):(a.z==3u?65535:65534);
 vec4 swatch=texelFetch(paint,uv(index),0);vec3 c=swatch.rgb;
 if(land&&swatch.a<.5)c=mix(vec3(.995,.986,.958),c,strip);
 if(land&&shore>0.){
   vec3 ink=dot(c,vec3(.25,.6,.15))>.33?vec3(.16,.158,.145):vec3(.98,.94,.86);
   c=mix(c,ink,shore);
 }
 if(focused(a,selectId.x))c=mix(c,vec3(1.),.09);
 return vec4(c,1.);
}
vec4 stroke(uvec4 a,uvec4 b,float d,bool grid){
 if(a.x==b.x&&a.w==b.w)return vec4(0.);
 if(a.z!=1u&&b.z!=1u)return vec4(0.);
 if(selectId.z==3&&a.z==1u&&b.z==1u){
   uint w=uint(extent.x),i=a.x-1u,j=b.x-1u;
   grid=texelFetch(ids,ivec2(i%w,i/w),0).r==texelFetch(ids,ivec2(j%w,j/w),0).r;
 }
 bool coast=a.z!=1u||b.z!=1u,political=a.w!=b.w;
 bool state=flags.y!=0&&a.y!=b.y;
 bool outlined=(focused(a,selectId.x)!=focused(b,selectId.x))||(focused(a,selectId.y)!=focused(b,selectId.y));
 float halo=outlined?clamp(1.42*px+.5-d,0.,1.):0.;
 // 大洲轮廓和海岸共用同一条曲线。w 只用于陆地采样，沿用 0.1 的单侧笔宽与墨色。
 if(coast){
   float coverage=finalOutput!=0?(.86*px+.5-d):(.93+.42-d/px);
   return vec4(0.,halo,0.,.47*clamp(coverage,0.,1.));
 }
 // Keep national borders separate from internal lines at junctions.
 if(political){
   float coverage=clamp(.50*px+.5-d,0.,1.);
   return vec4(coverage,halo,0.,0.);
 }
 float alpha=state?.43:grid?(scale/px>=7.?.16:0.):flags.x==1?.31:0.;
 float halfWidth=state?.53:grid?.35:.355;
 float detail=clamp(scale/px,.18,1.);
 alpha*=state?max(.42,detail):max(.24,detail);
 float amount=clamp(halfWidth*px+.5-d,0.,1.)*alpha;
 return vec4(0.,halo,amount,0.);
}
vec4 paintSample(uvec4 a,vec4 line,float strip){
 vec4 c=fillColor(a,line.w,strip);
 if(a.z!=1u)return c;
 if(line.z>line.x){
   float dark=1.-smoothstep(.24,.48,dot(c.rgb,vec3(.25,.6,.15)));
   vec3 ink=vec3(.115,.108,.102)+vec3(.69,.65,.58)*dark;
   c.rgb=mix(c.rgb,ink,line.z);
 }else{
   // Opaque core on both sides. Only the outer pixel blends with land.
   c.rgb=mix(c.rgb,vec3(62.,52.,46.)/255.,line.x);
 }
 c.rgb=mix(c.rgb,vec3(.83,.29,.115),line.y*.94);
 return c;
}
// 求三次曲线上的最近点（含端点）。隔壁格与本格只取最大覆盖，交界处不会叠线。
vec4 localInk(vec2 q,ivec2 c){
 vec2 d=q-.5-vec2(c);
 uint code=segment(c);
 if(code==0u)return vec4(0.);
 if((code&15u)==3u){
   // 每条半边从一个锁定的交点出发，交点附近取所有相邻笔画的最大覆盖。
   vec4 m=arms(code);vec2 z=d-.5;vec4 line=vec4(0.);
   for(int k=0;k<4;k++){
     if(((code>>uint(4+7*k))&127u)==0u)continue;
     vec2 dir=k==0?vec2(m.x,-1.):k==1?vec2(1.,m.y):k==2?vec2(m.z,1.):vec2(-1.,m.w);
     float dist=length(z-dir*clamp(dot(z,dir)/dot(dir,dir),0.,.5))*scale;
     if(dist>2.*px)continue;
     ivec2 a=ivec2(k==1,k==2),b=ivec2(k!=3,k!=0);
     line=max(line,stroke(at(c+a),at(c+b),dist,false));
   }
   return line;
 }
 vec2 flip;vec4 h;float run;
 vec2 r=transform(code,d,h,flip,run);
 uint type=code&15u;
 float t=clamp(r.x,0.,1.);
 for(int j=0;j<3;j++){
   float slope=h.y+t*(2.*h.z+3.*h.w*t);
   t=clamp(t-((t-r.x)*run*run+(cubic(h,t)-r.y)*slope)/(run*run+slope*slope),0.,1.);
 }
 float dist=length(vec2((t-r.x)*run,cubic(h,t)-r.y))*scale;
 if(type>=4u)dist*=.70710678;
 if(dist>2.*px)return vec4(0.);
 ivec2 a,b;
 if(type==1u){a=ivec2(t>=.5,0); b=a+ivec2(0,1);}
 else if(type==2u){a=ivec2(0,t>=.5);b=a+ivec2(1,0);}
 else{
   a=ivec2(lessThan(flip,vec2(0.)));
   b=a+ivec2(flip)*ivec2(t*run>=h.x,t*run<h.x);
 }
 return stroke(at(c+a),at(c+b),dist,false);
}
void main(){
 vec2 q=origin+(tileOffset+vec2(gl_FragCoord.x,height-gl_FragCoord.y))/scale;
 if(q.y<0.||q.y>=extent.y||(flags.z==0&&(q.x<0.||q.x>=extent.x))){
   pixel=transparentSea==1?vec4(0.):vec4(.945,.934,.90,1.);return;
 }
 float zoom=scale/px;
 // 旋转采样用于填充抗锯齿。远景同样求解三次边，按屏幕覆盖率合成线宽。
 vec2 o=vec2(.375,.125)/scale,j=vec2(-o.y,o.x);
 uvec4 a=sampleId(q-o),b=sampleId(q+o),c=sampleId(q-j),d=sampleId(q+j);
 vec4 line=vec4(0.);
 if(zoom<4.&&finalOutput==0){
   uvec4 center=sampleId(q);
   for(int k=0;k<8;k++){
     vec2 dir=k==0?vec2(1,0):k==1?vec2(0,1):k==2?vec2(-1,0):k==3?vec2(0,-1):
       k==4?vec2(.707,.707):k==5?vec2(-.707,.707):k==6?vec2(-.707,-.707):vec2(.707,-.707);
     uvec4 other=sampleId(q+dir*(1.12/zoom));
     vec4 s=stroke(center,other,0.,false);
     line.xyz+=s.xyz;
     if(s.w>0.){
       // 只在跨过陆水边界时细分采样。多个方向命中同一海岸时取最近距离。
       float lo=0.,hi=1.12;
       if(center.z==1u){
         for(int i=0;i<4;i++){
           float mid=.5*(lo+hi);
           if(sampleId(q+dir*(mid/zoom)).z==1u)lo=mid;else hi=mid;
         }
       }else hi=0.;
       line.w=max(line.w,.47*clamp(.93+.42-.5*(lo+hi),0.,1.));
     }
   }
   vec4 core=max(stroke(a,b,0.,false),stroke(c,d,0.,false));
   line.w=max(line.w,core.w);
   line.xyz=line.xyz*vec3(.22,.32,.22)+core.xyz*vec3(.26,.28,.26);
   line.xyz=min(line.xyz,vec3(.68,1.,.48));
 }else{
   ivec2 root=ivec2(floor(q-.5));
   vec2 rel=q-.5-vec2(root);
   if(zoom<4.){
     // 大图保留屏幕笔宽，但用最终像素到原始三次边的距离计算覆盖。
     // 在缩小的世界视图中一笔可能跨过数个栅格，完整搜索落入笔宽的格子。
     float reach=(.86*px+.8)/scale;
     ivec2 lo=ivec2(floor(rel-reach)),hi=ivec2(floor(rel+reach));
     for(int j=lo.y;j<=hi.y;j++){
       for(int i=lo.x;i<=hi.x;i++){
         vec2 gap=max(abs(rel-vec2(i,j)-.5)-.5,vec2(0.));
         if(dot(gap,gap)<=reach*reach)line=max(line,localInk(q,root+ivec2(i,j)));
       }
     }
   }else{
     ivec2 stepDir=ivec2(rel.x<.5?-1:1,rel.y<.5?-1:1);
     vec2 gap=min(rel,1.-rel)*zoom;
     for(int i=0;i<4;i++){
       if(((i&1)!=0&&gap.x>2.)||((i&2)!=0&&gap.y>2.))continue;
       line=max(line,localInk(q,root+stepDir*ivec2(i&1,i>>1)));
     }
   }
   // 只有显式的像素覆盖或像素模式才需要同块内部边线。
   if(hasDetails!=0||selectId.z==3){
     ivec2 p=resolveCell(q);
     uvec4 middle=at(p);
     for(int k=0;k<4;k++){
       vec2 dir=k==0?vec2(1,0):k==1?vec2(0,1):k==2?vec2(-1,0):vec2(0,-1);
       ivec2 n=resolveCell(q+dir*(1.25/zoom));
       if(any(notEqual(n,p))&&texelFetch(ids,ivec2(wrapX(p.x),p.y),0).r==texelFetch(ids,ivec2(wrapX(n.x),n.y),0).r){
         uvec4 other=at(n);
         if(middle.w!=other.w||zoom>=7.||selectId.x>0||selectId.y>0){
           float e=abs(length(q-vec2(p)-.5)-length(q-vec2(n)-.5));
           float dist=e*(length(q-vec2(p)-.5)+length(q-vec2(n)-.5))*.5/length(vec2(p-n))*scale;
           line=max(line,stroke(middle,other,dist,true));
         }
       }
     }
   }
 }
 // 在三岔口取较强的一笔。靠海一侧的水色和透明度不参与海岸着墨。
 if(line.w>=max(line.x,line.z))line.xz=vec2(0.);
 else line.w=0.;
 float strip=1.;
 if(a.z==1u&&a.w==b.w&&a.w==c.w&&a.w==d.w&&texelFetch(paint,uv(int(a.w)),0).a<.5)strip=rim(q,a.w);
 pixel=.25*(paintSample(a,line,strip)+paintSample(b,line,strip)+paintSample(c,line,strip)+paintSample(d,line,strip));
}
