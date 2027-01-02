"""Cuts the ElevenLabs recordings into public/audio/eleven (APEX 4.11). Runs in a folder whose el/ holds the joined takes; needs numpy, scipy, soundfile, ffmpeg."""
import numpy as np, soundfile as sf, scipy.signal as S, json, subprocess
import os; R=os.environ.get('APEX','./'); sr=44100
st,_=sf.read('el/steps.wav'); gr,_=sf.read('el/grass.wav'); rest,_=sf.read('el/rest.wav'); mag,_=sf.read('el/magic.wav')
w=int(.012*sr); env=lambda x: np.sqrt(np.convolve(x**2,np.ones(w)/w,'same'))
def fade(x,a=.004,b=.05):
    x=x.copy(); n=int(a*sr); m=min(int(b*sr),len(x)//2); x[:n]*=np.linspace(0,1,n); x[-m:]*=np.linspace(1,0,m)**1.5; return x
def level(x,rms): # loudest 50 ms brought to rms, peak held under 0.9
    k=int(.05*sr); e=np.sqrt(np.convolve(x**2,np.ones(k)/k,'same')).max(); y=x*(rms/max(e,1e-6)); p=abs(y).max(); return y*min(1,.9/p)
def steps(x,n,gap,lp=None):
    if lp: x=S.sosfiltfilt(S.butter(2,lp,'low',fs=sr,output='sos'),x)
    x=S.sosfiltfilt(S.butter(2,45,'high',fs=sr,output='sos'),x)
    e=env(x); pk,_=S.find_peaks(e,height=e.max()*.25,distance=int(gap*sr)); pk=[p for p in pk if p>.08*sr and p<len(x)-.3*sr]
    pk=sorted(sorted(pk,key=lambda p:-e[p])[:n]); out=[]
    for p in pk:
        a=p; 
        while a>p-int(.09*sr) and a>0 and e[a]>e[p]*.12: a-=1
        b=p+int(.05*sr)
        while b<min(len(x),p+int(.38*sr)) and (e[b]>e[p]*.025 or b<p+int(.13*sr)): b+=1
        out.append(fade(level(x[a:b],.16)))
    return out
G={}
G['s_grass']=steps(gr[0:8*sr],3,.5,7000)+steps(gr[9*sr:17*sr],3,.5,7000)
for i,(n,lp) in enumerate([('grassA',0),('grassB',0),('leaves',7500),('dirt',None),('stone',None),('wood',None),('snow',None),('sand',None),('water',None),('mud',None),('gravel',9000)]):
    if i>1: G['s_'+n]=steps(st[i*9*sr:(i*9+8)*sr],5,.35,lp)
def parts(x,durs):
    o=[];a=0
    for d in durs: o.append(x[int(a*sr):int((a+d-1)*sr)]); a+=d
    return o
def trim(x):
    e=env(x); on=np.where(e>e.max()*.02)[0]; return fade(x[max(0,on[0]-200):on[-1]+200],.002,.12)
v=parts(rest,[6.36,6.6,6.6,5.08,7,5.48,5,5.48,3,3,2,2,2,2,2,2,2]); m=parts(mag,[3,3,3,3,4.48,4.48,2.76,2.76])
G['x_lid']=v[8:10]; G['x_slice']=v[10:14]; G['x_bow']=v[14:17]; G['x_fire']=m[0:2]; G['x_heal']=m[2:4]; G['x_obelisk']=m[4:6]; G['x_gulp']=m[6:8]
buf=[np.zeros(int(.1*sr))]; at=.1; tab={}
for k,l in G.items():
    tab[k]=[]
    for x in l:
        if k[0]=='x': x=level(trim(x),.2)
        tab[k].append([round(at,3),round(len(x)/sr,3)]); z=np.zeros(int(.08*sr)); buf+= [x,z]; at+=(len(x)+len(z))/sr
y=np.concatenate(buf); sf.write('el/sprite.wav',y,sr)
def mp3(a,b,br,ch=1): subprocess.run(['ffmpeg','-v','error','-y','-i',a,'-ac',str(ch),'-b:a',br,b],check=True)
mp3('el/sprite.wav',R+'public/audio/eleven/takes.mp3','96k')
for n,x in zip(['lich','dragon','forgemaster','bonewarden','hagqueen','gatewolf','spidermother','ironking'],v):
    sf.write('el/v.wav',level(trim(x),.22),sr); mp3('el/v.wav',R+f'public/audio/eleven/{n}.mp3','80k'); print(n,round(len(trim(x))/sr,2))
open(R+'src/audio/takes.ts','w').write('/** APEX 4.11 – where each recording lies in public/audio/eleven/takes.mp3: start and length (s). Written by dev/build-takes.py. */\nexport const TAKES: Record<string, Array<[number, number]>> = {\n'+''.join(f'  {k}: {json.dumps(v)},\n' for k,v in tab.items())+'};\n')
print({k:(len(v),[t[1] for t in v]) for k,v in tab.items()},round(at,1),'s')
