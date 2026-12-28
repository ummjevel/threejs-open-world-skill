# 목·어깨 채움 조각 굽기: 옷마다 원래 짝이던 머리의 목 아래에서 살(마스크 B)인 삼각형만 골라 game/bustdata.js 로 적는다
import struct,json,numpy as np,io,base64
from PIL import Image, ImageDraw
exec(open('./closet/bust.py').read().split("res=[]")[0])
def rdw(b):
    h2=struct.unpack('<I',b[4:8])[0]; J=json.loads(b[8:8+h2]); q=8+h2; nv=J['nv']; al=lambda n:-(-n//4)*4; q+=al(nv*6)+al(nv*4)+al(nv*3)
    return np.frombuffer(b,np.uint8,nv*4,q).reshape(-1,4), np.frombuffer(b,np.uint8,nv*4,q+al(nv*4)).reshape(-1,4)

PAIR={'f001':'hf08','f003':'hf01','f004':'h_f004','f005':'h_f005','f006':'hf10','f007':'h_f007','f008':'h_f008','f009':'hf19','f011':'hf04','f012':'h_f012','f013':'hf02','f018':'h_f018','f019':'hf09','f020':'h_f020','f014':'hf17','f017':'hf07','f016':'hf05','f002':'hf06','f015':'h_f015','f110':'hf03',
 'm002':'hm19','m003':'hm14','m004':'hm05','m007':'h_m007','m008':'h_m008','m009':'hm17','m010':'hm07','m012':'hm04','m013':'hm02','m014':'h_m014','m016':'h_m016','m017':'hm17','m018':'hm13','m020':'hm08','m022':'h_m022','m023':'h_m023','m024':'h_m024','m025':'hm01','m026':'hm15','m027':'hm03','m104':'hm16','m107':'hm12','m112':'h_m112','m171':'hm11'}
im=Image.new('RGB',(8*200,6*215),(20,20,24)); d=ImageDraw.Draw(im); OUT={}; INFO={}
for K,(body,n) in enumerate(PAIR.items()):
    EY=161.5 if body[0]=='f' else 168.8; TOP=EY-(14.5 if body[0]=='f' else 12.6)
    b=open(D+n+'.bin','rb').read(); hl=struct.unpack('<I',b[4:8])[0]; H=json.loads(b[8:8+hl]); o=8+hl; B=b[o+H['bin'][0]:o+H['bin'][0]+H['bin'][1]]; J,P,U,N,T=rd(B); SI,SW=rdw(B)
    m=np.asarray(Image.open(io.BytesIO(b[o+H['m'][0]:o+H['m'][0]+H['m'][1]])).convert('RGB').resize((512,512),Image.BOX)).astype(float)/255
    g=[x for x in J['g'] if x[0]=='head'][0]; tr=T[g[3]//3:(g[3]+g[4])//3]
    cen=lambda t: m[min(511,int((1-U[t].mean(0)[1])*512)),min(511,int(U[t].mean(0)[0]*512))]
    low=[t for t in tr if P[t][:,2].max()<TOP]; keep=[t for t in low if body in ('f006','f009','f017','m009') or (cen(t)[2]>0.5 and cen(t)[0]<0.4)]
    # 그 옷의 살(몸 모델에서 마스크 B)도 함께 그려 맞물리는지 본다
    bb=open(D+'b_'+body+'.bin','rb').read(); h2=struct.unpack('<I',bb[4:8])[0]; H2=json.loads(bb[8:8+h2]); o2=8+h2; J2,P2,U2,N2,T2=rd(bb[o2+H2['bin'][0]:o2+H2['bin'][0]+H2['bin'][1]]); g2=[x for x in J2['g'] if x[0]=='body'][0]; t2=T2[g2[3]//3:(g2[3]+g2[4])//3]
    ox=(K%8)*200+100; oy=(K//8)*215; F=[(t,0) for t in t2 if P2[t][:,2].min()>EY-35 and abs(P2[t][:,0]).max()<16]+[(t,1) for t in keep]
    for t,k in sorted(F,key=lambda q:-(P2 if q[1]==0 else P)[q[0]][:,1].mean()):
        PP,NN=(P2,N2) if k==0 else (P,N); q=PP[t]; nn=NN[t].mean(0)/127; c=int(70+150*max(0,-nn[1])); d.polygon([(ox+v[0]*5.7,oy+(EY+1.5-v[2])*5.7) for v in q],fill=(c//3,c//2,c//2) if k==0 else (c,int(c*.75),int(c*.6)))
    d.text((ox-95,oy+4),body+' '+n+' '+str(len(keep)),fill=(255,255,255))
    # 색을 가져올 자리: 그 옷 그림의 살(마스크 B)에서, 가슴 앞 살과 색이 가장 비슷하고 주변이 고른 곳
    bi=lambda k: np.asarray(Image.open(io.BytesIO(bb[o2+H2[k][0]:o2+H2[k][0]+H2[k][1]])).convert('RGB').resize((256,256),Image.BOX)).astype(float)/255
    C,Mk=bi('c'),bi('m'); v2=np.unique(t2); px=lambda v: (min(255,max(0,int((1-U2[v][1])*256))),min(255,max(0,int(U2[v][0]%1*256))))
    skin=[v for v in v2 if Mk[px(v)][2]>0.85]; chest=[v for v in skin if P2[v][2]>EY-34 and abs(P2[v][0])<9 and -P2[v][1]>0]; ref=np.mean([C[px(v)] for v in (chest if len(chest)>5 else skin)],axis=0); R=4; bestc=None
    for y in range(R,256-R,2):
        for x in range(R,256-R,2):
            if Mk[y,x,2]<0.9 or Mk[y-R:y+R+1,x-R:x+R+1,2].min()<0.8: continue
            w=C[y-R:y+R+1,x-R:x+R+1].reshape(-1,3); e=np.abs(w.mean(0)-ref).max()+w.std(0).max()*0.8
            if bestc is None or e<bestc[0]: bestc=(e,(x+.5)/256,1-(y+.5)/256)
    INFO[body]=(len(chest),round(bestc[0],3)) if bestc else (len(chest),None)
    if not keep or not bestc: continue
    u=np.unique(np.array(keep)); mp={v:i for i,v in enumerate(u)}; ix=np.array([[mp[v] for v in t] for t in keep]).reshape(-1)
    OUT[body]=[np.round(P[u]*100).astype(int).reshape(-1).tolist(),N[u].reshape(-1).tolist(),SI[u].reshape(-1).tolist(),SW[u].reshape(-1).tolist(),ix.tolist()]+([[round(bestc[1],4),round(bestc[2],4)]] if len(chest)>5 and bestc[0]<0.09 else [])
im.save('/tmp/bust.png')
s="// bustdata.js — 옷마다의 목·가슴·어깨 살(tools/bake_bust.py 가 만든다). 그 옷과 원래 짝이던 머리(Microsoft Rocketbox, MIT)의 목 아래에서 살인 삼각형만 골랐다. 다른 머리를 붙여도 옷깃 안이 비지 않는다\n// 옷: [자리(0.01 cm), 법선(1/127), 뼈 번호, 가중치, 색인, (가슴 살이 있는 옷만) 살색을 가져올 옷 그림의 자리]\nexport const BUST = {\n"+",\n".join("  "+k+": "+json.dumps(v,separators=(',',':')) for k,v in OUT.items())+",\n};\n"
open('./game/bustdata.js','w').write(s); print(len(s),INFO)
